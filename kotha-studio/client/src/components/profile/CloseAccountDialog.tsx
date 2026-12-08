import { useEffect, useRef, useState } from 'react';
import NeonGlyphs from '../reactbits/NeonGlyphs';

type Props = {
  open: boolean;
  email: string;
  busy?: boolean;
  onCancel: () => void;
  /** Called once the hold-to-confirm has completed. */
  onConfirm: () => void;
};

const HOLD_MS = 5000;

/** Close-account confirmation on the site sheet theme.
 *
 *  Click "Close account" → this popup. No `window.confirm`. "No" cancels.
 *  "Yes" is a **hold-for-5-seconds** control with a filling animation; only a
 *  full hold runs `onConfirm`. Releasing early cancels. Creative, on-theme,
 *  reduced-motion safe. */
export function CloseAccountDialog({ open, email, busy = false, onCancel, onConfirm }: Props) {
  const [hold, setHold] = useState(0); // 0..1
  const [shown, setShown] = useState(false);
  const raf = useRef(0);
  const start = useRef(0);

  useEffect(() => {
    if (open) {
      const t = window.setTimeout(() => setShown(true), 20);
      return () => window.clearTimeout(t);
    }
    setShown(false);
    setHold(0);
    cancelAnimationFrame(raf.current);
    return undefined;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  if (!open) return null;

  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const tick = () => {
    const p = Math.min(1, (performance.now() - start.current) / HOLD_MS);
    setHold(p);
    if (p >= 1) {
      cancelAnimationFrame(raf.current);
      setHold(1);
      onConfirm();
      return;
    }
    raf.current = requestAnimationFrame(tick);
  };

  const startHold = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (busy || hold >= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    cancelAnimationFrame(raf.current);
    start.current = performance.now();
    raf.current = requestAnimationFrame(tick);
  };

  const cancelHold = () => {
    cancelAnimationFrame(raf.current);
    if (hold < 1) setHold(0);
  };

  return (
    <div
      className={`dialog close-dialog ${shown ? 'is-open' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="close-account-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="dialog__scrim close-dialog__scrim" aria-hidden="true" />
      <div className="dialog__card close-dialog__card">
        <p className="mono close-dialog__kicker">Irreversible</p>
        <h2 className="dialog__title" id="close-account-title">Delete this account?</h2>
        <p className="dialog__lede">
          This <strong>permanently deletes</strong> <span className="mono">{email}</span>. Your profile, settings and
          studio access are removed. This cannot be undone.
        </p>

        <ul className="close-dialog__list">
          <li>Account and personal data are deleted.</li>
          <li>The email address is freed for re-use.</li>
          <li>You are signed out immediately.</li>
        </ul>

        <div className="close-dialog__actions">
          <button type="button" className="btn close-dialog__no" onClick={onCancel} disabled={busy}>
            No, keep account
          </button>

          <button
            type="button"
            className={`btn close-dialog__yes close-dialog__neon ${hold > 0 ? 'is-holding' : ''}`}
            style={{ ['--hold' as string]: String(hold) }}
            disabled={busy || hold >= 1}
            aria-label="Hold for five seconds to permanently delete"
            onPointerDown={startHold}
            onPointerUp={cancelHold}
            onPointerCancel={cancelHold}
            onPointerLeave={cancelHold}
          >
            <NeonGlyphs
              className="close-dialog__neon-glyphs"
              aria-hidden="true"
              cellSize={6}
              depth={4}
              tilt={20}
              perspective={45}
              sway={0.15}
              speed={0.18}
              density={0.12}
              trails={0.15}
              glow={0.45}
              flicker={0.15}
              scramble={0.3}
              brightness={0.75}
              fade={0.5}
              aberration={0.25}
              opacity={hold > 0 ? 1 : 0.45}
              intro={false}
              mouseInteraction={false}
              burstOnClick={false}
              paused={reduced}
            />
            <span className="close-dialog__yes-text">
              {hold >= 1 || busy ? 'Deleting…' : hold > 0 ? `Hold… ${Math.ceil((1 - hold) * 5)}s` : 'Yes — hold 5s to delete'}
            </span>
          </button>
        </div>

        <p className="mono close-dialog__hint">
          {reduced ? 'Reduced motion: press and hold for 5 seconds. Release to cancel.' : 'Press and hold “Yes” for 5 seconds. Release to cancel.'}
        </p>
      </div>
    </div>
  );
}
