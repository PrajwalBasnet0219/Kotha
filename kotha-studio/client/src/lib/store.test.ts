import { describe, expect, it } from 'vitest';
import { getDb, hashPassword, localHash, mutate, resetDb, setListing, verifyPassword } from './store';

const id = 'listing-timestamp-test';

function seed(updatedAt: string): void {
  resetDb();
  mutate((current) => ({
    ...current,
    projects: [
      {
        id,
        name: 'Listing test',
        owner: 'Owner',
        ownerId: 'owner-1',
        status: 'ready',
        lifecycle: 'published',
        rooms: 1,
        area: 10,
        updatedAt,
        listing: { price: 0, status: 'published' },
      },
      ...current.projects.filter((project) => project.id !== id),
    ],
  }));
}

describe('legacy password digests', () => {
  it('accepts legacy localHash, upgrades it to PBKDF2, and verifies the upgraded digest', async () => {
    const value = 'legacy-password-123';
    const legacyDigest = localHash(value);
    expect(legacyDigest).toMatch(/^[a-f0-9]{8}$/);
    expect(await verifyPassword(value, legacyDigest)).toBe(true);
    expect(await verifyPassword('wrong-password', legacyDigest)).toBe(false);

    const upgraded = await hashPassword(value);
    expect(upgraded.startsWith('pbkdf2$150000$')).toBe(true);
    expect(upgraded).not.toBe(legacyDigest);
    expect(await verifyPassword(value, upgraded)).toBe(true);
    expect(await verifyPassword('wrong-password', upgraded)).toBe(false);
  });
});

describe('setListing', () => {
  it('bumps project updatedAt so stale syncs cannot revert a newer listing', () => {
    const oldUpdatedAt = '2020-01-01T00:00:00.000Z';
    seed(oldUpdatedAt);
    setListing(id, { price: 25_000, status: 'pending' });

    const project = getDb().projects.find((entry) => entry.id === id);
    expect(project?.listing).toEqual({ price: 25_000, status: 'pending' });
    expect(Date.parse(project?.updatedAt ?? '')).toBeGreaterThan(Date.parse(oldUpdatedAt));
  });
});
