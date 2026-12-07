import { useCallback, useEffect, useRef, useState } from 'react';
import { startScroll, stopScroll } from '../../lib/smooth';
import type { FlexCarouselItem } from '../reactbits/FlexCarousel';

type Phase = 'opening' | 'open' | 'closing';

/**
 * A plan leaves the carousel and settles in as a single sheet: a short eased
 * fade/scale in and out. The old two-halves fold was decorative noise that
 * competed with the drawing; keep the motion functional and brief so it
 * respects `prefers-reduced-motion` via the shared CSS.
 */
export function PlanViewer({ item, onClose }: { item: FlexCarouselItem; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>('opening');
  const closeRef = useRef<HTMLButtonElement>(null);
  const timer = useRef(0);

  const close = useCallback(() => {
    setPhase((current) => (current === 'closing' ? current : 'closing'));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(onClose, 220);
  }, [onClose]);

  useEffect(() => {
    stopScroll();
    document.documentElement.classList.add('plan-open');
    let raf2 = 0;
    const raf = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setPhase('open'));
    });
    closeRef.current?.focus({ preventScroll: true });

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(raf2);
      window.clearTimeout(timer.current);
      window.removeEventListener('keydown', onKey);
      document.documentElement.classList.remove('plan-open');
      startScroll();
    };
  }, [close]);

  const src = `url("${item.src}")`;
  const title = item.title || item.alt || 'Plan sheet';
  const subtitle = item.subtitle || '';

  return (
    <div
      className={`plan-viewer is-${phase}`}
      role="dialog"
      aria-modal="true"
      aria-label={`${title} plan sheet`}
    >
      <button type="button" className="plan-viewer__scrim" onClick={close} aria-label="Close plan" />

      <div className="plan-viewer__stage">
        <div className="plan-viewer__paper" style={{ backgroundImage: src }} aria-hidden="true" />

        <div className="plan-viewer__bar">
          <div className="plan-viewer__copy">
            <p className="plan-viewer__title">{title}</p>
            {subtitle && <p className="mono plan-viewer__sub">{subtitle}</p>}
          </div>
          <button ref={closeRef} type="button" className="btn btn--sm" onClick={close}>
            Fold away
          </button>
        </div>
      </div>
    </div>
  );
}
