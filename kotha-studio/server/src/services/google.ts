import { createPublicKey, createVerify, type KeyObject, type JsonWebKey } from 'node:crypto';
import { env } from '../config/env';
import { badGateway, badRequest, serviceUnavailable, unauthorized } from '../utils/errors';

const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUER = 'https://accounts.google.com';
const TOKEN_TTL_MS = 50 * 60 * 1000;

export interface GoogleIdentity {
  email: string;
  name: string;
  picture?: string;
  verified: boolean;
}

interface GoogleClaims {
  iss?: string;
  aud?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
  picture?: string;
  exp?: number;
}

interface VerifiedKey {
  jwk: JsonWebKey;
  key: KeyObject;
}

let cachedKeys: VerifiedKey[] | null = null;
let cachedAt = 0;

function base64UrlDecode(segment: string): Buffer {
  const b64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

function readJsonSegment<T>(segment: string): T | null {
  try {
    return JSON.parse(base64UrlDecode(segment).toString('utf8')) as T;
  } catch {
    return null;
  }
}

async function getVerifiedKeys(): Promise<VerifiedKey[]> {
  const now = Date.now();
  if (cachedKeys && now - cachedAt < TOKEN_TTL_MS) return cachedKeys;

  const response = await fetch(JWKS_URL, { headers: { accept: 'application/json' } });
  if (!response.ok) throw badGateway('Google could not provide its verification keys.');
  const body = (await response.json()) as { keys?: JsonWebKey[] };
  const keys: VerifiedKey[] = (body.keys ?? [])
    .map((jwk) => {
      try {
        return { jwk, key: createPublicKey({ key: jwk, format: 'jwk' }) };
      } catch {
        return null;
      }
    })
    .filter((entry): entry is VerifiedKey => entry !== null);

  if (keys.length === 0) throw badGateway('Google returned no usable verification keys.');
  cachedKeys = keys;
  cachedAt = now;
  return keys;
}

function verifyIdToken(credential: string, keys: VerifiedKey[]): GoogleClaims | null {
  const parts = credential.split('.');
  if (parts.length !== 3) return null;
  const header = readJsonSegment<{ alg?: string; kid?: string }>(parts[0]);
  if (!header || header.alg !== 'RS256') return null;

  const signature = base64UrlDecode(parts[2]);
  const verifier = createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`, 'utf8');
  const key = header.kid ? keys.find((entry) => entry.jwk.kid === header.kid)?.key : keys[0]?.key;
  if (!key) return null;
  if (!verifier.verify(key, signature)) return null;

  const claims = readJsonSegment<GoogleClaims>(parts[1]);
  if (!claims) return null;
  if (claims.iss !== env.GOOGLE_ISSUER) return null;
  if (claims.aud !== env.GOOGLE_CLIENT_ID) return null;
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < Date.now()) return null;
  return claims;
}

/**
 * Verifies a Google Identity Services ID token credential (a signed JWT) and
 * returns the consented profile. The signature is checked against Google's
 * published keys, the audience must be this app's client ID and the token must
 * not be expired. No unverified payload ever reaches the account layer.
 */
export async function verifyGoogleCredential(credential: string): Promise<GoogleIdentity> {
  if (!env.GOOGLE_CLIENT_ID) throw serviceUnavailable('Google sign-in is not configured on the server.');
  const keys = await getVerifiedKeys();
  const claims = verifyIdToken(credential, keys);
  if (!claims) throw unauthorized('GOOGLE_INVALID', 'Google could not verify this sign-in response.');

  const email = (claims.email ?? '').trim().toLowerCase();
  if (!email) throw badRequest('Google did not share an email address.');

  const verified = claims.email_verified === true;
  return {
    email,
    name: claims.name?.trim() || email.split('@')[0],
    picture: claims.picture,
    verified,
  };
}
