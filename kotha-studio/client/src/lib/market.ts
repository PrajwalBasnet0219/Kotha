import { readAccessToken } from './tokenStore';
import { refreshAccessToken } from './studioSync';

const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined)?.trim() || '/api/v1').replace(/\/$/, '');

export type PlanPurchase = {
  id: string;
  projectId: string;
  amountPaisa: number;
  status: 'pending' | 'paid' | 'failed' | 'refunded';
  paidAt: string | null;
  transactionId: string;
  name?: string;
  owner?: string;
};

type ApiBody<T> = { data?: T; error?: { code?: string; message?: string } };

export type MarketResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; error: string };

async function authed<T>(path: string, init: RequestInit = {}): Promise<MarketResult<T>> {
  let token = readAccessToken();
  if (!token) token = await refreshAccessToken();
  if (!token) {
    return { ok: false, status: 401, code: 'TOKEN_MISSING', error: 'Sign in to continue.' };
  }
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
    });
    const payload = (await response.json().catch(() => null)) as ApiBody<T> | null;
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        code: payload?.error?.code ?? 'REQUEST_FAILED',
        error: payload?.error?.message ?? `Server error ${response.status}`,
      };
    }
    return { ok: true, data: (payload?.data ?? null) as T };
  } catch {
    return { ok: false, status: 0, code: 'NETWORK', error: 'The studio server could not be reached.' };
  }
}

export function startPlanPurchase(projectId: string) {
  return authed<{
    alreadyOwned: boolean;
    paymentUrl?: string;
    amountPaisa?: number;
    purchase?: PlanPurchase;
  }>(`/market/plans/${encodeURIComponent(projectId)}/purchase`, { method: 'POST', body: '{}' });
}

export function verifyPlanPurchase(pidx: string) {
  return authed<PlanPurchase>('/market/purchases/verify', {
    method: 'POST',
    body: JSON.stringify({ pidx }),
  });
}

export function fetchPlanPurchases() {
  return authed<PlanPurchase[]>('/market/purchases/me');
}
