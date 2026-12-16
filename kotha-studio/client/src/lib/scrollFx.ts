import { useEffect, type RefObject } from 'react';
import { gsap, reducedMotion } from './motion';

export interface StageDriftOptions {
  /** vertical offset px stuff */
  from?: number;
  /** vertical offset px stuff */
  to?: number;
  /** rotate stuff */
  rotateFrom?: number;
  /** scale stuff */
  scaleFrom?: number;
  start?: string;
  end?: string;
  scrub?: number | boolean;
}

/** stage drift stuff */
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
