import type { Roof } from './types';

/** Device-local design defaults, set on the profile and reused by Studio. */
export type DesignDefaults = {
  /** Head-to-floor height for a placed scale figure, in millimetres. */
  humanHeight: number;
  /** Roof applied to a new floor, or null for no roof. */
  roof: Roof | null;
};

const KEY = 'kotha:design-defaults:v1';

export const NEW_ROOF: Roof = {
  type: 'gable',
  pitch: 28,
  overhang: 450,
  ridge: 0.5,
  lift: 0,
  includeBalcony: false,
};

const FALLBACK: DesignDefaults = { humanHeight: 1750, roof: null };

export function readDesignDefaults(): DesignDefaults {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return { ...FALLBACK };
    const parsed = JSON.parse(raw) as Partial<DesignDefaults>;
    const height = Number(parsed.humanHeight);
    return {
      humanHeight:
        Number.isFinite(height) && height >= 800 && height <= 2400 ? height : FALLBACK.humanHeight,
      roof: parsed.roof
        ? {
            ...NEW_ROOF,
            ...parsed.roof,
            pitch: Math.max(0, Math.min(60, Number(parsed.roof.pitch ?? NEW_ROOF.pitch))),
            overhang: Math.max(0, Math.min(1500, Number(parsed.roof.overhang ?? NEW_ROOF.overhang))),
          }
        : null,
    };
  } catch {
    return { ...FALLBACK };
  }
}

export function writeDesignDefaults(next: DesignDefaults): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* keep working in memory */
  }
  try { window.dispatchEvent(new CustomEvent('kotha:ui-preference')); } catch { /* non-browser */ }
}
