import type { Role, UserProfile, UserRecord } from './store';
import { readAccessToken, writeAccessToken } from './tokenStore';

const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined)?.trim() || '/api/v1').replace(/\/$/, '');

type ServerAdminUser = {
  id: string;
  name: string;
  email: string;
  role?: string;
  source?: string;
  isVerified?: boolean;
  isActive?: boolean;
  avatarUrl?: string;
  createdAt?: string;
  profile?: UserProfile;
};

function toRecord(entry: ServerAdminUser): UserRecord {
  const role: Role = entry.role === 'admin' ? 'admin' : entry.role === 'designer' ? 'designer' : 'client';
  return {
    id: entry.id,
    name: entry.name,
    email: entry.email,
    role,
    source: entry.source === 'google' ? 'google' : 'password',
    secret: '',
    createdAt: entry.createdAt ?? new Date(0).toISOString(),
    profile: {
      ...(entry.profile ?? {}),
      avatarUrl: entry.profile?.avatarUrl ?? entry.avatarUrl ?? undefined,
    },
  };
}

/** Trade the httpOnly refresh cookie for a fresh access token. */
async function refreshAccessToken(): Promise<string> {
  try {
    const response = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
    if (!response.ok) return '';
    const body = (await response.json()) as { data?: { accessToken?: string } };
    const token = body.data?.accessToken ?? '';
    writeAccessToken(token || null);
    return token;
  } catch {
    return '';
  }
}

async function requestUsers(token: string): Promise<{ ok: boolean; list: UserRecord[] }> {
  const response = await fetch(`${API_BASE}/admin/users`, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!response.ok) return { ok: false, list: [] };
  const body = (await response.json()) as { data?: ServerAdminUser[] };
  return { ok: true, list: (body.data ?? []).filter((entry) => entry.isActive !== false).map(toRecord) };
}

/** Admin-only list of every server account, with refresh + one retry. */
export async function fetchAdminUsers(): Promise<UserRecord[]> {
  try {
    let token = readAccessToken() || (await refreshAccessToken());
    let result = await requestUsers(token);
    if (!result.ok && token) {
      const refreshed = await refreshAccessToken();
      if (refreshed) result = await requestUsers(refreshed);
    }
    return result.list;
  } catch {
    return [];
  }
}
