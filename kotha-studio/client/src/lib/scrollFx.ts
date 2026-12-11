import { useEffect, type RefObject } from 'react';
import { gsap, reducedMotion } from './motion';

export interface StageDriftOptions {
  /** Vertical offset (px) when the element enters from the bottom. */
  from?: number;
  /** Vertical offset (px) when the element leaves at the top. */
  to?: number;
  /** Starting rotation in degrees (0 keeps the sheet straight). */
  rotateFrom?: number;
  /** Starting scale; 1 keeps the sheet at its natural size. */
  scaleFrom?: number;
  start?: string;
  end?: string;
  scrub?: number | boolean;
}

/**
 * A quiet scroll-linked drift for the big drawing stages. It is deliberately
 * small: the page is a drafting sheet, not a theme-park ride. Transforms only,
 * so layout and sticky positioning stay untouched, and it is skipped entirely
 * when the visitor asks for reduced motion.
 */
export function useStageDrift<T extends HTMLElement>(
  ref: RefObject<T | null>,
  options: StageDriftOptions = {},
): void {
  const {
    from = 26,
    to = -18,
    rotateFrom = 0,
    scaleFrom = 1,
    start = 'top bottom',
    end = 'bottom top',
    scrub = 0.6,
  } = options;

  useEffect(() => {
    const element = ref.current;
    if (!element || reducedMotion()) return;

    const tween = gsap.fromTo(
      element,
      { y: from, rotate: rotateFrom, scale: scaleFrom },
      {
        y: to,
        rotate: 0,
        scale: 1,
        ease: 'none',
        scrollTrigger: {
          trigger: element,
          start,
          end,
          scrub,
          invalidateOnRefresh: true,
        },
      },
    );

    return () => {
      tween.scrollTrigger?.kill();
      tween.kill();
    };
  }, [ref, from, to, rotateFrom, scaleFrom, start, end, scrub]);
}
