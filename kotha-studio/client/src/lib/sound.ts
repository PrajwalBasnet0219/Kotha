/**
 * Interface sound effects are disabled: playCue/sound.* are no-ops and only
 * background music remains. Preference helpers stay so existing UI works.
 */

const PREF_KEY = 'kotha:sound';

let enabled = readPreference();

function readPreference(): boolean {
  try {
    return window.localStorage.getItem(PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function soundEnabled(): boolean {
  return enabled;
}

export function setSoundEnabled(next: boolean): void {
  enabled = next;
  try {
    window.localStorage.setItem(PREF_KEY, next ? 'on' : 'off');
  } catch {
    /* session only */
  }
  window.dispatchEvent(new CustomEvent('kotha:sound', { detail: { enabled: next } }));
}

export function toggleSound(): boolean {
  setSoundEnabled(!enabled);
  return enabled;
}

/** Call from a trusted gesture; no-op now (no sound-effect engine). */
export function unlockSound(): Promise<boolean> {
  return Promise.resolve(false);
}

/** Fire one semantic cue. No-op: interface sound effects are removed. */
export function playCue(..._args: unknown[]): void {
}

/** Small helper kept for compatibility; every method is silent. */
export const sound = {
  hover: () => undefined,
  press: () => undefined,
  select: () => undefined,
  open: () => undefined,
  close: () => undefined,
  success: () => undefined,
  error: () => undefined,
  info: () => undefined,
  toggleOn: () => undefined,
  toggleOff: () => undefined,
  connect: () => undefined,
  disconnect: () => undefined,
  processing: () => undefined,
};
