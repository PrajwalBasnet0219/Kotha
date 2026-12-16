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
    source: 'password',
    secret: '',
    createdAt: entry.createdAt ?? new Date(0).toISOString(),
    isVerified: entry.isVerified,
    profile: {
      ...(entry.profile ?? {}),
      avatarUrl: entry.profile?.avatarUrl ?? entry.avatarUrl ?? undefined,
    },
  };
}

/** trade httponly refresh stuff */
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

export type AdminUsersResult = { users: UserRecord[]; error: string };

async function postWithRetry(
  path: string,
  body: unknown,
): Promise<{ ok: boolean; error?: string; sentTo?: string }> {
  try {
    const attempt = async (token: string): Promise<{ ok: boolean; status: number; error?: string; sentTo?: string }> => {
      const response = await fetch(`${API_BASE}${path}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => null)) as
        | { data?: { sentTo?: string }; error?: { message?: string } }
        | null;
      if (response.ok) return { ok: true, status: response.status, sentTo: payload?.data?.sentTo };
      return {
        ok: false,
        status: response.status,
        error:
          response.status === 401
            ? 'Your admin session has expired. Sign out and sign in again, then try again.'
            : (payload?.error?.message ?? `Server error ${response.status}`),
      };
    };

    const token = readAccessToken() || (await refreshAccessToken());
    let result = await attempt(token);
    if (!result.ok && result.status === 401) {
      const refreshed = await refreshAccessToken();
      if (refreshed) result = await attempt(refreshed);
    }
    return result.ok ? { ok: true, sentTo: result.sentTo } : { ok: false, error: result.error };
  } catch {
    return { ok: false, error: 'Could not reach the server.' };
  }
}

/** admin resets user's stuff */
export async function adminPasswordRequest(userId: string, newPassword: string): Promise<{ ok: boolean; error?: string; sentTo?: string }> {
  return postWithRetry('/admin/users/password', { userId, newPassword });
}

/** confirms 6 stuff */
export async function adminPasswordVerify(userId: string, code: string): Promise<{ ok: boolean; error?: string }> {
  return postWithRetry('/admin/users/password/verify', { userId, code });
}

async function requestUsers(token: string): Promise<{ ok: boolean; status: number; list: UserRecord[] }> {
  const response = await fetch(`${API_BASE}/admin/users`, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!response.ok) return { ok: false, status: response.status, list: [] };
  const body = (await response.json()) as { data?: ServerAdminUser[] };
  return { ok: true, status: 200, list: (body.data ?? []).map(toRecord) };
}

/** admin stuff */
export async function fetchAdminUsers(): Promise<AdminUsersResult> {
  try {
    const token = readAccessToken() || (await refreshAccessToken());
    let result = await requestUsers(token);
    if (!result.ok) {
      const refreshed = await refreshAccessToken();
      if (refreshed) result = await requestUsers(refreshed);
    }
    if (result.ok) return { users: result.list, error: '' };
    if (result.status === 401 || result.status === 0) {
      return { users: [], error: 'Your admin session has no server access. Sign out, then sign in again from the admin page to load every account.' };
    }
    if (result.status === 403) return { users: [], error: 'This account is not allowed to list all accounts.' };
    return { users: [], error: `The account list could not be loaded (error ${result.status}).` };
  } catch {
    return { users: [], error: 'Could not reach the server to load accounts.' };
  }
}

export type DeleteActivityRequest = { ids: string[] } | { from: string; to: string };

/** admin permanently removes stuff */
export async function deleteAdminActivity(
  request: DeleteActivityRequest,
): Promise<{ ok: boolean; deleted?: number; error?: string }> {
  try {
    const attempt = async (token: string): Promise<{ ok: boolean; status: number; deleted?: number; error?: string }> => {
      const response = await fetch(`${API_BASE}/admin/activity`, {
        method: 'DELETE',
        credentials: 'include',
        headers: token ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } : undefined,
        body: JSON.stringify(request),
      });
      const payload = (await response.json().catch(() => null)) as
        | { data?: { deleted?: number }; error?: { message?: string } }
        | null;
      if (response.ok) return { ok: true, status: response.status, deleted: payload?.data?.deleted ?? 0 };
      return {
        ok: false,
        status: response.status,
        error:
          response.status === 401
            ? 'Your admin session has expired. Sign out and sign in again, then try again.'
            : (payload?.error?.message ?? `Server error ${response.status}`),
      };
    };

    const token = readAccessToken() || (await refreshAccessToken());
    let result = await attempt(token);
    if (!result.ok && result.status === 401) {
      const refreshed = await refreshAccessToken();
      if (refreshed) result = await attempt(refreshed);
    }
    return result.ok ? { ok: true, deleted: result.deleted } : { ok: false, error: result.error };
  } catch {
    return { ok: false, error: 'Could not reach the server.' };
  }
}

/** admin permanently removes stuff */
export async function deleteAdminUser(userId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const attempt = async (token: string): Promise<{ ok: boolean; status: number; error?: string }> => {
      const response = await fetch(`${API_BASE}/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      const payload = (await response.json().catch(() => null)) as { data?: { deleted?: boolean }; error?: { message?: string } } | null;
      if (response.ok) {
        if (payload?.data?.deleted === false) return { ok: false, status: 404, error: 'That account was not found on the server.' };
        return { ok: true, status: response.status };
      }
      return {
        ok: false,
        status: response.status,
        error:
          response.status === 401
            ? 'Your admin session has expired. Sign out and sign in again, then try again.'
            : (payload?.error?.message ?? `Server error ${response.status}`),
      };
    };

    const token = readAccessToken() || (await refreshAccessToken());
    let result = await attempt(token);
    if (!result.ok && result.status === 401) {
      const refreshed = await refreshAccessToken();
      if (refreshed) result = await attempt(refreshed);
    }
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  } catch {
    return { ok: false, error: 'Could not reach the server.' };
  }
}

export type AdminUserPurchase = {
  id: string;
  projectId: string;
  name: string;
  amountPaisa: number;
  paidAt: string | null;
};

/** admin purchase ledger stuff */
export async function fetchAdminUserPurchases(userId: string): Promise<AdminUserPurchase[]> {
  try {
    const attempt = async (token: string) => {
      const response = await fetch(`${API_BASE}/admin/users/${encodeURIComponent(userId)}/purchases`, {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!response.ok) return { ok: false as const, status: response.status, rows: [] as AdminUserPurchase[] };
      const body = (await response.json()) as { data?: AdminUserPurchase[] };
      return { ok: true as const, status: 200, rows: body.data ?? [] };
    };

    const token = readAccessToken() || (await refreshAccessToken());
    let result = await attempt(token);
    if (!result.ok && result.status === 401) {
      const refreshed = await refreshAccessToken();
      if (refreshed) result = await attempt(refreshed);
    }
    return result.rows;
  } catch {
    return [];
  }
}
