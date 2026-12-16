import type { Role, UserRecord } from './store';
import { readAccessToken, writeAccessToken } from './tokenStore';

/** api base stuff */
const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined)?.trim() || '/api/v1').replace(
  /\/$/,
  '',
);

type ApiError = { error?: { code?: string; message?: string } };

type ServerUser = {
  id?: string;
  name?: string;
  email?: string;
  role?: string;
  source?: string;
  isVerified?: boolean;
  createdAt?: string;
  avatarUrl?: string;
  profile?: import('./store').UserProfile;
  settings?: Record<string, unknown>;
};

type SessionBody = {
  data?: {
    user?: ServerUser;
    accessToken?: string;
    expiresIn?: number;
  };
};

export type VerifyResult =
  | { ok: true; user: UserRecord; accessToken: string }
  | { ok: false; error: string; code?: string };

export type RequestResult =
  | { ok: true; expiresInSeconds: number; verificationRequired?: boolean; user?: UserRecord; accessToken?: string }
  | { ok: false; error: string; code?: string };

async function post(path: string, body: unknown): Promise<{ ok: boolean; status: number; body: unknown }> {
  // smtp timeout stuff
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const parsed = (await response.json().catch(() => null)) as unknown;
    return { ok: response.ok, status: response.status, body: parsed };
  } catch (err) {
    const aborted = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      body: {
        error: {
          message: aborted
            ? 'The studio took too long to answer. Check your connection and try again.'
            : 'The studio could not reach the server. Check your connection.',
        },
      },
    };
  } finally {
    window.clearTimeout(timer);
  }
}

function messageOf(body: unknown, fallback: string): { error: string; code?: string } {
  const error = (body as ApiError | null)?.error;
  return { error: error?.message?.trim() || fallback, code: error?.code };
}

function toUserRecord(raw: ServerUser): UserRecord | null {
  const email = (raw.email ?? '').trim().toLowerCase();
  if (!email) return null;
  const role: Role = raw.role === 'admin' ? 'admin' : raw.role === 'designer' ? 'designer' : 'client';
  return {
    id: String(raw.id ?? email),
    name: raw.name?.trim() || email.split('@')[0],
    email,
    role,
    source: 'password',
    // Offline sign-in hash stuff.
    secret: '',
    createdAt: raw.createdAt ?? new Date().toISOString(),
    profile: raw.profile
      ? { ...raw.profile, avatarUrl: raw.profile.avatarUrl ?? raw.avatarUrl ?? undefined }
      : raw.avatarUrl
        ? { avatarUrl: raw.avatarUrl }
        : undefined,
    settings: raw.settings && typeof raw.settings === 'object' ? raw.settings : undefined,
  };
}

/** sign against api stuff */
export async function serverSignIn(
  email: string,
  password: string,
): Promise<
  { ok: true; user: UserRecord; accessToken: string } | { ok: false; error: string; code?: string }
> {
  const response = await post('/auth/login', { email, password });
  if (!response.ok) {
    return { ok: false, ...messageOf(response.body, 'Those details did not match an account.') };
  }
  const data = (response.body as SessionBody | null)?.data;
  const user = data?.user ? toUserRecord(data.user) : null;
  if (!user) return { ok: false, error: 'The studio could not read that account.' };
  const accessToken = data?.accessToken ?? '';
  writeAccessToken(accessToken || null);
  return { ok: true, user, accessToken };
}

/** name stuff */export async function requestSignupCode(input: {
  name: string;
  email: string;
  password: string;
  role: Role;
}): Promise<RequestResult> {
  const response = await post('/auth/signup/request', {
    name: input.name,
    email: input.email,
    password: input.password,
    role: input.role === 'designer' ? 'designer' : 'client',
  });
  if (!response.ok) {
    return { ok: false, ...messageOf(response.body, 'We could not send the sign-up code. Try again.') };
  }
  const data = (response.body as {
    data?: { expiresInSeconds?: number; verificationRequired?: boolean; user?: ServerUser; accessToken?: string };
  } | null)?.data;
  const accessToken = data?.accessToken ?? '';
  if (accessToken) writeAccessToken(accessToken);
  return {
    ok: true,
    expiresInSeconds: data?.expiresInSeconds ?? 0,
    verificationRequired: data?.verificationRequired !== false,
    user: data?.user ? toUserRecord(data.user) ?? undefined : undefined,
    accessToken,
  };
}

/** step 2 stuff */
export async function verifySignupCode(
  email: string,
  code: string,
): Promise<VerifyResult> {
  const response = await post('/auth/signup/verify', { email, code });
  if (!response.ok) {
    return { ok: false, ...messageOf(response.body, 'That code did not match. Check the email and try again.') };
  }
  const data = (response.body as SessionBody | null)?.data;
  const user = data?.user ? toUserRecord(data.user) : null;
  if (!user) return { ok: false, error: 'The studio could not finish creating the account.' };
  const accessToken = data?.accessToken ?? '';
  writeAccessToken(accessToken || null);
  return { ok: true, user, accessToken };
}

/** change account password stuff */
export async function changeServerPassword(
  current: string,
  next: string,
): Promise<{ ok: true } | { ok: false; error: string; code?: string }> {
  const call = async (token: string) =>
    fetch(`${API_BASE}/auth/me/password`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ current, next }),
    });

  let token = readAccessToken();
  if (!token) {
    const refreshed = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
    if (refreshed.ok) {
      const body = (await refreshed.json().catch(() => null)) as { data?: { accessToken?: string } } | null;
      token = body?.data?.accessToken ?? '';
      writeAccessToken(token || null);
    }
  }
  if (!token) return { ok: false, error: 'Sign in again to change your password.' };

  try {
    let response = await call(token);
    if (response.status === 401) {
      const refreshed = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
      if (refreshed.ok) {
        const body = (await refreshed.json().catch(() => null)) as { data?: { accessToken?: string } } | null;
        const fresh = body?.data?.accessToken ?? '';
        if (fresh) {
          writeAccessToken(fresh);
          response = await call(fresh);
        }
      }
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as unknown;
      return { ok: false, ...messageOf(body, 'The password could not be changed.') };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not reach the server to change the password.' };
  }
}

/** revoke httponly refresh stuff */
export async function serverSignOut(): Promise<void> {
  try {
    await fetch(`${API_BASE}/auth/logout`, { method: 'POST', credentials: 'include' });
  } catch {
    /* signing out locally stuff */
  }
}

/** permanently delete server stuff */
export async function deleteServerAccount(): Promise<boolean> {
  try {
    const refreshed = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
    if (!refreshed.ok) return false;
    const body = (await refreshed.json().catch(() => null)) as { data?: { accessToken?: string } } | null;
    const token = body?.data?.accessToken;
    if (!token) return false;
    const removed = await fetch(`${API_BASE}/auth/me`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    });
    return removed.ok;
  } catch {
    return false;
  }
}

export async function requestResetCode(email: string): Promise<RequestResult> {
  const response = await post('/auth/password/request', { email });
  if (!response.ok) {
    return { ok: false, ...messageOf(response.body, 'We could not send a reset code. Try again.') };
  }
  const data = (response.body as { data?: { expiresInSeconds?: number } } | null)?.data;
  return { ok: true, expiresInSeconds: data?.expiresInSeconds ?? 300 };
}

export async function verifyResetCode(
  email: string,
  code: string,
  password: string,
): Promise<{ ok: true } | { ok: false; error: string; code?: string }> {
  const response = await post('/auth/password/verify', { email, code, password });
  if (!response.ok) {
    return { ok: false, ...messageOf(response.body, 'That reset code did not match. Request a new one.') };
  }
  return { ok: true };
}
