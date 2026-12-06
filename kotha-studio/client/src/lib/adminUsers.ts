import type { Role, UserProfile, UserRecord } from './store';
import { readAccessToken } from './tokenStore';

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

/** Admin-only list of every server account. */
export async function fetchAdminUsers(): Promise<UserRecord[]> {
  try {
    const token = readAccessToken();
    const response = await fetch(`${API_BASE}/admin/users`, {
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!response.ok) return [];
    const body = (await response.json()) as { data?: ServerAdminUser[] };
    return (body.data ?? []).filter((entry) => entry.isActive !== false).map(toRecord);
  } catch {
    return [];
  }
}
