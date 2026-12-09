// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { BlueprintDoc } from '../blueprint/types';
import type { ProjectRecord } from './store';
import { getDb, mutate, resetDb } from './store';
import { adminPublishProject, ownerSignOff, reviewProject, submitForReview } from './publishing';

const id = 'review-flow-test';

function project(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id,
    name: 'Review flow',
    owner: 'Owner',
    ownerId: 'owner-1',
    status: 'draft',
    lifecycle: 'draft',
    rooms: 1,
    area: 12,
    listing: { price: 25000, status: 'pending' },
    updatedAt: new Date(0).toISOString(),
    ...overrides,
  };
}

function insert(entry: ProjectRecord): void {
  mutate((current) => ({ ...current, projects: [entry, ...current.projects.filter((item) => item.id !== entry.id)] }));
}

function insertBlueprint(projectId = id): void {
  const points = [
    { x: 0, y: 0 },
    { x: 4000, y: 0 },
    { x: 4000, y: 3000 },
    { x: 0, y: 3000 },
  ];
  const doc: BlueprintDoc = {
    version: 1,
    projectId: id,
    name: 'Review flow',
    wallHeight: 2800,
    updatedAt: new Date().toISOString(),
    floors: [
      {
        id: 'floor-1',
        name: 'Ground floor',
        walls: points.map((point, index) => ({
          id: `wall-${index}`,
          a: point,
          b: points[(index + 1) % points.length],
          thickness: 120,
        })),
        openings: [],
        rooms: [{ id: 'room-1', name: 'Room', kind: 'room', points }],
        furniture: [],
      },
    ],
  };
  window.localStorage.setItem(`kotha:blueprint:${projectId}`, JSON.stringify(doc));
}

function authAdmin(): void {
  mutate((current) => ({
    ...current,
    users: [...current.users.filter((entry) => entry.id !== 'admin-1'), { id: 'admin-1', name: 'Admin', email: 'admin@example.com', role: 'admin', secret: '', source: 'password', createdAt: new Date(0).toISOString() }],
  }));
  window.localStorage.removeItem('kotha:session-storage');
  window.sessionStorage.removeItem('kotha:session');
  window.localStorage.setItem('kotha:session', JSON.stringify({ userId: 'admin-1' }));
}

function saved(): ProjectRecord {
  const found = getDb().projects.find((entry) => entry.id === id);
  if (!found) throw new Error('project missing');
  return found;
}

afterEach(() => {
  resetDb();
  window.localStorage.removeItem(`kotha:blueprint:${id}`);
});

const memoryStorage = new Map<string, string>();
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => memoryStorage.get(key) ?? null,
    setItem: (key: string, value: string) => memoryStorage.set(key, value),
    removeItem: (key: string) => memoryStorage.delete(key),
    clear: () => memoryStorage.clear(),
  },
});

describe('unpublish', () => {
  it('removes market publication without discarding listing details', () => {
    resetDb();
    authAdmin();
    insert(project({ lifecycle: 'published', status: 'ready', listing: { price: 25000, status: 'published', note: 'ok' } }));
    expect(reviewProject(saved(), 'Admin', 'unpublish').ok).toBe(true);
    expect(saved().lifecycle).toBe('unpublished');
    expect(saved().listing?.status).not.toBe('published');
    expect(saved().listing?.price).toBe(25000);
  });
});

describe('secure review + publish workflow', () => {
  it('refuses a submission with no guide price', async () => {
    resetDb();
    insert(project({ listing: undefined }));
    insertBlueprint();
    const result = await submitForReview(saved(), 'Owner', [saved()]);
    expect(result.ok).toBe(false);
    expect(saved().lifecycle).toBe('draft');
  });

  it('moves a checked submission to in-review, then through approval to market', async () => {
    resetDb();
    authAdmin();
    insert(project());
    insertBlueprint();
    const initial = saved();
    // Avoid the first-time owner escalated branch for this normal approval test.
    const otherPublished = project({ id: 'other-published', ownerId: initial.ownerId, lifecycle: 'published', status: 'ready' });
    const result = await submitForReview(initial, 'Owner', [initial, otherPublished]);
    expect(result.ok).toBe(true);
    expect(saved().lifecycle).toBe('in-review');
    expect(saved().status).toBe('in-review');

    const publish = adminPublishProject(saved(), 'Admin');
    expect(publish.ok).toBe(true);
    expect(saved().lifecycle).toBe('published');
    expect(saved().status).toBe('ready');
    expect(saved().listing?.status).toBe('published');
    expect(saved().publishedAt).toBeTruthy();
  });

  it('requires an escalated owner sign-off but does not let a draft skip review', () => {
    resetDb();
    authAdmin();
    insert(project());
    expect(adminPublishProject(saved(), 'Admin').ok).toBe(false);
    expect(saved().lifecycle).toBe('draft');

    insert(project({ lifecycle: 'in-review', status: 'in-review', escalated: true }));
    expect(adminPublishProject(saved(), 'Admin').ok).toBe(true);
    expect(saved().lifecycle).toBe('published');
    expect(saved().listing?.status).toBe('published');
    expect(saved().reviews?.some((entry) => entry.action === 'Owner sign-off')).toBe(true);
    expect(saved().reviews?.some((entry) => entry.action === 'Published to the library')).toBe(true);
  });
});


describe('market publish flow for clients + designers', () => {
  const setSession = (userId: string | null) => {
    if (userId) window.localStorage.setItem('kotha:session', JSON.stringify({ userId }));
    else window.localStorage.removeItem('kotha:session');
  };

  it.each(['client', 'designer'] as const)('%s submits for review; admin ready publishes to market', async (role) => {
    resetDb();
    memoryStorage.clear();
    const initial = project({ id: `${role}-${id}`, ownerId: `${role}-owner`, owner: `${role} owner`, lifecycle: 'draft', status: 'draft' });
    // `insertBlueprint` uses module-level id; create matching blueprint for this project id.
    const originalId = id;
    void originalId;
    // Reuse checked blueprint generated for module id by temporarily rendering it, then point doc projectId.
    insertBlueprint();
    const raw = JSON.parse(memoryStorage.get(`kotha:blueprint:${id}`) ?? '{}') as BlueprintDoc;
    memoryStorage.delete(`kotha:blueprint:${id}`);
    raw.projectId = initial.id;
    memoryStorage.set(`kotha:blueprint:${initial.id}`, JSON.stringify(raw));

    insert(initial);
    mutate((current) => ({ ...current, users: [...current.users, { id: `${role}-owner`, name: 'Owner', email: `${role}@example.com`, role, secret: '', source: 'password', createdAt: new Date(0).toISOString() }] }));
    setSession(`${role}-owner`);

    const submitted = await submitForReview(savedProject(initial.id), 'Owner', getDb().projects);
    expect(submitted.ok).toBe(true);
    const inReview = savedProject(initial.id);
    expect(inReview.lifecycle).toBe('in-review');
    expect(inReview.status).toBe('in-review');
    expect(inReview.listing?.status ?? 'pending').not.toBe('published');

    mutate((current) => ({ ...current, users: [...current.users, { id: 'admin-1', name: 'Admin', email: 'admin@example.com', role: 'admin', secret: '', source: 'password', createdAt: new Date(0).toISOString() }] }));
    setSession('admin-1');
    const published = adminPublishProject(savedProject(initial.id), 'Admin');
    expect(published.ok).toBe(true);
    const market = savedProject(initial.id);
    expect(market.lifecycle).toBe('published');
    expect(market.status).toBe('ready');
    expect(market.listing?.status).toBe('published');
    expect(market.publishedAt).toBeTruthy();
    expect(market.listing?.price).toBe(market.listing?.price ?? 0);
    expect(market.updatedAt > inReview.updatedAt).toBe(true);
  });

  it('blocks plan-author + non-admin + invalid-state sign-off', () => {
    resetDb();
    memoryStorage.clear();
    const initial = project({ lifecycle: 'in-review', status: 'in-review', escalated: true, ownerId: 'owner-1' });
    insert(initial);
    mutate((current) => ({ ...current, users: [...current.users, { id: 'owner-1', name: 'Owner', email: 'owner@example.com', role: 'designer', secret: '', source: 'password', createdAt: new Date(0).toISOString() }] }));

    setSession('owner-1');
    expect(ownerSignOff(savedProject(initial.id), 'Owner').ok).toBe(false);
    expect(savedProject(initial.id).lifecycle).toBe('in-review');

    setSession(null);
    expect(ownerSignOff(savedProject(initial.id), 'Owner').ok).toBe(false);
    expect(savedProject(initial.id).lifecycle).toBe('in-review');

    mutate((current) => ({ ...current, users: [...current.users, { id: 'admin-1', name: 'Admin', email: 'admin@example.com', role: 'admin', secret: '', source: 'password', createdAt: new Date(0).toISOString() }] }));
    setSession('admin-1');
    insert(project({ lifecycle: 'draft', status: 'draft', escalated: true, ownerId: 'owner-1' }));
    expect(ownerSignOff(savedProject(initial.id), 'Admin').ok).toBe(false);
    expect(savedProject(initial.id).lifecycle).toBe('draft');
  });
});

function savedProject(projectId: string): ProjectRecord {
  const found = getDb().projects.find((item) => item.id === projectId);
  if (!found) throw new Error('project missing');
  return found;
}
