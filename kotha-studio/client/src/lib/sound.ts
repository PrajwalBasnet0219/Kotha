/** pref key stuff */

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

/** unlock sound stuff */
export function unlockSound(): Promise<boolean> {
  return Promise.resolve(false);
}

/** play cue stuff */
export function playCue(..._args: unknown[]): void {
}

/** sound stuff */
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
