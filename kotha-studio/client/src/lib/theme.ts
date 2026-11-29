import { useSyncExternalStore } from 'react';
import { gsap } from './motion';

export type Theme = 'light' | 'dark';

const KEY = 'kotha:theme';
const EVENT = 'kotha:theme';
const listeners = new Set<() => void>();

let switching = false;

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

/**
 * The switch is an ink move: a blueprint frame is drafted, ink drops spread
 * across the window with a rough edge, the palette flips underneath, and the
 * ink lifts away. Reduced motion flips instantly.
 */
export function toggleTheme(): void {
  if (switching) return;

  const next: Theme = getTheme() === 'dark' ? 'light' : 'dark';
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reduced) {
    setTheme(next);
    return;
  }

  switching = true;

  const width = window.innerWidth;
  const height = window.innerHeight;

  const overlay = document.createElement('div');
  overlay.className = 'theme-craft';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.setProperty('--craft-sheet', next === 'dark' ? '#0d0d0c' : '#f1f0ec');
  overlay.style.setProperty('--craft-ink', next === 'dark' ? '#f2f0e9' : '#141414');

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'theme-craft__svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

  // A blueprint frame draws itself, then the new sheet sweeps down the window.
  const frame = document.createElementNS(ns, 'rect');
  frame.setAttribute('x', '18');
  frame.setAttribute('y', '18');
  frame.setAttribute('width', String(width - 36));
  frame.setAttribute('height', String(height - 36));
  frame.setAttribute('pathLength', '1');
  frame.setAttribute('class', 'theme-craft__frame');
  svg.append(frame);

  const guides: SVGPathElement[] = [];
  const gap = Math.max(64, Math.round(width / 12));
  for (let x = gap; x < width; x += gap) {
    const line = document.createElementNS(ns, 'path');
    line.setAttribute('d', `M ${x} 0 V ${height}`);
    line.setAttribute('pathLength', '1');
    line.setAttribute('class', 'theme-craft__guide');
    svg.append(line);
    guides.push(line);
  }
  for (let y = gap; y < height; y += gap) {
    const line = document.createElementNS(ns, 'path');
    line.setAttribute('d', `M 0 ${y} H ${width}`);
    line.setAttribute('pathLength', '1');
    line.setAttribute('class', 'theme-craft__guide');
    svg.append(line);
    guides.push(line);
  }

  const marks = [
    `M 26 26 h 18 M 26 26 v 18`,
    `M ${width - 26} 26 h -18 M ${width - 26} 26 v 18`,
    `M 26 ${height - 26} h 18 M 26 ${height - 26} v -18`,
    `M ${width - 26} ${height - 26} h -18 M ${width - 26} ${height - 26} v -18`,
  ];
  for (const d of marks) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    path.setAttribute('pathLength', '1');
    path.setAttribute('class', 'theme-craft__mark');
    svg.append(path);
  }

  overlay.append(svg);
  document.body.append(overlay);
  document.documentElement.classList.add('theme-changing');

  // Rough ink filter — the wash spreads with a hand-drawn edge.
  const defs = document.createElementNS(ns, 'defs');
  const filter = document.createElementNS(ns, 'filter');
  filter.setAttribute('id', 'theme-ink-rough');
  const turbulence = document.createElementNS(ns, 'feTurbulence');
  turbulence.setAttribute('type', 'fractalNoise');
  turbulence.setAttribute('baseFrequency', '0.014');
  turbulence.setAttribute('numOctaves', '3');
  turbulence.setAttribute('result', 'noise');
  const displace = document.createElementNS(ns, 'feDisplacementMap');
  displace.setAttribute('in', 'SourceGraphic');
  displace.setAttribute('in2', 'noise');
  displace.setAttribute('scale', '46');
  filter.append(turbulence, displace);
  defs.append(filter);
  svg.append(defs);

  // Interlocking ink drops: centre first, then the corners, so the sheet is
  // covered by an organic wash rather than a flat rectangle wipe.
  const drops: SVGCircleElement[] = [];
  const spots = [
    [width / 2, height / 2],
    [width * 0.18, height * 0.2],
    [width * 0.82, height * 0.24],
    [width * 0.22, height * 0.82],
    [width * 0.78, height * 0.78],
    [width * 0.5, height * 0.05],
    [width * 0.5, height * 0.95],
  ];
  for (const [cx, cy] of spots) {
    const drop = document.createElementNS(ns, 'circle');
    drop.setAttribute('cx', String(cx));
    drop.setAttribute('cy', String(cy));
    drop.setAttribute('r', '0');
    drop.setAttribute('fill', next === 'dark' ? '#0d0d0c' : '#f1f0ec');
    drop.setAttribute('filter', 'url(#theme-ink-rough)');
    drop.setAttribute('class', 'theme-craft__ink');
    svg.append(drop);
    drops.push(drop);
  }

  overlay.append(svg);
  document.body.append(overlay);
  document.documentElement.classList.add('theme-changing');

  const maxRadius = Math.hypot(width, height);
  const timeline = gsap.timeline({
    onComplete: () => {
      overlay.remove();
      document.documentElement.classList.remove('theme-changing');
      switching = false;
    },
  });

  timeline
    .fromTo(frame, { strokeDashoffset: 1, opacity: 0 }, { strokeDashoffset: 0, opacity: 1, duration: 0.3, ease: 'power2.out' }, 0)
    .fromTo('.theme-craft__mark', { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.28, ease: 'power2.out', stagger: 0.05 }, 0.04)
    .to(drops, {
      attr: { r: maxRadius },
      duration: 0.82,
      ease: 'power2.inOut',
      stagger: 0.055,
    }, 0.14)
    .call(() => setTheme(next), [], 0.58)
    .to([frame, ...Array.from(document.querySelectorAll('.theme-craft__mark'))], { opacity: 0, duration: 0.3 }, 0.9)
    .to(overlay, { opacity: 0, duration: 0.28 }, 1.22);
}
