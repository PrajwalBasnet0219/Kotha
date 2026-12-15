import type { UserProfile, UserRecord } from './store';
import { readAccessToken } from './tokenStore';
import { refreshAccessToken } from './studioSync';

const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined)?.trim() || '/api/v1').replace(/\/$/, '');

export type ServerDesigner = {
  id: string;
  name: string;
  role?: string;
  avatarUrl?: string;
  profile?: UserProfile;
};

function toUserRecord(entry: ServerDesigner): UserRecord {
  return {
    id: entry.id,
    name: entry.name,
    email: '',
    role: 'designer',
    source: 'password',
    secret: '',
    createdAt: new Date(0).toISOString(),
    profile: {
      ...(entry.profile ?? {}),
      avatarUrl: entry.profile?.avatarUrl ?? entry.avatarUrl ?? undefined,
    },
  };
}

/** Public designer directory; null on failure so callers keep a local fallback. */
export async function fetchServerDesigners(): Promise<UserRecord[] | null> {
  try {
    const response = await fetch(`${API_BASE}/designers`, { credentials: 'include' });
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: ServerDesigner[] };
    return (body.data ?? []).map(toUserRecord);
  } catch {
    return null;
  }
}

/** Sync public profile fields (incl. cropped photo data) to the server. */
export async function syncProfile(payload: { name?: string; profile?: UserProfile }): Promise<void> {
  const send = () =>
    fetch(`${API_BASE}/auth/me/profile`, {
      method: 'PUT',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(readAccessToken() ? { Authorization: `Bearer ${readAccessToken()}` } : {}),
      },
      body: JSON.stringify(payload),
    });
  try {
    let response = await send();
    if (response.status === 401 && (await refreshAccessToken())) {
      response = await send();
    }
    if (!response.ok) {
      console.warn(`[kotha] profile sync failed (${response.status}); local profile kept, will retry on next save.`);
    }
  } catch {
    /* offline: local profile still applies */
  }
}
