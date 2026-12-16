import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

/** invite search tests. */
jest.mock('../src/services/mail', () => ({
  sendOtpEmail: jest.fn(async () => undefined),
}));

const PASSWORD = 'CorrectHorse123';
const BASE = '/api/v1';

let mongod: MongoMemoryServer;
let app: import('express').Express;
let User: typeof import('../src/models/User').User;
let hashPassword: (value: string) => Promise<string>;

async function createUser(email: string, name: string, role: 'client' | 'designer' = 'client') {
  const passwordHash = await hashPassword(PASSWORD);
  return User.create({ name, email, passwordHash, role, isVerified: true, isActive: true });
}

async function accessTokenFor(email: string) {
  const response = await request(app).post(`${BASE}/auth/login`).send({ email, password: PASSWORD });
  return response.body?.data?.accessToken as string;
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters';
  process.env.EMAIL_VERIFICATION_REQUIRED = 'true';

  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('kotha-search-test');
  await mongoose.connect(process.env.MONGO_URI);

  ({ User } = await import('../src/models/User'));
  ({ hashPassword } = await import('../src/services/password'));
  app = (await import('../src/app')).createApp();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod?.stop();
});

beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
});

describe('user search', () => {
  it('needs a signed-in session', async () => {
    const response = await request(app).get(`${BASE}/users/search?q=praj`);
    expect(response.status).toBe(401);
  });

  it('matches name or email, hides self', async () => {
    await createUser('me@example.com', 'Search Owner', 'designer');
    await createUser('prajwal@example.com', 'Prajwal Basnet', 'designer');
    await createUser('sita@example.com', 'Sita Rai', 'client');
    const token = await accessTokenFor('me@example.com');

    const byName = await request(app)
      .get(`${BASE}/users/search?q=praj`)
      .set('Authorization', `Bearer ${token}`);
    expect(byName.status).toBe(200);
    expect(byName.body.data).toHaveLength(1);
    expect(byName.body.data[0]).toMatchObject({ name: 'Prajwal Basnet', email: 'prajwal@example.com' });

    const byEmail = await request(app)
      .get(`${BASE}/users/search?q=sita@`)
      .set('Authorization', `Bearer ${token}`);
    expect(byEmail.body.data).toHaveLength(1);
    expect(byEmail.body.data[0].name).toBe('Sita Rai');

    const selfHit = await request(app)
      .get(`${BASE}/users/search?q=Search`)
      .set('Authorization', `Bearer ${token}`);
    expect(selfHit.body.data).toHaveLength(0);
  });

  it('treats search text literally', async () => {
    await createUser('me@example.com', 'Search Owner');
    await createUser('ab@example.com', 'A.B Tester');
    await createUser('axb@example.com', 'AxB Tester');
    const token = await accessTokenFor('me@example.com');

    const response = await request(app)
      .get(`${BASE}/users/search?q=a.b`)
      .set('Authorization', `Bearer ${token}`);
    expect(response.body.data.map((person: { name: string }) => person.name)).toEqual(['A.B Tester']);
  });

  it('stays quiet below two characters', async () => {
    await createUser('me@example.com', 'Search Owner');
    const token = await accessTokenFor('me@example.com');

    const response = await request(app)
      .get(`${BASE}/users/search?q=s`)
      .set('Authorization', `Bearer ${token}`);
    expect(response.body.data).toEqual([]);
  });
});
