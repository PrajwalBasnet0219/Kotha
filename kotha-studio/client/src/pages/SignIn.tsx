import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth, roleHome } from '../auth/AuthProvider';
import { AuthShell } from '../components/auth/AuthShell';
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

  return (
    <AuthShell
      eyebrow={resetStage === 'idle' ? 'Member access' : 'Account recovery'}
      title={resetStage === 'idle' ? 'Sign in to the drawing board.' : 'Reset the key.'}
      lede={
        resetStage === 'idle'
          ? 'Your plans, floors and rooms are saved to your account. New here? Create an account in under a minute.'
          : 'We send a 4-digit code to the email on your account. Enter it with a new password.'
      }
      foot={
        <p className="auth__switch">
          {resetStage === 'idle' ? (
            <>
              New here? <Link to="/signup">Create an account</Link>
            </>
          ) : (
            <button type="button" className="link-btn" onClick={closeReset}>
              Back to sign in
            </button>
          )}
        </p>
      }
    >
      {resetStage === 'idle' ? (
        <form className="form" onSubmit={submit}>
          <label className="field">
            <span className="mono">Email</span>
            <input
              type="email"
              value={email}
              autoComplete="email"
              placeholder="you@studio.np"
              onChange={(event) => {
                setEmail(event.target.value);
                setError('');
              }}
            />
          </label>

          <label className="field">
            <span className="mono">Password</span>
            <div className="field__row">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                autoComplete="current-password"
                placeholder="••••••••••"
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError('');
                }}
              />
              <button
                type="button"
                className="field__peek mono"
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </label>

          <div className="form__row">
            <label className="check">
              <input
                type="checkbox"
                checked={remember}
                onChange={(event) => setRemember(event.target.checked)}
              />
              <span>Keep me signed in</span>
            </label>
            <button type="button" className="link-btn" onClick={openReset}>
              Forgot password?
            </button>
          </div>

          {error ? <p className="form__error" role="alert">{error}</p> : null}

          <button type="submit" className="btn btn--solid form__submit" disabled={submitting}>
            {submitting ? 'Checking…' : 'Sign in'}
          </button>

          <p className="auth__note mono">Accounts are stored on this device.</p>
        </form>
      ) : resetStage === 'done' ? (
        <div className="form">
          <p className="mono signup-review__note" aria-live="polite">{resetNotice}</p>
          <button type="button" className="btn btn--solid form__submit" onClick={closeReset}>
            Back to sign in
          </button>
        </div>
      ) : (
        <form className="form" onSubmit={resetStage === 'email' ? sendReset : submitReset}>
          {resetStage === 'email' ? (
            <>
              <label className="field">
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
                <span className="field__hint mono">
                  We send a 4-digit code before any password is changed.
                </span>
              </label>

              {resetError ? <p className="form__error" role="alert">{resetError}</p> : null}

              <button type="submit" className="btn btn--solid form__submit" disabled={resetBusy}>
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

              {resetNotice ? <p className="mono signup-review__note" aria-live="polite">{resetNotice}</p> : null}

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

              <label className="field">
                <span className="mono">New password</span>
                <div className="field__row">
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
                  <button
                    type="button"
                    className="field__peek mono"
                    onClick={() => setResetShow((value) => !value)}
                  >
                    {resetShow ? 'Hide' : 'Show'}
                  </button>
                </div>
              </label>

              <label className="field">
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

              {resetError ? <p className="form__error" role="alert">{resetError}</p> : null}

              <button
                type="submit"
                className="btn btn--solid form__submit"
                disabled={resetBusy || resetCode.length !== 4}
              >
                {resetBusy ? 'Checking the code…' : 'Reset password'}
              </button>

              <div className="signup-resend">
                <button
                  type="button"
                  className="link-btn mono"
                  onClick={sendReset}
                  disabled={resetBusy || resetCooldown > 0}
                >
                  {resetCooldown > 0 ? `Send another code in ${resetCooldown}s` : 'Send another code'}
                </button>
                <span className="mono signup-resend__note">The code expires after 5 minutes.</span>
              </div>
            </>
          )}
        </form>
      )}
    </AuthShell>
  );
}
