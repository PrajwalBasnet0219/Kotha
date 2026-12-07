import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

const KEY = 'kotha:theme';
const EVENT = 'kotha:theme';
const listeners = new Set<() => void>();

export function getTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function paint(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0d0d0c' : '#f1f0ec');
  listeners.forEach((listener) => listener());
  window.dispatchEvent(new CustomEvent<Theme>(EVENT, { detail: theme }));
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
  } catch {
    /* ignore */
  }
  if (saved === 'light' || saved === 'dark') {
    paint(saved);
    return;
  }
  paint(window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}

/** Keep theme switching immediate; only short colour/border transitions remain. */
export function toggleTheme(): void {
  setTheme(getTheme() === 'dark' ? 'light' : 'dark');
}
