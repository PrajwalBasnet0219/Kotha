import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth, roleHome } from '../auth/AuthProvider';
import { AccessShell } from '../components/auth/AccessShell';
import { CodeInput } from '../components/auth/CodeInput';
import { requestResetCode, verifyResetCode } from '../lib/otp';
import { passwordIssue } from '../lib/store';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type ResetStage = 'idle' | 'email' | 'code' | 'done';

export function SignIn() {
  const navigate = useNavigate();
  const location = useLocation();
  const { signIn, resetPassword } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [resetStage, setResetStage] = useState<ResetStage>('idle');
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [resetShow, setResetShow] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetNotice, setResetNotice] = useState('');
  const [resetCooldown, setResetCooldown] = useState(0);

  const from = (location.state as { from?: string } | null)?.from;

  useEffect(() => {
    if (resetCooldown <= 0) return;
    const timer = window.setInterval(() => setResetCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [resetCooldown]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    const result = await signIn(email, password, remember);
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    navigate(from && from !== '/signin' ? from : roleHome(result.user.role), { replace: true });
  };

  const openReset = () => {
    setResetEmail(email.trim().toLowerCase());
    setResetStage('email');
    setResetCode('');
    setResetPasswordValue('');
    setResetConfirm('');
    setResetError('');
    setResetNotice('');
    setResetCooldown(0);
  };

  const closeReset = () => {
    setResetStage('idle');
    setResetError('');
    setResetNotice('');
    setResetCode('');
    setResetPasswordValue('');
    setResetConfirm('');
  };

  const sendReset = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setResetError('');
    setResetNotice('');
    const address = resetEmail.trim().toLowerCase();
    if (!EMAIL.test(address)) {
      setResetError('Enter the email address on your account.');
      return;
    }
    setResetBusy(true);
    const result = await requestResetCode(address);
    setResetBusy(false);
    if (!result.ok) {
      setResetError(result.error);
      return;
    }
    setResetEmail(address);
    setResetStage('code');
    setResetCooldown(45);
    setResetCode('');
    setResetNotice(`If ${address} is on file, a 4-digit code is on its way.`);
  };

  const submitReset = async (event: React.FormEvent) => {
    event.preventDefault();
    setResetError('');
    if (resetCode.length !== 4) {
      setResetError('Enter the 4-digit code from the email.');
      return;
    }
    const issue = passwordIssue(resetPasswordValue);
    if (issue) {
      setResetError(`Password: ${issue}`);
      return;
    }
    if (resetPasswordValue !== resetConfirm) {
      setResetError('The two passwords do not match.');
      return;
    }

    setResetBusy(true);
    const verified = await verifyResetCode(resetEmail, resetCode, resetPasswordValue);
    if (!verified.ok) {
      setResetBusy(false);
      setResetError(verified.error);
      setResetCode('');
      return;
    }
    const local = await resetPassword(resetEmail, resetPasswordValue);
    setResetBusy(false);
    if (!local.ok) {
      setResetError(local.error);
      return;
    }
    setResetStage('done');
    setResetNotice('Password updated. Sign in with the new password.');
    setEmail(resetEmail);
  };

  const idle = resetStage === 'idle';

  return (
    <AccessShell
      kind="signin"
      eyebrow={idle ? 'Member sign in' : 'Password reset'}
      title={idle ? 'Sign in' : 'Reset your password'}
      lede={
        idle
          ? 'Clients and designers sign in here.'
          : 'We will email a 4-digit code, then you can choose a new password.'
      }
      foot={
        idle ? (
          <>
            <p>
              New to Kotha Studio? <Link to="/signup">Create an account</Link>
            </p>
            <span className="ax-foot__alt mono">
              <Link to="/admin/login">Admin sign in →</Link>
            </span>
          </>
        ) : (
          <p>
            <button type="button" className="ax-link" onClick={closeReset}>
              ← Back to sign in
            </button>
          </p>
        )
      }
    >
      {idle ? (
        <form className="ax-form" onSubmit={submit} noValidate>
          <label className="ax-field">
            <span className="mono">Email</span>
            <input
              type="email"
              value={email}
              autoComplete="email"
              placeholder="you@gmail.com"
              onChange={(event) => {
                setEmail(event.target.value);
                setError('');
              }}
            />
          </label>

          <label className="ax-field">
            <span className="mono">Password</span>
            <div className="ax-field__row">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                autoComplete="current-password"
                placeholder="Your password"
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError('');
                }}
              />
              <button type="button" className="ax-field__peek mono" onClick={() => setShowPassword((value) => !value)}>
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </label>

          <div className="ax-row">
            <label className="ax-check">
              <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
              <span>Keep me signed in</span>
            </label>
            <button type="button" className="ax-link" onClick={openReset}>
              Forgot password?
            </button>
          </div>

          {error ? <p className="ax-error" role="alert">{error}</p> : null}

          <button type="submit" className="ax-btn" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      ) : resetStage === 'done' ? (
        <div className="ax-form">
          <p className="ax-note" aria-live="polite">{resetNotice}</p>
          <button type="button" className="ax-btn" onClick={closeReset}>
            Back to sign in
          </button>
        </div>
      ) : (
        <form className="ax-form" onSubmit={resetStage === 'email' ? sendReset : submitReset} noValidate>
          {resetStage === 'email' ? (
            <>
              <label className="ax-field">
                <span className="mono">Account email</span>
                <input
                  type="email"
                  value={resetEmail}
                  autoComplete="email"
                  placeholder="you@gmail.com"
                  onChange={(event) => {
                    setResetEmail(event.target.value);
                    setResetError('');
                  }}
                />
              </label>

              {resetError ? <p className="ax-error" role="alert">{resetError}</p> : null}

              <button type="submit" className="ax-btn" disabled={resetBusy}>
                {resetBusy ? 'Sending the code…' : 'Send reset code'}
              </button>
            </>
          ) : (
            <>
              <div className="signup-review">
                <div>
                  <p className="mono signup-review__label">Resetting password for</p>
                  <p className="mono signup-review__mail">{resetEmail}</p>
                </div>
                <button type="button" className="btn btn--sm" onClick={() => setResetStage('email')} disabled={resetBusy}>
                  Change
                </button>
              </div>

              {resetNotice ? <p className="ax-note" aria-live="polite">{resetNotice}</p> : null}

              <CodeInput
                value={resetCode}
                onChange={(next) => {
                  setResetCode(next);
                  setResetError('');
                }}
                disabled={resetBusy}
                error={resetError.includes('code') || resetError.includes('match') ? resetError : undefined}
                label="Reset code"
              />

              <label className="ax-field">
                <span className="mono">New password</span>
                <div className="ax-field__row">
                  <input
                    type={resetShow ? 'text' : 'password'}
                    value={resetPasswordValue}
                    autoComplete="new-password"
                    placeholder="12+ characters, a number and a symbol"
                    onChange={(event) => {
                      setResetPasswordValue(event.target.value);
                      setResetError('');
                    }}
                  />
                  <button type="button" className="ax-field__peek mono" onClick={() => setResetShow((value) => !value)}>
                    {resetShow ? 'Hide' : 'Show'}
                  </button>
                </div>
              </label>

              <label className="ax-field">
                <span className="mono">Confirm new password</span>
                <input
                  type={resetShow ? 'text' : 'password'}
                  value={resetConfirm}
                  autoComplete="new-password"
                  placeholder="Repeat the new password"
                  onChange={(event) => {
                    setResetConfirm(event.target.value);
                    setResetError('');
                  }}
                />
              </label>

              {resetError ? <p className="ax-error" role="alert">{resetError}</p> : null}

              <button type="submit" className="ax-btn" disabled={resetBusy || resetCode.length !== 4}>
                {resetBusy ? 'Checking the code…' : 'Reset password'}
              </button>

              <div className="ax-row">
                <button type="button" className="ax-link" onClick={sendReset} disabled={resetBusy || resetCooldown > 0}>
                  {resetCooldown > 0 ? `Send another code in ${resetCooldown}s` : 'Send another code'}
                </button>
                <span className="mono ax-field__hint">Code expires after 5 minutes.</span>
              </div>
            </>
          )}
        </form>
      )}
    </AccessShell>
  );
}
