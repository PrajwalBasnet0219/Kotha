import { createUISFX, type CueName, type PlayOptions, type UISFXPlayer } from 'uisfx';

/**
 * Interface sound for Kotha Studio.
 *
 * The sound design comes from uisfx (CC0 audio, MIT code). We use the `studio`
 * pack: tactile precision with warm restraint, which suits a drafting table
 * better than arcade bleeps. Nothing plays until the visitor has made a real
 * gesture, so browsers never block it and nobody is surprised by audio.
 */

const PREF_KEY = 'kotha:sound';
const PACK = 'studio' as const;

let player: UISFXPlayer | null = null;
let enabled = readPreference();
let unlocked = false;
let unlockPromise: Promise<boolean> | null = null;

function readPreference(): boolean {
  try {
    return window.localStorage.getItem(PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

function getPlayer(): UISFXPlayer {
  if (!player) {
    player = createUISFX({ pack: PACK, volume: 0.5, enabled });
  }
  return player;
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
  const engine = getPlayer();
  engine.setEnabled(next);
  if (!next) {
    engine.stopAll();
  } else {
    void unlockSound().then((ok) => {
      if (ok) engine.play('toggle-on');
    });
  }
  window.dispatchEvent(new CustomEvent('kotha:sound', { detail: { enabled: next } }));
}

export function toggleSound(): boolean {
  setSoundEnabled(!enabled);
  return enabled;
}

/** Call from a trusted gesture; safe to call repeatedly. */
export function unlockSound(): Promise<boolean> {
  if (!enabled) return Promise.resolve(false);
  if (unlocked) return Promise.resolve(true);
  if (!unlockPromise) {
    unlockPromise = getPlayer()
      .unlock()
      .then((ok) => {
        unlocked = ok;
        return ok;
      })
      .catch(() => false)
      .finally(() => {
        unlockPromise = null;
      });
  }
  return unlockPromise;
}

/** Fire one semantic cue. No-op while muted or before the first gesture. */
export function playCue(cue: CueName, options?: PlayOptions): void {
  if (!enabled) return;
  const engine = getPlayer();
  if (!unlocked) {
    void unlockSound().then((ok) => {
      if (ok) engine.play(cue, options);
    });
    return;
  }
  engine.play(cue, options);
}

/** A small helper for components that only need the common outcomes. */
export const sound = {
  hover: () => playCue('hover', { volume: 0.35 }),
  press: () => playCue('press', { volume: 0.5 }),
  select: () => playCue('select', { volume: 0.55 }),
  open: () => playCue('open', { volume: 0.5 }),
  close: () => playCue('close', { volume: 0.45 }),
  success: () => playCue('success', { volume: 0.6 }),
  error: () => playCue('error', { volume: 0.55 }),
  info: () => playCue('info', { volume: 0.5 }),
  toggleOn: () => playCue('toggle-on', { volume: 0.5 }),
  toggleOff: () => playCue('toggle-off', { volume: 0.5 }),
  connect: () => playCue('connect', { volume: 0.5 }),
  disconnect: () => playCue('disconnect', { volume: 0.45 }),
  processing: () => playCue('processing', { volume: 0.4 }),
};
