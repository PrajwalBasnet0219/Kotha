import { useEffect, useRef } from 'react';
import { gsap } from '../../lib/motion';
import { INTRO_EVENT, introWillPlay } from '../../lib/intro';
import { getLenis, startScroll, stopScroll } from '../../lib/smooth';

const WORD = ['K', 'O', 'T', 'H', 'A'];
const STUDIO = ['S', 'T', 'U', 'D', 'I', 'O'];

/** The wordmark is not set in type and revealed — it is drafted. Each letter
 *  sits in a measured cell, its contour is drawn by a pen, then the hatch
 *  fill floods in behind the line. */
const CELL = 144;
const BASELINE = 246;

function DraftWord() {
  return (
    <svg className="intro__draft" viewBox="0 0 720 300" aria-hidden="true" focusable="false">
      <defs>
        <pattern
          id="intro-hatch"
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <path className="intro__hatch-line" d="M0 0V6" strokeWidth="2.1" />
        </pattern>
        {WORD.map((_, index) => (
          <clipPath id={`intro-fill-${index}`} key={`clip-${index}`}>
            <rect
              className="intro__fill-clip"
              x={index * CELL}
              y="0"
              width="0"
              height="300"
            />
          </clipPath>
        ))}
      </defs>

      <g className="intro__guides">
        <path className="intro__guide" pathLength={1} d="M6 60H714" />
        <path className="intro__guide" pathLength={1} d="M6 246H714" />
      </g>

      {WORD.map((char, index) => {
        const x = index * CELL;
        return (
          <g className="intro__cell" key={`${char}-${index}`}>
            <path className="intro__tick" pathLength={1} d={`M${x} 46V262`} />
            <path className="intro__tick" pathLength={1} d={`M${x + CELL} 46V262`} />
            <text
              className="intro__glyph intro__glyph--fill"
              x={x + CELL / 2}
              y={BASELINE}
              textAnchor="middle"
              clipPath={`url(#intro-fill-${index})`}
            >
              {char}
            </text>
            <text
              className="intro__glyph intro__glyph--line"
              x={x + CELL / 2}
              y={BASELINE}
              textAnchor="middle"
            >
              {char}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** A small floor plan that the wordmark lies down into for the middle beat.
 *  It is drawn from the same drafting vocabulary as the landing sections:
 *  one outer wall, one inner line, a door swing and two dimension ticks. */
function PlanArt() {
  return (
    <svg className="intro__plan" viewBox="0 0 640 320" fill="none" aria-hidden="true">
      <defs>
        <pattern
          id="intro-plan-hatch"
          width="9"
          height="9"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <path className="intro__plan-hatch" d="M0 0V9" strokeWidth="0.8" />
        </pattern>
      </defs>
      <rect className="intro__plan-fill" x="92" y="72" width="456" height="176" fill="url(#intro-plan-hatch)" />
      <path className="intro__plan-path" pathLength={1} d="M80 60 H560 V260 H80 Z" />
      <path className="intro__plan-path intro__plan-thin" pathLength={1} d="M92 72 H548 V248 H92 Z" />
      <path className="intro__plan-path" pathLength={1} d="M330 72 V170 H548" />
      <path className="intro__plan-path" pathLength={1} d="M330 208 V248" />
      <path className="intro__plan-path" pathLength={1} d="M330 170 A38 38 0 0 1 368 208" />
      <path className="intro__plan-path" pathLength={1} d="M330 208 H368" />
      <path className="intro__plan-path intro__plan-thin" pathLength={1} d="M150 120 H240 V190 H150 Z" />
      <path className="intro__plan-path intro__plan-thin" pathLength={1} d="M420 120 H500 V170 H420 Z" />
      <path className="intro__plan-path intro__plan-thin" pathLength={1} d="M80 286 H560" />
      <path className="intro__plan-path intro__plan-thin" pathLength={1} d="M80 278 V294 M560 278 V294" />
      <path className="intro__plan-path intro__plan-thin" pathLength={1} d="M608 60 V260" />
      <path className="intro__plan-path intro__plan-thin" pathLength={1} d="M600 60 H616 M600 260 H616" />
      <text className="intro__plan-label" x="230" y="232">LIVING</text>
      <text className="intro__plan-label" x="452" y="214">KITCHEN</text>
      <text className="intro__plan-label intro__plan-label--dim" x="318" y="292">4 200 mm</text>
    </svg>
  );
}

export function Intro({ compact = false }: { compact?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const countRef = useRef<HTMLSpanElement>(null);
  const statusRef = useRef<HTMLSpanElement>(null);
  const meterRef = useRef<HTMLElement>(null);
  const playable = introWillPlay();

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !playable) return;

    stopScroll();
    document.documentElement.classList.add('intro-lock');

    let cancelled = false;
    let finished = false;
    let timeline: gsap.core.Timeline | null = null;
    let timer = 0;
    let fontTimer = 0;

    const unlock = () => {
      document.documentElement.classList.remove('intro-lock');
      startScroll();
      getLenis()?.resize();
      window.setTimeout(() => getLenis()?.resize(), 120);
    };

    const begin = () => {
      window.dispatchEvent(new Event(INTRO_EVENT));
      unlock();
    };

    const complete = () => {
      if (finished) return;
      finished = true;
      begin();
      root.style.visibility = 'hidden';
      window.setTimeout(() => {
        import('../../lib/motion').then(({ ScrollTrigger }) => ScrollTrigger.refresh());
      }, 80);
    };

    const say = (text: string) => {
      if (statusRef.current) statusRef.current.textContent = text;
    };

    const play = () => {
      if (cancelled || finished) return;

      const outlines = root.querySelectorAll<SVGTextElement>('.intro__glyph--line');
      const fills = root.querySelectorAll<SVGRectElement>('.intro__fill-clip');
      const guides = root.querySelectorAll<SVGPathElement>('.intro__guide');
      const ticks = root.querySelectorAll<SVGPathElement>('.intro__tick');
      const studio = root.querySelectorAll<HTMLElement>('.intro__studio-letter');
      const plan = root.querySelector<SVGElement>('.intro__plan');
      const planFill = root.querySelector<SVGRectElement>('.intro__plan-fill');
      const planLabels = root.querySelectorAll<SVGTextElement>('.intro__plan-label');
      const planPaths = root.querySelectorAll<SVGPathElement>('.intro__plan-path');
      const stage = root.querySelector<HTMLElement>('.intro__stage');
      const type = root.querySelector<HTMLElement>('.intro__type');
      const dimLine = root.querySelector<HTMLElement>('.intro__dim-line');
      const dimTicks = root.querySelectorAll<HTMLElement>('.intro__dim-tick');
      const dimLabel = root.querySelector<HTMLElement>('.intro__dim-label');
      const rules = root.querySelectorAll<HTMLElement>('.intro__rule');
      const note = root.querySelector<HTMLElement>('.intro__note');
      const frame = root.querySelectorAll<HTMLElement>('.intro__frame-edge');
      const crops = root.querySelectorAll<HTMLElement>('.intro__crop');
      const meta = root.querySelectorAll<HTMLElement>('.intro__meta, .intro__foot');
      const meter = meterRef.current;
      const counter = { value: 0 };

      const tick = () => {
        if (countRef.current) {
          countRef.current.textContent = String(Math.round(counter.value)).padStart(2, '0');
        }
      };

      // The contour length of each glyph is unknown, so give the pen a generous
      // run: the dash is longer than the outline, which keeps the line single
      // and lets the letter finish a little before the tween does.
      outlines.forEach((glyph) => {
        const box = glyph.getBBox();
        const length = Math.ceil((box.width + box.height) * 3.4);
        glyph.style.strokeDasharray = `${length}`;
        glyph.dataset.len = String(length);
      });

      gsap.set(outlines, { strokeDashoffset: (_, el) => Number((el as SVGTextElement).dataset.len) });
      gsap.set(fills, { attr: { width: 0 } });
      gsap.set(guides, { strokeDashoffset: 1 });
      gsap.set(ticks, { strokeDashoffset: 1 });
      gsap.set(studio, { opacity: 0, y: 12 });
      gsap.set(plan, { opacity: 0 });
      gsap.set(planFill, { opacity: 0 });
      gsap.set(planLabels, { opacity: 0 });
      gsap.set(planPaths, { strokeDashoffset: 1 });
      gsap.set(dimLine, { scaleX: 0 });
      gsap.set(dimTicks, { opacity: 0 });
      gsap.set(dimLabel, { opacity: 0 });
      gsap.set(rules, { scaleX: 0 });
      gsap.set(note, { opacity: 0 });
      gsap.set(frame, { scaleX: 0, scaleY: 0 });
      gsap.set(crops, { opacity: 0 });
      gsap.set(stage, { rotateX: 0, scale: 1, y: 0 });
      gsap.set(meter, { scaleX: 0, transformOrigin: '0% 50%' });

      timeline = gsap.timeline({
        defaults: { ease: 'power3.out' },
        onComplete: complete,
      });

      timeline
        .call(() => say('Measuring sheet'), [], 0)
        .to(frame, { scaleX: 1, scaleY: 1, duration: 0.9, ease: 'expo.out' }, 0.05)
        .to(crops, { opacity: 1, duration: 0.5, stagger: 0.05 }, 0.25)
        .to(meter, { scaleX: 1, duration: 2.5, ease: 'none' }, 0.1)
        .to(counter, { value: 100, duration: 2.5, ease: 'power1.inOut', onUpdate: tick }, 0.1)
        .call(() => say('Drafting the word'), [], 0.62)
        .to(guides, { strokeDashoffset: 0, duration: 0.6, stagger: 0.07, ease: 'power2.out' }, 0.68)
        .to(ticks, { strokeDashoffset: 0, duration: 0.32, stagger: 0.03, ease: 'power2.out' }, 0.82)
        .to(outlines, {
          strokeDashoffset: 0,
          duration: 0.6,
          stagger: 0.115,
          ease: 'none',
        }, 0.95)
        .to(fills, {
          attr: { width: CELL },
          duration: 0.52,
          stagger: 0.115,
          ease: 'power1.inOut',
        }, 1.06)
        .to(dimLine, { scaleX: 1, duration: 0.85, ease: 'expo.out' }, 1.95)
        .to(dimTicks, { opacity: 1, duration: 0.3, stagger: 0.06 }, 2.05)
        .to(dimLabel, { opacity: 1, duration: 0.45 }, 2.2)
        .to(studio, { opacity: 1, y: 0, duration: 0.55, stagger: 0.045 }, 2.4)
        .to(rules, { scaleX: 1, duration: 0.8, ease: 'expo.out' }, 2.45)
        .to(note, { opacity: 1, duration: 0.6 }, 2.6)
        .call(() => say('Lifting the plan'), [], 2.95)
        .to(stage, { rotateX: 72, scale: 0.9, y: '7%', duration: 0.85, ease: 'power3.inOut' }, 3)
        .to(type, { opacity: 0.18, duration: 0.5, ease: 'power2.inOut' }, 3.2)
        .to(plan, { opacity: 1, duration: 0.4 }, 3.35)
        .to(planFill, { opacity: 0.55, duration: 0.6 }, 3.6)
        .to(planPaths, {
          strokeDashoffset: 0,
          duration: 0.85,
          stagger: 0.02,
          ease: 'power2.out',
        }, 3.4)
        .to(planLabels, { opacity: 1, duration: 0.4, stagger: 0.08 }, 3.95)
        .call(() => say('Returning to the sheet'), [], 4.4)
        .to(plan, { opacity: 0, duration: 0.4 }, 4.45)
        .to(stage, { rotateX: 0, scale: 1, y: 0, duration: 0.9, ease: 'power3.inOut' }, 4.47)
        .to(type, { opacity: 1, duration: 0.45 }, 4.6)
        .call(() => say('Handing over'), [], 5.2)
        .to(meta, { opacity: 0, duration: 0.3 }, 5.25)
        .to(root, { yPercent: -100, duration: 1, ease: 'power4.inOut' }, 5.25)
        .call(begin, [], 5.25)
        .to(type, { opacity: 0, duration: 0.5, ease: 'power2.in' }, 5.57);

      if (compact) timeline.timeScale(2.15);
    };

    timer = window.setTimeout(() => {
      if (cancelled) return;
      if (!document.fonts) {
        play();
        return;
      }
      Promise.race([
        document.fonts.ready,
        new Promise<void>((resolve) => {
          fontTimer = window.setTimeout(resolve, 900);
        }),
      ])
        .then(play)
        .catch(play);
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearTimeout(fontTimer);
      timeline?.kill();
      if (!finished) unlock();
    };
  }, [playable, compact]);

  if (!playable) return null;

  return (
    <div className="intro" ref={rootRef}>
      <div className="intro__grid" aria-hidden="true" />
      <div className="intro__frame" aria-hidden="true">
        <span className="intro__frame-edge intro__frame-edge--t" />
        <span className="intro__frame-edge intro__frame-edge--r" />
        <span className="intro__frame-edge intro__frame-edge--b" />
        <span className="intro__frame-edge intro__frame-edge--l" />
      </div>
      <span className="intro__crop intro__crop--tl" aria-hidden="true" />
      <span className="intro__crop intro__crop--tr" aria-hidden="true" />
      <span className="intro__crop intro__crop--bl" aria-hidden="true" />
      <span className="intro__crop intro__crop--br" aria-hidden="true" />

      <div className="intro__meta intro__meta--top">
        <span className="mono">Kotha Studio</span>
        <span className="mono">Sheet A-00 · 1:50</span>
      </div>

      <div className="intro__scene">
        <div className="intro__stage">
          <PlanArt />

          <div className="intro__type">
            <h1 className="intro__word" aria-label="Kotha">
              <DraftWord />
            </h1>

            <div className="intro__under">
              <span className="intro__rule" />
              <span className="intro__studio" aria-hidden="true">
                {STUDIO.map((char, index) => (
                  <span className="intro__studio-letter" key={`${char}-${index}`}>
                    {char}
                  </span>
                ))}
              </span>
              <span className="intro__rule" />
            </div>

            <div className="intro__dim" aria-hidden="true">
              <span className="intro__dim-tick intro__dim-tick--l" />
              <span className="intro__dim-line" />
              <span className="intro__dim-tick intro__dim-tick--r" />
              <span className="intro__dim-label mono">4 200 mm</span>
            </div>
          </div>
        </div>
      </div>

      <p className="intro__note mono">kotha · a room, a word, a story</p>

      <div className="intro__foot">
        <div className="intro__meter">
          <i ref={meterRef} />
        </div>
        <div className="intro__foot-row">
          <span className="intro__status mono" ref={statusRef}>
            Measuring sheet
          </span>
          <span className="intro__count mono" ref={countRef}>
            00
          </span>
        </div>
      </div>
    </div>
  );
}
