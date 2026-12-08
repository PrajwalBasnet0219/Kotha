/**
 * The short-lived access token lives in memory only. The httpOnly refresh
 * cookie is the durable session, so an XSS can no longer read the access token
 * out of localStorage. A reload silently renews through `/auth/refresh`.
 */
let accessToken = '';

export function readAccessToken(): string {
  return accessToken;
}

export function writeAccessToken(token: string | null): void {
  accessToken = token ?? '';
  // Remove the value left behind by older builds.
  try {
    window.localStorage.removeItem('kotha:access-token');
  } catch {
    /* storage may be unavailable */
  }
}
