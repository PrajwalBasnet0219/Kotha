import { useEffect, useRef } from 'react';
import { gsap, reducedMotion } from '../../lib/motion';

type FloatWordProps = {
  text: string;
  className?: string;
  /** Hold the reveal until the intro sheet lifts. */
  play?: boolean;
  delay?: number;
};

/**
 * The hero wordmark. Each letter arrives as one printed piece and then floats
 * on its own small, slow orbit — enough to feel drawn by hand, never enough to
 * stop reading the word. No shatter, no confetti. Reduced motion keeps the
 * wordmark perfectly still.
 */
export function ShatterWord({ text, className = '', play = true, delay = 0 }: FloatWordProps) {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !play) return;
    const letters = Array.from(el.querySelectorAll<HTMLElement>('.float-char'));
    if (!letters.length || reducedMotion()) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        letters,
        {
          yPercent: 112,
          opacity: 0,
          rotate: (i: number) => (i % 2 === 0 ? -4 : 4),
          filter: 'blur(5px)',
        },
        {
          yPercent: 0,
          opacity: 1,
          rotate: 0,
          filter: 'blur(0px)',
          duration: 1.1,
          delay,
          stagger: { each: 0.06, from: 'start' },
          ease: 'expo.out',
          onComplete: () => {
            // Independent, very small drift. Each letter gets its own timing
            // so the group never pulses together like one block.
            letters.forEach((letter, index) => {
              const direction = index % 2 === 0 ? 1 : -1;
              gsap.to(letter, {
                y: direction * (5 + (index % 4)),
                x: index % 2 === 0 ? 2.4 : -2.4,
                rotate: direction * (1.4 + (index % 2) * 0.8),
                duration: 4.2 + (index % 4) * 0.6,
                delay: index * 0.16,
                ease: 'sine.inOut',
                repeat: -1,
                yoyo: true,
              });
            });
          },
        },
      );
    }, el);

    return () => ctx.revert();
  }, [delay, play]);

  return (
    <h1 ref={ref} className={`wordmark float-word ${className}`.trim()} aria-label={text}>
      <span className="float-word__inner" aria-hidden="true">
        {Array.from(text).map((char, index) => (
          <span className="float-char" key={`${char}-${index}`}>
            {char}
          </span>
        ))}
      </span>
    </h1>
  );
}
