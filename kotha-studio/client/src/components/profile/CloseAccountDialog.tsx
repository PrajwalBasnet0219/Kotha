import { useEffect, useRef, useState } from 'react';

type Props = {
  open: boolean;
  email: string;
  busy?: boolean;
  onCancel: () => void;
  /** Called once the hold-to-confirm has completed. */
  onConfirm: () => void;
};

const HOLD_MS = 5000;

/** Close-account confirmation, remade to match the site sheet theme.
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
    if (reduced) {
      // reduced-motion: a single click still requires a short deliberate hold
      start.current = performance.now() - (HOLD_MS - 600);
    } else {
      start.current = performance.now();
    }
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
            className={`btn btn--danger close-dialog__yes ${hold > 0 ? 'is-holding' : ''}`}
            style={{ ['--hold' as string]: String(hold) }}
            disabled={busy || hold >= 1}
            aria-label="Hold for five seconds to permanently delete"
            onPointerDown={startHold}
            onPointerUp={cancelHold}
            onPointerCancel={cancelHold}
            onPointerLeave={cancelHold}
          >
            <span className="close-dialog__fill" aria-hidden="true" style={{ transform: `scaleX(${hold})` }} />
            <span className="close-dialog__yes-text">
              {hold >= 1 || busy ? 'Deleting…' : hold > 0 ? `Hold… ${Math.ceil((1 - hold) * 5)}s` : 'Yes — hold 5s to delete'}
            </span>
          </button>
        </div>

        <p className="mono close-dialog__hint">
          {reduced ? 'Reduced motion: a short hold is enough.' : 'Press and hold “Yes” for 5 seconds. Release to cancel.'}
        </p>
      </div>
    </div>
  );
}
