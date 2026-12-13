import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useDb } from '../lib/store';
import { verifyPlanPurchase } from '../lib/market';
import { pullStudioFromServer } from '../lib/studioSync';
import '../styles/profile.css';

type State =
  | { phase: 'checking' }
  | { phase: 'paid'; projectId: string; amountPaisa: number }
  | { phase: 'failed'; message: string };

/** Khalti redirects here with `pidx`; only the server can confirm the payment. */
export function PurchaseReturn() {
  const [params] = useSearchParams();
  const { user } = useAuth();
  const db = useDb();
  const [state, setState] = useState<State>({ phase: 'checking' });
  const pidx = params.get('pidx') ?? '';

  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // Confirming is safe to retry: the server verifies with Khalti and is
  // idempotent, so a network blip or a still-processing payment can simply
  // be checked again instead of stranding a paid purchase as "pending".
  const runVerify = useCallback(() => {
    if (!pidx) {
      setState({ phase: 'failed', message: 'The payment reference is missing.' });
      return;
    }
    if (!user) {
      setState({ phase: 'failed', message: 'Sign in to confirm this payment.' });
      return;
    }
    setState({ phase: 'checking' });
    void verifyPlanPurchase(pidx).then((result) => {
      if (!aliveRef.current) return;
      if (!result.ok) {
        setState({ phase: 'failed', message: result.error });
        return;
      }
      setState({
        phase: 'paid',
        projectId: result.data.projectId,
        amountPaisa: result.data.amountPaisa,
      });
      void pullStudioFromServer();
    });
  }, [pidx, user]);

  useEffect(() => {
    runVerify();
  }, [runVerify]);

  const plan = state.phase === 'paid' ? db.projects.find((entry) => entry.id === state.projectId) : null;

  return (
    <div className="directory">
      <main className="directory__main purchase-return">
        <p className="mono directory__kicker">Khalti checkout</p>
        {state.phase === 'checking' ? (
          <>
            <h1 className="directory__title">Confirming payment</h1>
            <p className="directory__lede">Asking Khalti to confirm the payment, then unlocking the sheet.</p>
            <p className="mono purchase-return__pulse">Verifying securely…</p>
          </>
        ) : null}

        {state.phase === 'paid' ? (
          <>
            <h1 className="directory__title">Payment complete</h1>
            <p className="directory__lede">
              NPR {(state.amountPaisa / 100).toLocaleString()} paid for{' '}
              <strong>{plan?.name ?? 'your plan'}</strong>. The full sheet is now unlocked in your studio.
            </p>
            <div className="purchase-return__actions">
              <Link className="btn btn--solid" to={`/plan/${state.projectId}`}>
                Open the sheet
              </Link>
              <Link className="btn" to="/market">
                Back to the market
              </Link>
              <Link className="btn" to="/studio">
                My studio
              </Link>
            </div>
          </>
        ) : null}

        {state.phase === 'failed' ? (
          <>
            <h1 className="directory__title">Payment not confirmed</h1>
            <p className="directory__lede" role="alert">
              {state.message}
            </p>
            <div className="purchase-return__actions">
              {!user ? (
                <Link className="btn btn--solid" to="/signin" state={{ from: '/market' }}>
                  Sign in
                </Link>
              ) : (
                <button type="button" className="btn btn--solid" onClick={runVerify}>
                  Try confirming again
                </button>
              )}
              <Link className="btn" to="/market">
                Back to the market
              </Link>
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
}
