import { useCallback, useEffect, useRef, useState } from 'react';
import { startScroll, stopScroll } from '../../lib/smooth';
import type { FlexCarouselItem } from '../reactbits/FlexCarousel';

type Phase = 'opening' | 'open' | 'closing';

/**
 * A plan leaves the carousel and unfolds like a sheet of paper: two halves
 * swing open from the centre crease, the sheet settles, and the same motion
 * folds it shut again. No layout thrash — only transforms and opacity.
 */
export function PlanViewer({ item, onClose }: { item: FlexCarouselItem; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>('opening');
  const closeRef = useRef<HTMLButtonElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const timer = useRef(0);

  const close = useCallback(() => {
    setPhase((current) => (current === 'closing' ? current : 'closing'));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(onClose, 660);
  }, [onClose]);

  useEffect(() => {
    stopScroll();
    document.documentElement.classList.add('plan-open');
    // Force the folded state to be painted before the sheet swings open, so
    // the transition always runs instead of collapsing into one frame.
    void paperRef.current?.offsetWidth;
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
        <div ref={paperRef} className="plan-viewer__paper" aria-hidden="true">
          <span className="plan-viewer__half plan-viewer__half--l" style={{ backgroundImage: src }} />
          <span className="plan-viewer__half plan-viewer__half--r" style={{ backgroundImage: src }} />
          <span className="plan-viewer__crease" />
        </div>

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
