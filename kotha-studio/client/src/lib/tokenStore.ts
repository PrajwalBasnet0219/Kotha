/**
 * Access token lives in memory only; the httpOnly refresh cookie is the durable
 * session, so XSS can't read the token from localStorage. Reload renews silently.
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
