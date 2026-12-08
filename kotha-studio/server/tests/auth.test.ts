import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

/**
 * Auth + sync integration tests.
 *
 * The mail transport is stubbed so the generated 6-digit code can be read in
 * the test instead of an inbox. Everything else (Express app, Mongo models,
 * rate limits, token rotation) is the real thing.
 */
jest.mock('../src/services/mail', () => ({
  sendOtpEmail: jest.fn(async () => undefined),
}));

const PASSWORD = 'CorrectHorse123';
const BASE = '/api/v1';

type Captured = { to: string; code: string };
const sent: Captured[] = [];

let mongod: MongoMemoryServer;
let app: import('express').Express;
let User: typeof import('../src/models/User').User;
let StudioProject: typeof import('../src/models/StudioProject').StudioProject;
let hashPassword: (value: string) => Promise<string>;

function lastCode(email: string): string {
  for (let index = sent.length - 1; index >= 0; index -= 1) {
    if (sent[index].to === email) return sent[index].code;
  }
  throw new Error(`no code captured for ${email}`);
}

async function createUser(email: string, name: string, role: 'client' | 'designer' | 'admin' = 'client') {
  const passwordHash = await hashPassword(PASSWORD);
  const user = await User.create({ name, email, passwordHash, role, isVerified: true, isActive: true });
  return user;
}

async function login(email: string) {
  const response = await request(app).post(`${BASE}/auth/login`).send({ email, password: PASSWORD });
  const cookies = ([] as string[]).concat(response.headers['set-cookie'] ?? []);
  const accessToken = response.body?.data?.accessToken as string;
  const refreshCookie = cookies.find((cookie) => cookie.startsWith('kotha_refresh=')) ?? '';
  return { response, accessToken, refreshCookie };
}

function auth(token: string) {
  return { Authorization: `Bearer ${token}` };
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters';
  process.env.EMAIL_VERIFICATION_REQUIRED = 'true';
  process.env.OWNER_EMAILS = 'owner@example.com';
  process.env.ADMIN_VARIABLE = 'admin-variable@example.com';

  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('kotha-auth-test');

  await mongoose.connect(process.env.MONGO_URI);

  const mail = await import('../src/services/mail');
  (mail.sendOtpEmail as jest.Mock).mockImplementation(async (options: Captured) => {
    sent.push({ to: options.to, code: options.code });
  });

  ({ User } = await import('../src/models/User'));
  ({ StudioProject } = await import('../src/models/StudioProject'));
  ({ hashPassword } = await import('../src/services/password'));
  app = (await import('../src/app')).createApp();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod?.stop();
});

beforeEach(async () => {
  sent.length = 0;
  await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
});

describe('signup verification', () => {
  it('creates the account only after the emailed 6-digit code', async () => {
    const requestRes = await request(app)
      .post(`${BASE}/auth/signup/request`)
      .send({ name: 'Ada Lovelace', email: 'ada@example.com', password: PASSWORD, role: 'client' });
    expect(requestRes.status).toBe(200);
    expect(await User.findOne({ email: 'ada@example.com' })).toBeNull();

    const code = lastCode('ada@example.com');
    expect(code).toMatch(/^\d{6}$/);

    const verifyRes = await request(app)
      .post(`${BASE}/auth/signup/verify`)
      .send({ email: 'ada@example.com', code });
    expect(verifyRes.status).toBe(201);
    expect(verifyRes.body.data.user.email).toBe('ada@example.com');
    expect(verifyRes.body.data.user.isVerified).toBe(true);
    expect(verifyRes.body.data.accessToken).toEqual(expect.any(String));

    const stored = await User.findOne({ email: 'ada@example.com' }).select('+passwordHash');
    expect(stored?.passwordHash).toMatch(/^\$2/);
    // The plain password and the raw code never hit the database.
    expect(JSON.stringify(stored)).not.toContain(PASSWORD);
    expect(JSON.stringify(stored)).not.toContain(code);
  });

  it('rejects the wrong code and locks the pending signup after five misses', async () => {
    const email = 'wrong-code@example.com';
    await request(app)
      .post(`${BASE}/auth/signup/request`)
      .send({ name: 'Wrong Code', email, password: PASSWORD, role: 'client' });

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const res = await request(app).post(`${BASE}/auth/signup/verify`).send({ email, code: '000000' });
      expect(res.status).toBe(401);
    }
    const locked = await request(app).post(`${BASE}/auth/signup/verify`).send({ email, code: '000000' });
    expect(locked.status).toBe(429);
  });

  it('refuses a self-serve admin role', async () => {
    const res = await request(app)
      .post(`${BASE}/auth/signup/request`)
      .send({ name: 'Sneaky', email: 'sneaky@example.com', password: PASSWORD, role: 'admin' });
    expect(res.status).toBe(400);
  });

  it('does not expose the old self-serve register endpoint', async () => {
    const res = await request(app)
      .post(`${BASE}/auth/register`)
      .send({ name: 'Old Path', email: 'old@example.com', password: PASSWORD, role: 'admin', adminCode: 'whatever' });
    expect(res.status).toBe(404);
  });
});

describe('login and password reset', () => {
  it('logs in with the right password and rejects the wrong one', async () => {
    await createUser('grace@example.com', 'Grace Hopper');

    const ok = await request(app).post(`${BASE}/auth/login`).send({ email: 'grace@example.com', password: PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.body.data.user.email).toBe('grace@example.com');

    const bad = await request(app).post(`${BASE}/auth/login`).send({ email: 'grace@example.com', password: 'WrongPass123' });
    expect(bad.status).toBe(401);
  });

  it('answers the same for a known and an unknown reset address', async () => {
    await createUser('known@example.com', 'Known Person');

    const known = await request(app).post(`${BASE}/auth/password/request`).send({ email: 'known@example.com' });
    const unknown = await request(app).post(`${BASE}/auth/password/request`).send({ email: 'nobody@example.com' });

    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(known.body).toEqual(unknown.body);
  });

  it('resets the password with the emailed code and kills old sessions', async () => {
    await createUser('reset@example.com', 'Reset Person');
    const before = await login('reset@example.com');

    await request(app).post(`${BASE}/auth/password/request`).send({ email: 'reset@example.com' });
    const code = lastCode('reset@example.com');
    const reset = await request(app)
      .post(`${BASE}/auth/password/verify`)
      .send({ email: 'reset@example.com', code, password: 'BrandNewPass123' });
    expect(reset.status).toBe(200);

    const oldSession = await request(app).post(`${BASE}/auth/refresh`).set('Cookie', before.refreshCookie);
    expect(oldSession.status).toBe(401);

    const next = await request(app).post(`${BASE}/auth/login`).send({ email: 'reset@example.com', password: 'BrandNewPass123' });
    expect(next.status).toBe(200);
  });
});

describe('refresh rotation', () => {
  it('rotates the cookie and revokes every session when a token is reused', async () => {
    await createUser('rotate@example.com', 'Rotate Person');
    const first = await login('rotate@example.com');
    expect(first.refreshCookie).toContain('kotha_refresh=');

    const rotated = await request(app).post(`${BASE}/auth/refresh`).set('Cookie', first.refreshCookie);
    expect(rotated.status).toBe(200);
    const cookies = ([] as string[]).concat(rotated.headers['set-cookie'] ?? []);
    const secondCookie = cookies.find((cookie) => cookie.startsWith('kotha_refresh=')) ?? '';
    expect(secondCookie).not.toBe(first.refreshCookie);

    // Replaying the old token is treated as theft: all sessions die.
    const reuse = await request(app).post(`${BASE}/auth/refresh`).set('Cookie', first.refreshCookie);
    expect(reuse.status).toBe(401);

    const afterRevoke = await request(app).post(`${BASE}/auth/refresh`).set('Cookie', secondCookie);
    expect(afterRevoke.status).toBe(401);
  });
});

describe('studio sync ownership', () => {
  it('never lets one account overwrite another account’s sheet', async () => {
    const owner = await createUser('owner-a@example.com', 'Owner A');
    const other = await createUser('other-b@example.com', 'Owner B');
    const ownerLogin = await login('owner-a@example.com');
    const otherLogin = await login('other-b@example.com');

    const created = await request(app)
      .post(`${BASE}/studio/sync`)
      .set(auth(ownerLogin.accessToken))
      .send({
        projects: [
          {
            id: 'shared-plan',
            projectId: 'shared-plan',
            name: 'Owner A plan',
            ownerId: String(owner._id),
            owner: 'Owner A',
            status: 'draft',
            lifecycle: 'draft',
            rooms: 1,
            area: 20,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
        activity: [],
      });
    expect(created.status).toBe(200);

    const overwrite = await request(app)
      .post(`${BASE}/studio/sync`)
      .set(auth(otherLogin.accessToken))
      .send({
        projects: [
          {
            id: 'shared-plan',
            projectId: 'shared-plan',
            name: 'Hijacked',
            ownerId: String(owner._id),
            owner: 'Owner A',
            updatedAt: '2026-01-02T00:00:00.000Z',
          },
        ],
        activity: [],
      });
    expect(overwrite.status).toBe(200);

    const saved = await StudioProject.findOne({ projectId: 'shared-plan' }).lean();
    expect(saved?.name).toBe('Owner A plan');
  });

  it('keeps the newest rename when a stale copy syncs back', async () => {
    const owner = await createUser('stale@example.com', 'Stale Owner');
    const admin = await createUser('owner@example.com', 'Admin User', 'admin');
    const ownerLogin = await login('stale@example.com');
    const adminLogin = await login('owner@example.com');

    const payload = (name: string, updatedAt: string) => ({
      projects: [
        {
          id: 'stale-plan',
          projectId: 'stale-plan',
          name,
          ownerId: String(owner._id),
          owner: 'Stale Owner',
          status: 'draft',
          lifecycle: 'draft',
          updatedAt,
        },
      ],
      activity: [],
    });

    await request(app).post(`${BASE}/studio/sync`).set(auth(ownerLogin.accessToken)).send(payload('First name', '2026-01-01T00:00:00.000Z'));
    await request(app).post(`${BASE}/studio/sync`).set(auth(ownerLogin.accessToken)).send(payload('New name', '2026-01-02T00:00:00.000Z'));

    const stale = await request(app)
      .post(`${BASE}/studio/sync`)
      .set(auth(adminLogin.accessToken))
      .send(payload('First name', '2026-01-01T00:00:00.000Z'));
    expect(stale.body.data.projects.find((project: { id: string }) => project.id === 'stale-plan').name).toBe('New name');

    const reread = await request(app).get(`${BASE}/studio/sync`).set(auth(ownerLogin.accessToken));
    expect(reread.body.data.projects.find((project: { id: string }) => project.id === 'stale-plan').name).toBe('New name');
  });

  it('binds likes to the signed-in account, not the request body', async () => {
    const owner = await createUser('like-owner@example.com', 'Like Owner');
    const other = await createUser('liker@example.com', 'Liker');
    await StudioProject.create({
      projectId: 'liked-plan',
      ownerId: String(owner._id),
      owner: 'Like Owner',
      name: 'Liked plan',
      status: 'ready',
      lifecycle: 'published',
      listing: { price: 100, status: 'published', note: '' },
      likes: [],
    });
    const otherLogin = await login('liker@example.com');

    const res = await request(app)
      .post(`${BASE}/studio/plans/liked-plan/like`)
      .set(auth(otherLogin.accessToken))
      .send({ userId: 'somebody-else' });
    expect(res.status).toBe(200);

    const saved = await StudioProject.findOne({ projectId: 'liked-plan' }).lean();
    expect(saved?.likes).toContain(String(other._id));
    expect(saved?.likes).not.toContain('somebody-else');
  });
});

describe('privacy', () => {
  it('requires a session for find-person and hides email from strangers', async () => {
    const user = await createUser('private@example.com', 'Private Person');

    const anonymous = await request(app)
      .post(`${BASE}/studio/find-person`)
      .send({ email: 'private@example.com' });
    expect(anonymous.status).toBe(401);

    const profile = await request(app).get(`${BASE}/studio/people/${String(user._id)}`);
    expect(profile.status).toBe(200);
    expect(profile.body.data.user.email).toBe('');

    const selfLogin = await login('private@example.com');
    const ownProfile = await request(app)
      .get(`${BASE}/studio/people/${String(user._id)}`)
      .set(auth(selfLogin.accessToken));
    expect(ownProfile.body.data.user.email).toBe('private@example.com');
  });

  it('hides owner emails in the sync user list from another client', async () => {
    const owner = await createUser('sync-owner@example.com', 'Sync Owner');
    await createUser('sync-other@example.com', 'Sync Other');
    await StudioProject.create({
      projectId: 'public-plan',
      ownerId: String(owner._id),
      owner: 'Sync Owner',
      name: 'Public plan',
      status: 'ready',
      lifecycle: 'published',
      listing: { price: 50, status: 'published', note: '' },
    });

    const otherLogin = await login('sync-other@example.com');
    const sync = await request(app).get(`${BASE}/studio/sync`).set(auth(otherLogin.accessToken));
    expect(sync.status).toBe(200);
    const ownerRow = sync.body.data.users.find((entry: { id: string }) => entry.id === String(owner._id));
    expect(ownerRow?.name).toBe('Sync Owner');
    expect(ownerRow?.email).toBe('');
  });
});

describe('admin activity visibility', () => {
  it('shows activity from every account to admins while scoping ordinary users', async () => {
    const admin = await createUser('all-activity-admin@example.com', 'All Activity Admin', 'admin');
    const owner = await createUser('all-activity-owner@example.com', 'Owner Account');
    const other = await createUser('all-activity-other@example.com', 'Other Account');
    const adminSession = await login(admin.email);
    const ownerSession = await login(owner.email);
    const otherSession = await login(other.email);

    async function recordActivity(token: string, id: string, action: string, at: string) {
      const response = await request(app)
        .post(`${BASE}/studio/sync`)
        .set(auth(token))
        .send({
          projects: [],
          activity: [{ id, actor: 'forged name', actorId: 'forged-id', action, at }],
        });
      expect(response.status).toBe(200);
    }

    await recordActivity(ownerSession.accessToken, 'owner-activity-all', 'owner opened a plan', '2026-12-08T08:00:00.000Z');
    await recordActivity(otherSession.accessToken, 'other-activity-all', 'other edited a plan', '2026-12-08T08:01:00.000Z');
    await recordActivity(adminSession.accessToken, 'admin-activity-all', 'admin approved a plan', '2026-12-08T08:02:00.000Z');

    const adminView = await request(app).get(`${BASE}/studio/sync`).set(auth(adminSession.accessToken));
    expect(adminView.status).toBe(200);
    const ids = (adminView.body.data.activity as Array<{ id: string; actor: string }>).map((entry) => entry.id);
    expect(ids).toEqual(expect.arrayContaining(['owner-activity-all', 'other-activity-all', 'admin-activity-all']));
    expect(adminView.body.data.activity.find((entry: { id: string }) => entry.id === 'owner-activity-all').actor).toBe(owner.name);

    const ownerView = await request(app).get(`${BASE}/studio/sync`).set(auth(ownerSession.accessToken));
    const ownerIds = (ownerView.body.data.activity as Array<{ id: string }>).map((entry) => entry.id);
    expect(ownerIds).toContain('owner-activity-all');
    expect(ownerIds).not.toContain('other-activity-all');
    expect(ownerIds).not.toContain('admin-activity-all');
  });
});

describe('conditional sync', () => {
  it('returns ETag + 304 when the authorized snapshot is unchanged', async () => {
    await createUser('etag@example.com', 'ETag Person');
    const session = await login('etag@example.com');

    const first = await request(app).get(`${BASE}/studio/sync`).set(auth(session.accessToken));
    expect(first.status).toBe(200);
    const etag = first.headers.etag as string;
    expect(etag).toMatch(/^".+"$/);
    expect(first.headers['cache-control']).toContain('private');
    expect(first.headers.vary).toContain('Authorization');

    const unchanged = await request(app)
      .get(`${BASE}/studio/sync`)
      .set(auth(session.accessToken))
      .set('If-None-Match', etag);
    expect(unchanged.status).toBe(304);
    expect(unchanged.text).toBe('');
    expect(unchanged.headers.etag).toBe(etag);
  });
});

describe('admin password change', () => {
  it('sends a 6-digit code to the admin, applies the pending hash once, and revokes sessions', async () => {
    const adminEmail = 'admin-password@example.com';
    const targetEmail = 'target-password@example.com';
    const admin = await createUser(adminEmail, 'Password Admin', 'admin');
    const target = await createUser(targetEmail, 'Password Target');
    void admin;
    const adminSession = await login(adminEmail);
    const targetSession = await login(targetEmail);
    const newPassword = 'BrandNewPass123';

    const requested = await request(app)
      .post(`${BASE}/admin/users/password`)
      .set(auth(adminSession.accessToken))
      .send({ userId: String(target._id), newPassword });
    expect(requested.status).toBe(200);
    expect(requested.body.data.sentTo).toBe(adminEmail);
    expect(sent.some((entry) => entry.to === adminEmail)).toBe(true);
    expect(sent.some((entry) => entry.to === targetEmail)).toBe(false);

    const code = lastCode(adminEmail);
    expect(code).toMatch(/^\d{6}$/);
    const verified = await request(app)
      .post(`${BASE}/admin/users/password/verify`)
      .set(auth(adminSession.accessToken))
      .send({ userId: String(target._id), code });
    expect(verified.status).toBe(200);

    const oldSession = await request(app).post(`${BASE}/auth/refresh`).set('Cookie', targetSession.refreshCookie);
    expect(oldSession.status).toBe(401);
    const next = await request(app).post(`${BASE}/auth/login`).send({ email: targetEmail, password: newPassword });
    expect(next.status).toBe(200);
    const oldPassword = await request(app).post(`${BASE}/auth/login`).send({ email: targetEmail, password: PASSWORD });
    expect(oldPassword.status).toBe(401);
  });

  it('caps wrong admin-password attempts per account and clears pending state', async () => {
    const admin = await createUser('admin-cap@example.com', 'Cap Admin', 'admin');
    const target = await createUser('target-cap@example.com', 'Cap Target');
    const adminSession = await login(admin.email);

    await request(app)
      .post(`${BASE}/admin/users/password`)
      .set(auth(adminSession.accessToken))
      .send({ userId: String(target._id), newPassword: 'BrandNewPass123' });
    const code = lastCode(admin.email);
    const wrong = code === '000000' ? '000001' : '000000';

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await request(app)
        .post(`${BASE}/admin/users/password/verify`)
        .set(auth(adminSession.accessToken))
        .send({ userId: String(target._id), code: wrong });
      expect(response.status).toBe(401);
    }
    const locked = await request(app)
      .post(`${BASE}/admin/users/password/verify`)
      .set(auth(adminSession.accessToken))
      .send({ userId: String(target._id), code: wrong });
    expect(locked.status).toBe(429);

    const stored = await User.findById(target._id).select('+adminOtp +adminOtpAttempts +pendingPasswordHash');
    expect(stored?.adminOtp).toBe('');
    expect(stored?.pendingPasswordHash).toBe('');
    // The apparently-correct original code cannot work after pending state is cleared.
    const original = await request(app)
      .post(`${BASE}/admin/users/password/verify`)
      .set(auth(adminSession.accessToken))
      .send({ userId: String(target._id), code });
    expect(original.status).toBe(401); // no pending change remains after the cap
  });


  it('accepts ADMIN_VARIABLE as an admin Gmail address', async () => {
    const { isOwner } = await import('../src/middleware/role');
    expect(isOwner('ADMIN-VARIABLE@example.com')).toBe(true);
  });

  it('permanently deletes an account and permits fresh re-creation with the same email', async () => {
    const email = 'delete-recreate@example.com';
    const original = await createUser(email, 'Original Profile');
    const originalId = String(original._id);
    const session = await login(email);

    const removed = await request(app).delete(`${BASE}/auth/me`).set(auth(session.accessToken)).expect(200);
    expect(removed.body.data.deleted).toBe(true);
    expect(await User.findOne({ email })).toBeNull();
    expect(await User.findById(originalId)).toBeNull();

    await request(app)
      .post(`${BASE}/auth/signup/request`)
      .send({ name: 'Fresh Profile', email, password: PASSWORD, role: 'client' })
      .expect(200);
    const code = lastCode(email);
    await request(app).post(`${BASE}/auth/signup/verify`).send({ email, code }).expect(201);

    const recreated = await User.findOne({ email });
    expect(recreated).not.toBeNull();
    expect(recreated?.name).toBe('Fresh Profile');
    expect(String(recreated?._id)).not.toBe(originalId);
    expect(recreated?.profile ?? {}).toEqual({});
    expect(recreated?.isVerified).toBe(true);
    await recreated?.deleteOne();
  });
});
