import { useEffect, useRef } from 'react';
import { gsap } from '../../lib/motion';
import { INTRO_EVENT, introWillPlay } from '../../lib/intro';
import { getLenis, startScroll, stopScroll } from '../../lib/smooth';

/** Line art for the top-down sheet. Kept in one place so the loader can draw it,
 *  dissolve it into objects, then draw the very same plan again. */
function PlanArt() {
  return (
    <>
      <path className="intro__draw" pathLength={1} d="M360 250 H840 V550 H360 Z" />
      <path className="intro__draw" pathLength={1} d="M372 262 H828 V538 H372 Z" />

      <path className="intro__draw" pathLength={1} d="M620 262 V410 H828" />
      <path className="intro__draw" pathLength={1} d="M620 448 V538" />
      <path className="intro__draw" pathLength={1} d="M620 410 A38 38 0 0 1 658 448" />
      <path className="intro__draw" pathLength={1} d="M620 448 H658" />

      <path className="intro__draw intro__thin" pathLength={1} d="M470 250 H570" />
      <path className="intro__draw intro__thin" pathLength={1} d="M470 262 H570" />
      <path className="intro__draw intro__thin" pathLength={1} d="M470 250 V262 M570 250 V262" />

      <path className="intro__draw" pathLength={1} d="M360 340 V440" />
      <path className="intro__draw" pathLength={1} d="M360 440 A80 80 0 0 1 440 360" />
      <path className="intro__draw" pathLength={1} d="M360 440 H440" />

      <path className="intro__draw intro__thin" pathLength={1} d="M392 285 H520 V340 H392 Z" />
      <path className="intro__draw intro__thin" pathLength={1} d="M402 295 H510 V330 H402 Z" />
      <path className="intro__draw intro__thin" pathLength={1} d="M420 390 H520 V450 H420 Z" />
      <circle className="intro__draw intro__thin" pathLength={1} cx="700" cy="330" r="52" />
      <path className="intro__draw intro__thin" pathLength={1} d="M660 285 H740 V375 H660 Z" />
      <path className="intro__draw intro__thin" pathLength={1} d="M650 440 H800 V520 H650 Z" />
      <path className="intro__draw intro__thin" pathLength={1} d="M650 465 H800" />

      <path className="intro__draw intro__thin" pathLength={1} d="M360 600 H840" />
      <path className="intro__draw intro__thin" pathLength={1} d="M360 592 V608 M840 592 V608" />
      <path className="intro__draw intro__thin" pathLength={1} d="M880 250 V550" />
      <path className="intro__draw intro__thin" pathLength={1} d="M872 250 H888 M872 550 H888" />
    </>
  );
}

/** Elevations that the plan turns into for the middle beat. */
function ObjectArt() {
  return (
    <>
      <path className="intro__draw intro__thin" pathLength={1} d="M250 560 H950" />

      <path className="intro__draw" pathLength={1} d="M300 470 V400 H360 V470" />
      <path className="intro__draw" pathLength={1} d="M290 470 H370 V495 H290 Z" />
      <path className="intro__draw" pathLength={1} d="M300 495 V555" />
      <path className="intro__draw" pathLength={1} d="M360 495 V555" />

      <path className="intro__draw" pathLength={1} d="M450 455 H570" />
      <path className="intro__draw" pathLength={1} d="M450 455 V470 H570 V455" />
      <path className="intro__draw" pathLength={1} d="M460 470 V555" />
      <path className="intro__draw" pathLength={1} d="M560 470 V555" />
      <path className="intro__draw" pathLength={1} d="M500 455 H520" />
      <path className="intro__draw" pathLength={1} d="M510 455 V405" />
      <path className="intro__draw" pathLength={1} d="M492 405 H528 L520 380 H500 Z" />

      <path className="intro__draw" pathLength={1} d="M640 470 V415 H790 V470" />
      <path className="intro__draw" pathLength={1} d="M630 470 H800 V515 H630 Z" />
      <path className="intro__draw" pathLength={1} d="M630 470 V445 H648 V470" />
      <path className="intro__draw" pathLength={1} d="M782 470 V445 H800 V470" />
      <path className="intro__draw" pathLength={1} d="M700 470 V515" />
      <path className="intro__draw" pathLength={1} d="M640 515 V555" />
      <path className="intro__draw" pathLength={1} d="M790 515 V555" />

      <path className="intro__draw" pathLength={1} d="M850 555 V445 H1010 V555" />
      <path className="intro__draw" pathLength={1} d="M830 445 L930 365 L1030 445" />
      <path className="intro__draw" pathLength={1} d="M905 555 V500 H950 V555" />
      <path className="intro__draw" pathLength={1} d="M870 470 H900 V500 H870 Z" />
      <path className="intro__draw" pathLength={1} d="M885 470 V500 M870 485 H900" />
      <path className="intro__draw" pathLength={1} d="M980 420 V445" />
    </>
  );
}

export function Intro({ compact = false }: { compact?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const countRef = useRef<HTMLSpanElement>(null);
  const statusRef = useRef<HTMLSpanElement>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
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
      const planA = root.querySelectorAll<SVGPathElement>(
        '.intro__plan:not(.intro__plan--return) .intro__draw',
      );
      const objects = root.querySelectorAll<SVGPathElement>('.intro__objects .intro__draw');
      const planB = root.querySelectorAll<SVGPathElement>('.intro__plan--return .intro__draw');
      const counter = { value: 0 };
      const tick = () => {
        if (countRef.current) {
          countRef.current.textContent = String(Math.round(counter.value)).padStart(2, '0');
        }
      };

      gsap.set([planA, objects, planB], { strokeDashoffset: 1 });
      gsap.set(['.intro__plan', '.intro__objects'], { transformOrigin: '50% 50%' });
      gsap.set('.intro__objects', { scale: 0.94 });
      gsap.set('.intro__plan--return', { scale: 0.92 });

      timeline = gsap.timeline({
        defaults: { ease: 'power2.out' },
        onComplete: complete,
      });
      timelineRef.current = timeline;

      timeline
        .call(() => say('Drawing plan'), [], 0.1)
        .to('.intro__plan:not(.intro__plan--return)', { opacity: 1, scale: 1, duration: 0.3 }, 0.05)
        .to(planA, { strokeDashoffset: 0, duration: 0.6, stagger: 0.028 }, 0.1)
        .to(counter, {
          value: 34,
          duration: 1.05,
          ease: 'power1.inOut',
          onUpdate: tick,
        }, 0.1)
        .to('.intro__plan:not(.intro__plan--return)', { opacity: 0, scale: 0.92, y: -12, duration: 0.5, ease: 'power2.in' }, 1.2)
        .call(() => say('Lifting pieces'), [], 1.35)
        .to('.intro__objects', { opacity: 1, scale: 1, duration: 0.3 }, 1.25)
        .to(objects, { strokeDashoffset: 0, duration: 0.5, stagger: 0.03 }, 1.32)
        .to(counter, { value: 72, duration: 1.05, ease: 'power1.inOut', onUpdate: tick }, 1.32)
        .to('.intro__objects', { opacity: 0, scale: 0.94, y: 12, duration: 0.5, ease: 'power2.in' }, 2.55)
        .call(() => say('Back to sheet'), [], 2.7)
        .to('.intro__plan--return', { opacity: 1, scale: 1, y: 0, duration: 0.35 }, 2.6)
        .to(planB, { strokeDashoffset: 0, duration: 0.5, stagger: 0.03 }, 2.65)
        .to(counter, { value: 100, duration: 0.95, ease: 'power1.inOut', onUpdate: tick }, 2.65)
        .to('.intro__meta--top, .intro__foot', { opacity: 0, duration: 0.3 }, 3.55)
        .to(root, { yPercent: -100, duration: 0.95, ease: 'power4.inOut' }, 3.7)
        .call(begin, [], 3.7);

      if (compact) timeline.timeScale(2.3);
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
          fontTimer = window.setTimeout(resolve, 500);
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
      timelineRef.current = null;
      if (!finished) unlock();
    };
  }, [playable, compact]);

  if (!playable) return null;

  return (
    <div className="intro" ref={rootRef}>
      <div className="intro__grid" aria-hidden="true" />
      <div className="intro__frame" aria-hidden="true" />
      <span className="intro__crop intro__crop--tl" aria-hidden="true" />
      <span className="intro__crop intro__crop--tr" aria-hidden="true" />
      <span className="intro__crop intro__crop--bl" aria-hidden="true" />
      <span className="intro__crop intro__crop--br" aria-hidden="true" />

      <div className="intro__meta intro__meta--top">
        <span className="mono">Blueprint · 1:100</span>
        <span className="mono">Sheet A-00</span>
      </div>

      <svg
        className="intro__stage"
        viewBox="0 0 1200 800"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        <g className="intro__plan">
          <PlanArt />
        </g>
        <g className="intro__objects">
          <ObjectArt />
        </g>
        <g className="intro__plan intro__plan--return">
          <PlanArt />
        </g>
      </svg>

      <div className="intro__foot">
        <span className="intro__status mono" ref={statusRef}>
          Drawing plan
        </span>
        <div className="intro__foot-right">
          <span className="intro__count mono" ref={countRef}>
            00
          </span>
        </div>
      </div>
    </div>
  );
}
