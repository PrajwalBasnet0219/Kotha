// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectRecord } from '../../lib/store';
import { PublishFlow } from './PublishFlow';

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'buyer-1', name: 'Buyer', role: 'client' } }),
}));
vi.mock('../../lib/sound', () => ({ sound: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../lib/publishing', async () => {
  const actual = await vi.importActual<typeof import('../../lib/publishing')>('../../lib/publishing');
  return { ...actual, copyPublished: vi.fn(() => 'copy-1') };
});

function published(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id: 'market-plan',
    name: 'Market plan',
    owner: 'Designer',
    ownerId: 'designer-1',
    status: 'ready',
    lifecycle: 'published',
    rooms: 2,
    area: 80,
    updatedAt: new Date(0).toISOString(),
    listing: { price: 25_000, status: 'published' },
    ...overrides,
  };
}

function renderFlow(project: ProjectRecord) {
  return render(
    <MemoryRouter>
      <PublishFlow project={project} />
    </MemoryRouter>,
  );
}

describe('market copy gating', () => {
  it('hides Copy when access is missing / locked / preview', () => {
    const { unmount } = renderFlow(published({ preview: undefined }));
    expect(screen.queryByRole('button', { name: /use as copy/i })).toBeNull();
    unmount();

    renderFlow(published({ preview: true }));
    expect(screen.queryByRole('button', { name: /use as copy/i })).toBeNull();
  });

  it('shows Copy only when preview is explicitly false', () => {
    renderFlow(published({ preview: false }));
    expect(screen.getByRole('button', { name: /use as copy/i })).not.toBeNull();
  });
});
