/** Shared per-device music preference so the panel and nav speaker stay in sync. */

export const MUSIC_MUTE_KEY = 'kotha:music-muted';
export const MUSIC_VOLUME_KEY = 'kotha:music-volume:v2';
export const MUSIC_MUTE_EVENT = 'kotha:music-muted';

export function readMusicMuted(): boolean {
  try {
    return window.localStorage.getItem(MUSIC_MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeMusicMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUSIC_MUTE_KEY, muted ? '1' : '0');
  } catch {
    /* private mode: the session still works */
  }
  window.dispatchEvent(new CustomEvent(MUSIC_MUTE_EVENT, { detail: { muted } }));
}
