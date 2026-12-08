import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

jest.mock('../src/services/mail', () => ({ sendOtpEmail: jest.fn(async () => undefined) }));

const BASE = '/api/v1';
const PASSWORD = 'CorrectHorse123';

let mongod: MongoMemoryServer;
let app: import('express').Express;
let appOnAnotherInstance: import('express').Express;
let User: typeof import('../src/models/User').User;
let StudioProject: typeof import('../src/models/StudioProject').StudioProject;
let hashPassword: (value: string) => Promise<string>;

async function createUser(email: string, name: string, role: 'client' | 'admin' = 'client') {
  return User.create({ name, email, passwordHash: await hashPassword(PASSWORD), role, isVerified: true, isActive: true });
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
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('kotha-collab-test');
  await mongoose.connect(process.env.MONGO_URI);
  ({ User } = await import('../src/models/User'));
  ({ StudioProject } = await import('../src/models/StudioProject'));
  ({ hashPassword } = await import('../src/services/password'));
  const { createApp } = await import('../src/app');
  app = createApp();
  appOnAnotherInstance = createApp(); // same Mongo, independent in-memory app
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod?.stop();
});

beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
});

describe('Vercel-compatible shared collaboration', () => {
  it('shares scene + membership across app instances and rejects non-members', async () => {
    const owner = await createUser('collab-owner@example.com', 'Collab Owner');
    const other = await createUser('collab-other@example.com', 'Collab Other');
    const outsider = await createUser('collab-outsider@example.com', 'Outsider');
    await StudioProject.create({ projectId: 'shared-room-plan', ownerId: String(owner._id), owner: owner.name, name: 'Shared' });

    const ownerToken = await login(owner.email);
    const otherToken = await login(other.email);
    const outsiderToken = await login(outsider.email);
    const room = 'room-shared-1';

    const created = await request(app)
      .post(`${BASE}/collab/rooms/${room}/join`)
      .set(auth(ownerToken))
      .send({ project: 'shared-room-plan' });
    expect(created.status).toBe(200);
    expect(created.body.data.ok).toBe(true);

    const blocked = await request(appOnAnotherInstance)
      .post(`${BASE}/collab/rooms/${room}/join`)
      .set(auth(otherToken))
      .send({ project: 'shared-room-plan' });
    expect(blocked.body.data.ok).toBe(false);

    const noScene = await request(appOnAnotherInstance)
      .post(`${BASE}/collab/rooms/${room}/scene`)
      .set(auth(outsiderToken))
      .send({ scene: { name: 'hijack' }, version: 1 });
    expect(noScene.status).toBe(403);
    const noRead = await request(appOnAnotherInstance).get(`${BASE}/collab/rooms/${room}`).set(auth(outsiderToken));
    expect(noRead.status).toBe(403);

    // Invite through Studio (which grants project + room membership + 29-day expiry).
    const invited = await request(app)
      .post(`${BASE}/studio/plans/shared-room-plan/invites`)
      .set(auth(ownerToken))
      .send({ email: other.email });
    expect(invited.body.data.invited).toBe(true);

    await request(appOnAnotherInstance)
      .post(`${BASE}/collab/rooms/${room}/join`)
      .set(auth(otherToken))
      .send({ project: 'shared-room-plan' });

    const scene = { name: 'Acme Kitchen', floors: [{ id: 'f1', name: 'Ground' }], updatedAt: new Date().toISOString() };
    const pushed = await request(app)
      .post(`${BASE}/collab/rooms/${room}/scene`)
      .set(auth(ownerToken))
      .send({ scene, version: 1 });
    expect(pushed.body.data.version).toBe(1);

    // A separate app instance reads the same shared Mongo scene, not its own memory.
    const pulled = await request(appOnAnotherInstance).get(`${BASE}/collab/rooms/${room}`).set(auth(otherToken));
    expect(pulled.status).toBe(200);
    expect(pulled.body.data.scene).toEqual({ ...scene, updatedAt: expect.any(String) });
    expect(Date.parse(pulled.body.data.scene.updatedAt)).toBeGreaterThan(Date.parse(scene.updatedAt));
    expect(pulled.body.data.version).toBe(1);
    expect(pulled.body.data.peers.length).toBeGreaterThanOrEqual(2);

    const cursor = await request(appOnAnotherInstance)
      .post(`${BASE}/collab/rooms/${room}/cursor`)
      .set(auth(otherToken))
      .send({ x: 12, y: 34, floorId: 'f1', tool: 'wall' });
    expect(cursor.body.data.ok).toBe(true);
    const withCursor = await request(app).get(`${BASE}/collab/rooms/${room}`).set(auth(ownerToken));
    expect(withCursor.body.data.peers.find((peer: { id: string }) => peer.id === String(other._id)).cursor.x).toBe(12);
  });

  it('does not let an outsider create a room for someone else’s project', async () => {
    const owner = await createUser('room-owner@example.com', 'Room Owner');
    const outsider = await createUser('room-outsider@example.com', 'Room Outsider');
    await StudioProject.create({ projectId: 'private-room-plan', ownerId: String(owner._id), owner: owner.name, name: 'Private' });
    const token = await login(outsider.email);
    const response = await request(app)
      .post(`${BASE}/collab/rooms/private-room-room/join`)
      .set(auth(token))
      .send({ project: 'private-room-plan' });
    expect(response.body.data.ok).toBe(false);
  });

  it('expires invitations after 29 days and supports owner + self removal; expired users need re-invite', async () => {
    const owner = await createUser('expire-owner@example.com', 'Expire Owner');
    const target = await createUser('expire-target@example.com', 'Expire Target');
    await StudioProject.create({ projectId: 'expire-plan', ownerId: String(owner._id), owner: owner.name, name: 'Expiring' });
    const ownerToken = await login(owner.email);
    const targetToken = await login(target.email);
    const targetId = String(target._id);
    const room = 'expire-room';

    await request(app).post(`${BASE}/collab/rooms/${room}/join`).set(auth(ownerToken)).send({ project: 'expire-plan' });
    const invited = await request(app)
      .post(`${BASE}/studio/plans/expire-plan/invites`)
      .set(auth(ownerToken))
      .send({ email: target.email });
    expect(invited.body.data.invited).toBe(true);
    const expiresAt = invited.body.data.person.expiresAt as string;
    const days = (Date.parse(expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(28.9);
    expect(days).toBeLessThan(29.1);

    await request(app).post(`${BASE}/collab/rooms/${room}/join`).set(auth(targetToken)).send({ project: 'expire-plan' });
    const project = await StudioProject.findOne({ projectId: 'expire-plan' });
    const expirations = { ...((project?.collaboratorExpiresAt ?? {}) as Record<string, string>) };
    expirations[targetId] = new Date(Date.now() - 1000).toISOString();
    project!.collaboratorExpiresAt = expirations;
    await project!.save();

    const expiredWrite = await request(app)
      .post(`${BASE}/collab/rooms/${room}/scene`)
      .set(auth(targetToken))
      .send({ scene: { name: 'too late' }, version: 2 });
    expect(expiredWrite.status === 403 || expiredWrite.body.data?.ok === false).toBe(true);
    const expiredRead = await request(app).get(`${BASE}/collab/rooms/${room}`).set(auth(targetToken));
    expect(expiredRead.status).toBe(403);

    // An expired invitation can simply be sent again; it refreshes 29 days.
    await request(app).post(`${BASE}/studio/plans/expire-plan/invites`).set(auth(ownerToken)).send({ email: target.email });
    const restored = await request(app).post(`${BASE}/collab/rooms/${room}/join`).set(auth(targetToken)).send({ project: 'expire-plan' });
    expect(restored.body.data.ok).toBe(true);

    // Owner can remove anyone; an invited person can remove themselves.
    await request(app).delete(`${BASE}/studio/plans/expire-plan/invites/${targetId}`).set(auth(ownerToken));
    let saved = await StudioProject.findOne({ projectId: 'expire-plan' }).lean();
    expect(saved?.collaborators ?? []).not.toContain(targetId);
    await request(app).post(`${BASE}/studio/plans/expire-plan/invites`).set(auth(ownerToken)).send({ email: target.email });
    await request(app).delete(`${BASE}/studio/plans/expire-plan/invites/${targetId}`).set(auth(targetToken));
    saved = await StudioProject.findOne({ projectId: 'expire-plan' }).lean();
    expect(saved?.collaborators ?? []).not.toContain(targetId);
  });
});
