import { z } from 'zod';
import { env, khaltiEnabled } from '../config/env';
import { badGateway, serviceUnavailable } from '../utils/errors';
import { logger } from '../config/logger';

/** Khalti payment stuff. Secret stays server-side. */

const initiateResponse = z
  .object({
    pidx: z.string().min(1),
    payment_url: z.string().url(),
    expires_at: z.string().optional(),
    expires_in: z.number().optional(),
  })
  .passthrough();

const lookupResponse = z
  .object({
    pidx: z.string().min(1),
    total_amount: z.coerce.number().min(0),
    status: z.string().min(1),
    transaction_id: z.string().optional(),
    refunded: z.boolean().optional(),
  })
  .passthrough();

export type KhaltiInitiate = z.infer<typeof initiateResponse>;
export type KhaltiLookup = z.infer<typeof lookupResponse>;

export const khaltiConfigured = (): boolean => khaltiEnabled;

type KhaltiRaw = { ok: boolean; payload: unknown };

async function khaltiRequest(path: string, body: Record<string, unknown>): Promise<KhaltiRaw> {
  const key = env.KHALTI_SECRET_KEY.trim();
  if (!key) throw serviceUnavailable('Online payments are not configured yet.');

  const url = `${env.KHALTI_BASE_URL.replace(/\/$/, '')}${path}`;
  let lastError: unknown;
  // One retry: transient DNS/connect hiccups should not fail a purchase.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `key ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      return { ok: response.ok, payload: (await response.json().catch(() => null)) as unknown };
    } catch (err) {
      lastError = err;
      logger.warn(
        { path, attempt, host: new URL(url).host, err: err instanceof Error ? `${err.name}: ${err.message}` : String(err) },
        'khalti request failed',
      );
    }
  }
  void lastError;
  throw badGateway('Khalti could not be reached. Try again in a moment.');
}

function gatewayDetail(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const detail = (payload as { detail?: unknown }).detail;
  return typeof detail === 'string' ? detail : '';
}

async function khaltiPost<T>(path: string, body: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
  const result = await khaltiRequest(path, body);
  if (!result.ok) {
    const detail = gatewayDetail(result.payload);
    // Never echo the gateway body: it can contain request metadata.
    throw badGateway(detail ? `Khalti rejected the request: ${detail}` : 'Khalti rejected the request.');
  }
  const parsed = schema.safeParse(result.payload);
  if (!parsed.success) throw badGateway('Khalti returned an unexpected response.');
  return parsed.data;
}

export function initiateKhaltiPayment(input: {
  amountPaisa: number;
  purchaseOrderId: string;
  purchaseOrderName: string;
  returnUrl: string;
  websiteUrl: string;
  customer: { name?: string; email?: string; phone?: string };
}): Promise<KhaltiInitiate> {
  return khaltiPost(
    '/epayment/initiate/',
    {
      return_url: input.returnUrl,
      website_url: input.websiteUrl,
      amount: Math.round(input.amountPaisa),
      purchase_order_id: input.purchaseOrderId,
      purchase_order_name: input.purchaseOrderName.slice(0, 100),
      customer_info: {
        name: input.customer.name ?? 'Kotha Studio buyer',
        email: input.customer.email ?? '',
        phone: input.customer.phone ?? '',
      },
    },
    initiateResponse,
  );
}

export async function lookupKhaltiPayment(pidx: string): Promise<KhaltiLookup> {
  const result = await khaltiRequest('/epayment/lookup/', { pidx });
  // Cancelled/expired still return a status body.
  const parsed = lookupResponse.safeParse(result.payload);
  if (parsed.success) return parsed.data;
  if (!result.ok) {
    const detail = gatewayDetail(result.payload);
    throw badGateway(detail ? `Khalti rejected the request: ${detail}` : 'Khalti rejected the request.');
  }
  throw badGateway('Khalti returned an unexpected response.');
}
