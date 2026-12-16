/** Token in memory only. */
let accessToken = '';

export function readAccessToken(): string {
  return accessToken;
}

export function writeAccessToken(token: string | null): void {
  accessToken = token ?? '';
  // legacy token cleanup
  try {
    window.localStorage.removeItem('kotha:access-token');
  } catch {
    /* storage may be unavailable */
  }
}
