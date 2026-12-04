import { useEffect, useRef, useState } from 'react';
import { gsap, reducedMotion } from '../../lib/motion';
import TechText from '../reactbits/TechText';

/** Four irregular slices per letter — just enough to read as a break without
 *  turning the wordmark into confetti. Shared edges tile the glyph box. */
const PIECES = [
  'polygon(0% 0%, 54% 0%, 47% 47%, 0% 53%)',
  'polygon(54% 0%, 100% 0%, 100% 56%, 47% 47%)',
  'polygon(0% 53%, 47% 47%, 51% 100%, 0% 100%)',
  'polygon(47% 47%, 100% 56%, 100% 100%, 51% 100%)',
];

const DRIFT = [
  { x: -7, y: -6, rotate: -5 },
  { x: 7, y: -5, rotate: 5 },
  { x: -6, y: 7, rotate: 4 },
  { x: 6, y: 6, rotate: -4 },
];

type ShatterWordProps = {
  text: string;
  className?: string;
  /** Hold the reveal until the intro sheet lifts. */
  play?: boolean;
  delay?: number;
};

/**
 * The hero wordmark. Each glyph is split into four clipped layers so the
 * letter can break apart and reassemble on hover. The reveal lifts the whole
 * glyph as one piece, so the word still reads as a single printed mark on
 * arrival. Reduced motion keeps the static wordmark.
 */
export function ShatterWord({ text, className = '', play = true, delay = 0 }: ShatterWordProps) {
  const ref = useRef<HTMLHeadingElement>(null);
  const busy = useRef(false);
  const [hovered, setHovered] = useState(false);

  // Arrival: the same printed lift the rest of the page uses.
  useEffect(() => {
    const el = ref.current;
    if (!el || !play) return;
    const glyphs = el.querySelectorAll<HTMLElement>('.shatter-glyph');
    if (!glyphs.length) return;

    if (reducedMotion()) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        glyphs,
        { yPercent: 118, opacity: 0, rotate: (i: number) => (i % 2 === 0 ? -5 : 5), filter: 'blur(6px)' },
        {
          yPercent: 0,
          opacity: 1,
          rotate: 0,
          filter: 'blur(0px)',
          duration: 1.15,
          delay,
          stagger: { each: 0.07, from: 'start' },
          ease: 'expo.out',
        },
      );
    }, el);

    return () => ctx.revert();
  }, [delay, play]);

  const resetShatter = () => {
    const el = ref.current;
    if (!el) return;
    const pieces = Array.from(el.querySelectorAll<HTMLElement>('.shatter-piece'));
    if (!pieces.length) return;
    gsap.killTweensOf(pieces);
    pieces.forEach((piece) => piece.classList.remove('is-shattered'));
    gsap.to(pieces, {
      x: 0,
      y: 0,
      rotate: 0,
      opacity: 1,
      duration: reducedMotion() ? 0 : 0.55,
      ease: 'power3.inOut',
      stagger: { each: 0.01, from: 'start' },
    });
    busy.current = false;
  };

  const shatter = (event?: React.PointerEvent<HTMLElement>) => {
    const el = ref.current;
    if (!el || busy.current || reducedMotion()) return;
    const pieces = Array.from(el.querySelectorAll<HTMLElement>('.shatter-piece'));
    if (!pieces.length) return;

    // Localized shatter: only the slices under (or nearest) the cursor break.
    // The whole word never shatters at once.
    let targets = pieces;
    if (event) {
      const rect = el.getBoundingClientRect();
      const cx = event.clientX - rect.left;
      const cy = event.clientY - rect.top;
      const radius = 96;
      const inside = pieces.filter((piece) => {
        const r = piece.getBoundingClientRect();
        const px = r.left + r.width / 2 - rect.left;
        const py = r.top + r.height / 2 - rect.top;
        return Math.hypot(px - cx, py - cy) <= radius;
      });
      if (inside.length) {
        targets = inside;
      } else {
        let best = pieces[0];
        let bestD = Infinity;
        for (const piece of pieces) {
          const r = piece.getBoundingClientRect();
          const px = r.left + r.width / 2 - rect.left;
          const py = r.top + r.height / 2 - rect.top;
          const d = Math.hypot(px - cx, py - cy);
          if (d < bestD) {
            bestD = d;
            best = piece;
          }
        }
        targets = [best];
      }
    } else {
      // No cursor: shatter a single quiet slice, never the whole wordmark.
      targets = [pieces[Math.floor(Math.random() * pieces.length)]];
    }

    busy.current = true;
    const timeline = gsap.timeline({
      onComplete: () => {
        busy.current = false;
      },
    });

    // Shattered slices float independently while the cursor is on the word.
    targets.forEach((piece) => piece.classList.add('is-shattered'));
    timeline.to(targets, {
      x: (i: number) => DRIFT[i % 4].x,
      y: (i: number) => DRIFT[i % 4].y,
      rotate: (i: number) => DRIFT[i % 4].rotate,
      opacity: 0.9,
      duration: 0.28,
      ease: 'power2.out',
      stagger: { each: 0.006, from: 'start' },
    });
  };

  // One quiet shatter after the arrival, so the mark shows what it does.
  useEffect(() => {
    if (!play || reducedMotion()) return;
    const timer = window.setTimeout(() => {
      if (!hovered) shatter();
    }, (delay + 1.6) * 1000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play, delay]);

  return (
    <h1
      ref={ref}
      className={`wordmark shatter ${className}`.trim()}
      aria-label={text}
      onPointerMove={(event) => {
        setHovered(true);
        // Localized shatter only; don't stack animations or reassemble.
        if (!busy.current) shatter(event);
      }}
      onPointerLeave={() => {
        setHovered(false);
        resetShatter();
      }}
    >
      <span className="shatter-word" aria-hidden="true">
        {Array.from(text).map((char, charIndex) => (
          <span className="shatter-char" key={`${char}-${charIndex}`}>
            <span className="shatter-glyph">
              <span className="shatter-size" aria-hidden="true">
                {char}
              </span>
              {PIECES.map((clip, pieceIndex) => (
                <span
                  className="shatter-piece"
                  key={pieceIndex}
                  style={{ clipPath: clip, WebkitClipPath: clip }}
                >
                  {char}
                </span>
              ))}
            </span>
          </span>
        ))}
      </span>
      {/* React Bits TechText: dashed-vector surround on the shattered piece.
          No duplicate shattered word; it only adds the frame/speck effect. */}
      <span className="shatter-tech" aria-hidden="true">
        <TechText
          text=""
          reveal="area"
          selection={false}
          draggable={false}
          clickKick={false}
          labels={false}
          specks={10}
          sweep={false}
          intro="none"
          guides={false}
        />
      </span>
    </h1>
  );
}
