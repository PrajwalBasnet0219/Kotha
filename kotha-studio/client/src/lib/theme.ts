import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

const KEY = 'kotha:theme';
const EVENT = 'kotha:theme';
const SWITCH_CLASS = 'theme-switching';
const listeners = new Set<() => void>();
let switchTimer: number | null = null;

export function getTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function paint(theme: Theme): void {
  const root = document.documentElement;
  const changing = Boolean(root.dataset.theme) && root.dataset.theme !== theme;
  const reduced = changing ? prefersReducedMotion() : false;

  const commit = () => {
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0d0d0c' : '#f1f0ec');
    listeners.forEach((listener) => listener());
    window.dispatchEvent(new CustomEvent<Theme>(EVENT, { detail: theme }));
  };

  if (changing && !reduced) {
    root.classList.add(SWITCH_CLASS);
    if (switchTimer !== null) window.clearTimeout(switchTimer);
    switchTimer = window.setTimeout(() => {
      root.classList.remove(SWITCH_CLASS);
      switchTimer = null;
    }, 520);
  }

  // A view transition cross-fades the whole sheet, including canvases and
  // images that CSS colour transitions cannot reach. Browsers without it (or
  // with reduced motion) fall back to the class-based colour transition.
  const doc = document as Document & { startViewTransition?: (callback: () => void) => unknown };
  if (changing && !reduced && typeof doc.startViewTransition === 'function') {
    doc.startViewTransition(commit);
    return;
  }
  commit();
}

export function setTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    /* private mode still gets the theme for this session */
  }
  paint(theme);
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  const onEvent = () => listener();
  window.addEventListener(EVENT, onEvent);
  return () => {
    listeners.delete(listener);
    window.removeEventListener(EVENT, onEvent);
  };
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, getTheme, getTheme);
}

/** Read the saved choice, or the system preference, before the first paint. */
export function initTheme(): void {
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(KEY);
  } catch {}
  if (saved === 'light' || saved === 'dark') {
    paint(saved);
    return;
  }
  paint(window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}

/** Switch the sheet theme; a short colour transition smooths the change. */
export function toggleTheme(): void {
  setTheme(getTheme() === 'dark' ? 'light' : 'dark');
}
