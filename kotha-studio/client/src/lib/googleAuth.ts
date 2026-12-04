/**
 * Google Identity Services bridge.
 *
 * With VITE_GOOGLE_CLIENT_ID set, the button opens Google's real account
 * picker and the ID token is exchanged with the API (which verifies it against
 * Google's keys) when VITE_API_URL is set. The API returns the session user.
 *
 * With no client ID, the UI falls back to the local GoogleDialog so the app
 * remains usable offline.
 */

import { type UserRecord, uid } from './store';

const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim();
const API_URL = (import.meta.env.VITE_API_URL ?? '').trim();

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (options: Record<string, unknown>) => void;
          prompt: (callback?: (notification: unknown) => void) => void;
          renderButton?: (parent: HTMLElement, options: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export type GoogleIdentity = { email: string; name: string; picture?: string; verified: boolean; user?: UserRecord };

export function googleEnabled(): boolean {
  return CLIENT_ID.length > 0;
}

function loadGis(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.getElementById('gsi-client') as HTMLScriptElement | null;
    const script = existing ?? document.createElement('script');
    script.id = 'gsi-client';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.id) resolve();
      else reject(new Error('Google sign-in did not load. Check your connection.'));
    };
    script.onerror = () => reject(new Error('Google sign-in could not be loaded.'));
    if (!existing) document.head.appendChild(script);
  });
}

function decodeCredential(credential: string): GoogleIdentity {
  const segment = credential.split('.')[1];
  if (!segment) throw new Error('Google returned an incomplete response.');
  const normalised = segment.replace(/-/g, '+').replace(/_/g, '/');
  const payload = JSON.parse(
    decodeURIComponent(
      atob(normalised)
        .split('')
        .map((char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join(''),
    ),
  ) as { email?: string; name?: string; picture?: string; aud?: string; exp?: number };

  if (!payload.email) throw new Error('Google did not share an email address.');
  if (payload.aud && payload.aud !== CLIENT_ID) {
    throw new Error('This Google response belongs to a different app.');
  }
  if (payload.exp && payload.exp * 1000 < Date.now()) {
    throw new Error('The Google response has expired. Try again.');
  }
  return { email: payload.email, name: payload.name || payload.email.split('@')[0], picture: payload.picture, verified: true };
}

async function exchangeWithApi(credential: string): Promise<GoogleIdentity | null> {
  if (!API_URL) return null;
  const response = await fetch(`${API_URL.replace(/\/$/, '')}/auth/google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ credential }),
  });
  if (!response.ok) throw new Error('The studio could not verify your Google account.');
  const body = (await response.json().catch(() => null)) as {
    data?: {
      user?: {
        id?: string;
        name?: string;
        email?: string;
        role?: string;
        source?: string;
        isVerified?: boolean;
        createdAt?: string;
        avatarUrl?: string;
      };
      accessToken?: string;
      expiresIn?: number;
      refreshToken?: string;
    };
  } | null;
  const payload = body?.data;
  const googleUser = payload?.user;
  const email = (googleUser?.email ?? '').trim().toLowerCase();
  if (!email) throw new Error('The studio did not receive a Google email address.');
  const name = googleUser?.name?.trim() || email.split('@')[0];
  const user: UserRecord | undefined = googleUser
    ? {
        id: googleUser.id ?? uid('user'),
        name,
        email,
        role: googleUser.role === 'designer' ? 'designer' : googleUser.role === 'admin' ? 'admin' : 'client',
        source: 'google',
        secret: '',
        createdAt: googleUser.createdAt ?? new Date().toISOString(),
        profile: googleUser.avatarUrl ? { avatarUrl: googleUser.avatarUrl } : undefined,
      }
    : undefined;
  return { email, name, verified: googleUser?.isVerified ?? true, user };
}

export async function startGoogleSignIn(): Promise<GoogleIdentity> {
  if (!googleEnabled()) throw new Error('No Google client ID is configured.');
  await loadGis();

  const credential = await new Promise<string>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error, token?: string) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else if (token) resolve(token);
      else reject(new Error('Google sign-in was cancelled.'));
    };

    window.google!.accounts.id.initialize({
      client_id: CLIENT_ID,
      ux_mode: 'redirect',
      auto_select: false,
      callback: (response: { credential?: string; error?: string }) => {
        if (response.error) finish(new Error('Google sign-in was cancelled.'));
        else finish(undefined, response.credential);
      },
    });

    window.google!.accounts.id.prompt((notification) => {
      const note = notification as {
        isNotDisplayed?: () => boolean;
        isSkippedMoment?: () => boolean;
      };
      if (note.isNotDisplayed?.() || note.isSkippedMoment?.()) {
        finish(new Error('Google could not show its account picker. Try again in a normal browser window.'));
      }
    });
  });

  return (await exchangeWithApi(credential)) ?? decodeCredential(credential);
}
