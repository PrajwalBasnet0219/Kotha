import { useEffect, useRef } from 'react';
import { gsap } from '../../lib/motion';

type Props = {
  /** Shown under the rail. */
  label?: string;
  /** Small line in the title block. */
  detail?: string;
  /** `panel` fills its parent (used as a Suspense fallback). */
  variant?: 'full' | 'panel';
  /** Seconds the pen takes to cross the sheet. */
  duration?: number;
  /** `loop` keeps sweeping until the caller unmounts the screen. */
  mode?: 'once' | 'loop';
  onDone?: () => void;
};

const STATUS = ['Setting registration', 'Plotting the sheet', 'Inking the hatch', 'Checking the line'];

/**
 * The plotter: a sheet is fed in, a pen crosses it and draws the progress rule,
 * the hatch floods in behind the pen, and the finished sheet lifts away. It is
 * used as the route transition and as the loading state for the 3D room.
 */
export function LoadingScreen({
  label = 'Plotting the next sheet',
  detail = 'ink on paper · 1:50 · sheet A-00',
  variant = 'full',
  duration = 0.85,
  mode = 'once',
  onDone,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const carriageRef = useRef<HTMLSpanElement>(null);
  const traceRef = useRef<HTMLSpanElement>(null);
  const pctRef = useRef<HTMLSpanElement>(null);
  const statusRef = useRef<HTMLSpanElement>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const root = rootRef.current;
    const rail = railRef.current;
    const carriage = carriageRef.current;
    const trace = traceRef.current;
    if (!root || !rail || !carriage || !trace) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lock = variant === 'full';
    if (lock) document.documentElement.classList.add('plotter-lock');
    const counter = { value: 0 };
    const write = () => {
      if (pctRef.current) pctRef.current.textContent = String(Math.round(counter.value)).padStart(2, '0');
    };
    if (statusRef.current) statusRef.current.textContent = STATUS[0];

    if (reduced) {
      if (pctRef.current) pctRef.current.textContent = '100';
      if (traceRef.current) traceRef.current.style.transform = 'scaleX(1)';
      if (carriageRef.current) carriageRef.current.style.opacity = '0';
      if (statusRef.current) statusRef.current.textContent = 'Ready';
      const t = window.setTimeout(() => doneRef.current?.(), mode === 'loop' ? 800 : 380);
      return () => {
        window.clearTimeout(t);
        if (lock) document.documentElement.classList.remove('plotter-lock');
      };
    }

    const width = rail.clientWidth - carriage.offsetWidth;
    const timeline = gsap.timeline({
      defaults: { ease: 'power1.inOut' },
      repeat: mode === 'loop' ? -1 : 0,
      repeatDelay: 0.25,
      onRepeat: () => {
        counter.value = 0;
        write();
        if (statusRef.current) statusRef.current.textContent = STATUS[0];
      },
      onComplete: () => {
        if (mode === 'once') doneRef.current?.();
      },
    });

    gsap.set(carriage, { x: 0 });
    gsap.set(trace, { scaleX: 0, transformOrigin: '0% 50%' });

    timeline
      .to(carriage, { x: width, duration, ease: 'none' }, 0)
      .to(trace, { scaleX: 1, duration, ease: 'none' }, 0)
      .to(counter, { value: 100, duration, ease: 'none', onUpdate: write }, 0)
      .call(() => {
        if (statusRef.current) statusRef.current.textContent = STATUS[1];
      }, [], duration * 0.18)
      .call(() => {
        if (statusRef.current) statusRef.current.textContent = STATUS[2];
      }, [], duration * 0.55)
      .call(() => {
        if (statusRef.current) statusRef.current.textContent = STATUS[3];
      }, [], duration * 0.86);

    if (mode === 'once') {
      timeline.to(root, { yPercent: -100, duration: 0.42, ease: 'power4.inOut' }, duration + 0.1);
    }

    return () => {
      timeline.kill();
      if (lock) document.documentElement.classList.remove('plotter-lock');
    };
  }, [duration, mode, variant]);

  return (
    <div className={`plotter plotter--${variant}`} ref={rootRef} role="status" aria-live="polite">
      <div className="plotter__grid" aria-hidden="true" />
      <div className="plotter__frame" aria-hidden="true" />
      <span className="plotter__crop plotter__crop--tl" aria-hidden="true" />
      <span className="plotter__crop plotter__crop--tr" aria-hidden="true" />
      <span className="plotter__crop plotter__crop--bl" aria-hidden="true" />
      <span className="plotter__crop plotter__crop--br" aria-hidden="true" />

      <div className="plotter__meta mono">
        <span>Kotha Studio</span>
        <span>Plotter · A3</span>
      </div>

      <div className="plotter__body">
        <div className="plotter__machine">
          <div className="plotter__rail" ref={railRef}>
            <span className="plotter__track" />
            <span className="plotter__trace" ref={traceRef} />
            <span className="plotter__carriage" ref={carriageRef}>
              <i className="plotter__pen" />
            </span>
            <span className="plotter__ticks" aria-hidden="true">
              {Array.from({ length: 11 }, (_, index) => (
                <i key={index} style={{ left: `${index * 10}%` }} />
              ))}
            </span>
          </div>

          <div className="plotter__read">
            <span className="plotter__status mono" ref={statusRef}>
              {STATUS[0]}
            </span>
            <span className="plotter__sheet mono">Sheet A-00</span>
          </div>
        </div>

        <div className="plotter__count" aria-hidden="true">
          <span ref={pctRef}>00</span>
          <i>%</i>
        </div>
      </div>

      <div className="plotter__block">
        <p className="plotter__title">{label}</p>
        <p className="plotter__sub mono">{detail}</p>
      </div>
    </div>
  );
}
