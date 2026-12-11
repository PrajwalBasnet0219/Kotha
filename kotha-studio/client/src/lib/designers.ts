import type { UserProfile, UserRecord } from './store';
import { readAccessToken } from './tokenStore';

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

/** Public directory of designer accounts saved server-side. `null` means the
 *  request failed, so callers can keep a local fallback instead of pretending
 *  the directory is empty. */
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

/** Best-effort sync of public profile fields to the server. */
export async function syncProfile(payload: { name?: string; profile?: UserProfile }): Promise<void> {
  try {
    await fetch(`${API_BASE}/auth/me/profile`, {
      method: 'PUT',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(readAccessToken() ? { Authorization: `Bearer ${readAccessToken()}` } : {}),
      },
      body: JSON.stringify(payload),
    });
  } catch {
    /* offline: local profile still applies */
  }
}
