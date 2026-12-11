/**
 * Shared background-music preference.
 *
 * The bottom-left music panel and the speaker in the navigation must agree:
 * a mute pressed in one place has to silence the track everywhere, and the
 * icon has to follow. The preference is stored per device.
 */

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
