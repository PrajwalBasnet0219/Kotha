import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

const BASE = '/api/v1';
const PASSWORD = 'CorrectHorse123';

let mongod: MongoMemoryServer;
let app: import('express').Express;
let User: typeof import('../src/models/User').User;
let StudioProject: typeof import('../src/models/StudioProject').StudioProject;
let PlanPurchase: typeof import('../src/models/PlanPurchase').PlanPurchase;
let hashPassword: (value: string) => Promise<string>;
let originalFetch: typeof global.fetch;

const PAID_LOOKUP = {
  pidx: 'pidx-test',
  total_amount: 2_500_000,
  status: 'Completed',
  transaction_id: 'tx-test',
};

async function createUser(email: string, name: string, role: 'client' | 'designer' | 'admin' = 'client') {
  return User.create({
    name,
    email,
    passwordHash: await hashPassword(PASSWORD),
    role,
    isVerified: true,
    isActive: true,
  });
}

async function login(email: string) {
  const response = await request(app).post(`${BASE}/auth/login`).send({ email, password: PASSWORD });
  expect(response.status).toBe(200);
  return response.body.data.accessToken as string;
}

function auth(token: string) {
  return { Authorization: `Bearer ${token}` };
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters';
  process.env.KHALTI_SECRET_KEY = 'test-khalti-key';
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('kotha-market-test');
  await mongoose.connect(process.env.MONGO_URI);
  ({ User } = await import('../src/models/User'));
  ({ StudioProject } = await import('../src/models/StudioProject'));
  ({ PlanPurchase } = await import('../src/models/PlanPurchase'));
  ({ hashPassword } = await import('../src/services/password'));
  const { createApp } = await import('../src/app');
  app = createApp();
});

afterAll(async () => {
  global.fetch = originalFetch;
  await mongoose.disconnect();
  await mongod?.stop();
});

beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
  originalFetch = global.fetch;
});

afterEach(() => {
  global.fetch = originalFetch;
});

function mockKhalti(lookup: Record<string, unknown> = PAID_LOOKUP) {
  global.fetch = jest.fn(async (url: string | URL | Request) => {
    const target = String(url);
    const body = target.includes('/epayment/initiate/')
      ? { pidx: 'pidx-test', payment_url: 'https://test.khalti/pay/pidx-test' }
      : target.includes('/epayment/lookup/')
        ? lookup
        : { detail: 'unexpected url' };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof global.fetch;
}

async function publishedPlan(ownerId: string, price = 25_000) {
  return StudioProject.create({
    projectId: 'plan-for-sale',
    ownerId,
    owner: 'Designer',
    name: 'Riverside apartment',
    status: 'ready',
    lifecycle: 'published',
    rooms: 3,
    area: 84,
    listing: { price, status: 'published', note: '' },
  });
}

describe('secure Khalti plan purchases', () => {
  it('starts a payment from the stored plan price, then verifies once', async () => {
    const designer = await createUser('seller@example.com', 'Seller', 'designer');
    const buyer = await createUser('buyer@example.com', 'Buyer');
    await publishedPlan(String(designer._id));
    const buyerToken = await login(buyer.email);
    mockKhalti();

    const started = await request(app)
      .post(`${BASE}/market/plans/plan-for-sale/purchase`)
      .set(auth(buyerToken))
      .send({ amountPaisa: 1 });
    expect(started.status).toBe(200);
    expect(started.body.data.paymentUrl).toBe('https://test.khalti/pay/pidx-test');
    expect(started.body.data.amountPaisa).toBe(2_500_000);

    const stored = await PlanPurchase.findOne({ projectId: 'plan-for-sale' }).lean();
    expect(stored?.amountPaisa).toBe(2_500_000);

    const verified = await request(app)
      .post(`${BASE}/market/purchases/verify`)
      .set(auth(buyerToken))
      .send({ pidx: 'pidx-test' });
    expect(verified.status).toBe(200);
    expect(verified.body.data.status).toBe('paid');

    const again = await request(app)
      .post(`${BASE}/market/purchases/verify`)
      .set(auth(buyerToken))
      .send({ pidx: 'pidx-test' });
    expect(again.status).toBe(200);
    expect(await PlanPurchase.countDocuments({ status: 'paid' })).toBe(1);

    const owned = await request(app).get(`${BASE}/market/purchases/me`).set(auth(buyerToken));
    expect(owned.status).toBe(200);
    expect(owned.body.data[0].projectId).toBe('plan-for-sale');
  });

  it('blocks owners from buying their own plan and unknown buyers from verifying', async () => {
    const designer = await createUser('owner@example.com', 'Owner', 'designer');
    const other = await createUser('other@example.com', 'Other');
    await publishedPlan(String(designer._id));
    const ownerToken = await login(designer.email);
    const otherToken = await login(other.email);

    const self = await request(app)
      .post(`${BASE}/market/plans/plan-for-sale/purchase`)
      .set(auth(ownerToken))
      .send({});
    expect(self.status).toBe(403);

    mockKhalti();
    await request(app).post(`${BASE}/market/plans/plan-for-sale/purchase`).set(auth(otherToken)).send({});
    const notMine = await request(app)
      .post(`${BASE}/market/purchases/verify`)
      .set(auth(ownerToken))
      .send({ pidx: 'pidx-test' });
    expect(notMine.status).toBe(404);
  });

  it('rejects a completed payment whose amount was tampered with', async () => {
    const designer = await createUser('seller2@example.com', 'Seller', 'designer');
    const buyer = await createUser('buyer2@example.com', 'Buyer');
    await publishedPlan(String(designer._id), 40_000);
    const buyerToken = await login(buyer.email);
    mockKhalti({ ...PAID_LOOKUP, total_amount: 100 });

    await request(app).post(`${BASE}/market/plans/plan-for-sale/purchase`).set(auth(buyerToken)).send({});
    const verified = await request(app)
      .post(`${BASE}/market/purchases/verify`)
      .set(auth(buyerToken))
      .send({ pidx: 'pidx-test' });
    expect(verified.status).toBe(409);
    expect(await PlanPurchase.countDocuments({ status: 'paid' })).toBe(0);
  });

  it('does not sell an unpublished or unpriced plan', async () => {
    const designer = await createUser('seller3@example.com', 'Seller', 'designer');
    const buyer = await createUser('buyer3@example.com', 'Buyer');
    await StudioProject.create({
      projectId: 'draft-plan',
      ownerId: String(designer._id),
      owner: 'Seller',
      name: 'Draft',
      listing: { price: 25_000, status: 'pending' },
    });
    const buyerToken = await login(buyer.email);
    const response = await request(app)
      .post(`${BASE}/market/plans/draft-plan/purchase`)
      .set(auth(buyerToken))
      .send({});
    expect(response.status).toBe(404);
  });

  it('serves a preview drawing until the plan is paid for', async () => {
    const designer = await createUser('seller4@example.com', 'Seller', 'designer');
    const buyer = await createUser('buyer4@example.com', 'Buyer');
    await StudioProject.create({
      projectId: 'plan-for-sale',
      ownerId: String(designer._id),
      owner: 'Seller',
      name: 'Preview plan',
      status: 'ready',
      lifecycle: 'published',
      rooms: 1,
      area: 12,
      listing: { price: 25_000, status: 'published', note: '' },
      blueprint: {
        version: 1,
        projectId: 'plan-for-sale',
        name: 'Preview plan',
        wallHeight: 2800,
        updatedAt: new Date(0).toISOString(),
        floors: [
          {
            id: 'floor-1',
            name: 'Ground',
            walls: [{ id: 'w1', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 120 }],
            openings: [],
            rooms: [],
            furniture: [{ id: 'f1', productId: 'p', name: 'Sofa', category: 'seating', x: 1, y: 1, w: 1, d: 1, h: 1, rotation: 0 }],
            notes: [{ id: 'n1', x: 0, y: 0, text: 'paid detail' }],
          },
        ],
      },
    });
    const buyerToken = await login(buyer.email);

    const before = await request(app).get(`${BASE}/studio/plans/plan-for-sale`).set(auth(buyerToken));
    expect(before.status).toBe(200);
    expect(before.body.data.access).toBe('locked');
    expect(before.body.data.project.preview).toBe(true);
    expect(before.body.data.blueprint.floors[0].furniture).toEqual([]);
    expect(before.body.data.blueprint.floors[0].notes).toEqual([]);

    mockKhalti();
    await request(app).post(`${BASE}/market/plans/plan-for-sale/purchase`).set(auth(buyerToken)).send({});
    await request(app)
      .post(`${BASE}/market/purchases/verify`)
      .set(auth(buyerToken))
      .send({ pidx: 'pidx-test' });

    const after = await request(app).get(`${BASE}/studio/plans/plan-for-sale`).set(auth(buyerToken));
    expect(after.body.data.access).toBe('purchased');
    expect(after.body.data.project.preview).toBe(false);
    expect(after.body.data.blueprint.floors[0].furniture).toHaveLength(1);
    expect(after.body.data.blueprint.floors[0].notes).toHaveLength(1);

    // A paid licence survives the plan leaving the shelf.
    await StudioProject.updateOne({ projectId: 'plan-for-sale' }, { $set: { 'listing.status': 'pending' } });
    const afterUnpublish = await request(app).get(`${BASE}/studio/plans/plan-for-sale`).set(auth(buyerToken));
    expect(afterUnpublish.status).toBe(200);
    expect(afterUnpublish.body.data.access).toBe('purchased');
    expect(afterUnpublish.body.data.blueprint.floors[0].furniture).toHaveLength(1);
  });

  it('refuses owner syncs that publish a listing, re-price a live plan, or skip the price gate', async () => {
    const designer = await createUser('seller5@example.com', 'Seller', 'designer');
    const sellerId = String(designer._id);
    await StudioProject.create({
      projectId: 'owned-live',
      ownerId: sellerId,
      owner: 'Seller',
      name: 'Owned live',
      lifecycle: 'published',
      listing: { price: 25_000, status: 'published', note: '' },
    });
    await StudioProject.create({
      projectId: 'owned-draft',
      ownerId: sellerId,
      owner: 'Seller',
      name: 'Owned draft',
      lifecycle: 'draft',
      listing: { price: 0, status: 'pending', note: '' },
    });
    const token = await login(designer.email);
    const stamp = new Date().toISOString();

    const response = await request(app)
      .post(`${BASE}/studio/sync`)
      .set(auth(token))
      .send({
        projects: [
          {
            id: 'owned-live',
            name: 'Owned live',
            owner: 'Seller',
            ownerId: sellerId,
            lifecycle: 'published',
            updatedAt: stamp,
            listing: { price: 90_000, status: 'published', note: '' },
          },
          {
            id: 'owned-draft',
            name: 'Owned draft',
            owner: 'Seller',
            ownerId: sellerId,
            lifecycle: 'in-review',
            updatedAt: stamp,
            listing: { price: 0, status: 'pending', note: '' },
          },
        ],
      });
    expect(response.status).toBe(200);

    const live = await StudioProject.findOne({ projectId: 'owned-live' }).lean();
    expect(live?.lifecycle).toBe('published');
    expect(live?.listing?.status).toBe('published');
    expect(live?.listing?.price).toBe(25_000);

    const draft = await StudioProject.findOne({ projectId: 'owned-draft' }).lean();
    expect(draft?.lifecycle).toBe('draft');
  });
});
