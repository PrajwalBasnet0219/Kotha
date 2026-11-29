import { useEffect, useRef } from 'react';
import { useTheme } from '../../lib/theme';
import { reducedMotion } from '../../lib/motion';

/** Monochrome dotted-wave field inspired by React Bits Dotted Waves (Pro). */
export function DottedWaves() {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useTheme();

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frame = 0;
    let alive = true;
    let w = 0;
    let h = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (time: number) => {
      if (!alive) return;
      const ink = getComputedStyle(document.documentElement)
        .getPropertyValue('--ink-38')
        .trim() || '#888';
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = ink;

      const gap = 26;
      const phase = reducedMotion() ? 0 : time / 1700;
      for (let y = -gap; y < h + gap; y += gap) {
        for (let x = -gap; x < w + gap; x += gap) {
          const wave = Math.sin(x * 0.006 + y * 0.018 + phase) * 9;
          const wave2 = Math.cos(y * 0.01 - phase * 0.7) * 6;
          const px = x + wave;
          const py = y + wave2;
          const dist = Math.hypot(px - w / 2, py - h / 2) / Math.max(w, h);
          const alpha = Math.max(0, 0.42 - dist * 0.6);
          if (alpha <= 0.02) continue;
          ctx.globalAlpha = alpha;
          const r = 1.35 + Math.sin(x * 0.01 + phase) * 0.35;
          ctx.beginPath();
          ctx.arc(px, py, Math.max(0.7, r), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      if (!reducedMotion()) frame = requestAnimationFrame(draw);
    };

    resize();
    frame = requestAnimationFrame(draw);
    window.addEventListener('resize', resize);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
    };
  }, [theme]);

  return <canvas ref={ref} className="landing-waves" aria-hidden="true" />;
}
