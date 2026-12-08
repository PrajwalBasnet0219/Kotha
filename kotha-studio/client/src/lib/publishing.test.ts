// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { BlueprintDoc } from '../blueprint/types';
import type { ProjectRecord } from './store';
import { getDb, mutate, resetDb } from './store';
import { adminPublishProject, reviewProject, submitForReview } from './publishing';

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
    updatedAt: new Date(0).toISOString(),
    ...overrides,
  };
}

function insert(entry: ProjectRecord): void {
  mutate((current) => ({ ...current, projects: [entry, ...current.projects.filter((item) => item.id !== entry.id)] }));
}

function insertBlueprint(): void {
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
  window.localStorage.setItem(`kotha:blueprint:${id}`, JSON.stringify(doc));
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
    insert(project({ lifecycle: 'published', status: 'ready', listing: { price: 25000, status: 'published', note: 'ok' } }));
    expect(reviewProject(saved(), 'Admin', 'unpublish').ok).toBe(true);
    expect(saved().lifecycle).toBe('unpublished');
    expect(saved().listing?.status).not.toBe('published');
    expect(saved().listing?.price).toBe(25000);
  });
});

describe('secure review + publish workflow', () => {
  it('moves a checked submission to in-review, then through approval to market', async () => {
    resetDb();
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
