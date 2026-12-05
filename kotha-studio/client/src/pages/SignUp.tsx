import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth, roleHome } from '../auth/AuthProvider';
import { AuthShell } from '../components/auth/AuthShell';
import { CodeInput } from '../components/auth/CodeInput';
import { requestSignupCode, verifySignupCode } from '../lib/otp';
import type { Role } from '../lib/store';
import { passwordIssue } from '../lib/store';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_SECONDS = 45;

export function SignUp() {
  const navigate = useNavigate();
  const { completeSignup } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [role, setRole] = useState<Role>('client');
  const [terms, setTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');

  const [step, setStep] = useState<'details' | 'code'>('details');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [sentTo, setSentTo] = useState('');

  const passwordMessage = passwordIssue(password);
  const validPassword = passwordMessage === null;

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  // Escape closes the code sheet without losing the details already typed.
  useEffect(() => {
    if (step !== 'code') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || verifying) return;
      setStep('details');
      setCode('');
      setCodeError('');
      setNotice('');
      setError('');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, verifying]);

  const validateDetails = (): string | null => {
    if (!name.trim()) return 'Please add your name so the studio knows who is drawing.';
    if (!EMAIL.test(email.trim())) return 'Add a valid email address so we can send the code.';
    if (!validPassword) return `Password: ${passwordMessage}`;
    if (password !== confirm) return 'The two passwords do not match.';
    if (!terms) return 'Please agree to the studio terms before creating the account.';
    return null;
  };

  const sendCode = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setError('');
    setCodeError('');
    const problem = validateDetails();
    if (problem) {
      setError(problem);
      return;
    }

    const address = email.trim().toLowerCase();
    // Show the four code boxes straight away. If delivery fails, the reason is
    // shown inside the same sheet instead of leaving the visitor on a form
    // that looks like nothing happened.
    setSentTo(address);
    setCode('');
    setStep('code');
    setNotice('Sending the code…');
    setSending(true);

    const result = await requestSignupCode({
      name: name.trim(),
      email: address,
      password,
      role,
    });
    setSending(false);

    if (!result.ok) {
      setNotice('');
      setError(result.error);
      // Keep the code sheet open for delivery/rate problems so the boxes are
      // visible and the visitor can retry; return to the form for a bad email.
      if (result.code && result.code !== 'SERVICE_UNAVAILABLE' && result.code !== 'RATE_LIMITED') {
        setStep('details');
      }
      return;
    }

    // Email verification disabled server-side: account is created, no 4-digit code.
    if (result.verificationRequired === false && result.user) {
      const local = await completeSignup(result.user, password);
      if (!local.ok) { setError(local.error); setStep('details'); return; }
      navigate(roleHome(local.user.role), { replace: true });
      return;
    }

    setCooldown(RESEND_SECONDS);
    setNotice(`A 4-digit code is on its way to ${address}.`);
  };

  const verifyAndCreate = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (code.length !== 4 || verifying) return;
    setCodeError('');
    setVerifying(true);
    const result = await verifySignupCode(sentTo, code);
    if (!result.ok) {
      setVerifying(false);
      setCodeError(result.error);
      setCode('');
      return;
    }
    const local = await completeSignup(result.user, password);
    setVerifying(false);
    if (!local.ok) {
      setCodeError(local.error);
      return;
    }
    navigate(roleHome(local.user.role), { replace: true });
  };

  const backToDetails = () => {
    setStep('details');
    setCode('');
    setCodeError('');
    setNotice('');
    setError('');
  };

  return (
    <AuthShell
      eyebrow="New account"
      title="Open a plan."
      foot={
        <p className="auth__switch">
          Already have a key? <Link to="/signin">Sign in</Link>
        </p>
      }
    >
      {step === 'details' ? (
        <form className="form" onSubmit={sendCode}>
          <label className="field">
            <span className="mono">Name</span>
            <input
              type="text"
              value={name}
              autoComplete="name"
              placeholder="Your name"
              onChange={(event) => {
                setName(event.target.value);
                setError('');
              }}
            />
          </label>

          <label className="field">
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

          <fieldset className="role-choice" aria-label="Role">
            <legend className="mono">Role</legend>
            {(['client', 'designer'] as Role[]).map((choice) => (
              <label
                key={choice}
                className={`role-choice__option ${role === choice ? 'is-active' : ''}`}
              >
                <input
                  type="radio"
                  name="role"
                  value={choice}
                  checked={role === choice}
                  onChange={() => setRole(choice)}
                />
                <span className="role-choice__name">{choice === 'client' ? 'Client' : 'Designer'}</span>
                <span className="role-choice__desc">
                  {choice === 'client'
                    ? 'Draw a plan, preview it in 3D, and share it with a designer.'
                    : 'Review layouts, pin comments, and approve a blueprint.'}
                </span>
              </label>
            ))}
          </fieldset>

          <label className="field">
            <span className="mono">Password</span>
            <div className="field__row">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                autoComplete="new-password"
                placeholder="12+ characters, a number and a symbol"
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
            <span className="field__hint mono">
              {validPassword ? 'Strong enough.' : passwordMessage}
            </span>
          </label>

          <label className="field">
            <span className="mono">Confirm password</span>
            <input
              type={showPassword ? 'text' : 'password'}
              value={confirm}
              autoComplete="new-password"
              placeholder="Repeat the password"
              onChange={(event) => {
                setConfirm(event.target.value);
                setError('');
              }}
            />
          </label>

          <label className="check">
            <input
              type="checkbox"
              checked={terms}
              onChange={(event) => setTerms(event.target.checked)}
            />
            <span>
              I agree to the studio terms: plans and estimates are a design reference.
            </span>
          </label>

          {error ? <p className="form__error" role="alert">{error}</p> : null}

          <button type="submit" className="btn btn--solid form__submit" disabled={sending}>
            {sending ? 'Sending the code…' : 'Send verification code'}
          </button>
        </form>
      ) : null}
      {step === 'code' ? (
        <div
          className="code-sheet-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !verifying) backToDetails();
          }}
        >
        <form className="form code-sheet" role="dialog" aria-modal="true" aria-label="Email verification code" onSubmit={verifyAndCreate}>
          <div className="signup-review">
            <div>
              <p className="mono signup-review__label">Creating account for</p>
              <p className="signup-review__name">{name.trim()}</p>
              <p className="mono signup-review__mail">{sentTo}</p>
            </div>
            <button type="button" className="btn btn--sm" onClick={backToDetails} disabled={verifying}>
              Change
            </button>
          </div>

          {notice ? <p className="mono signup-review__note" aria-live="polite">{notice}</p> : null}

          <CodeInput
            value={code}
            onChange={(next) => {
              setCode(next);
              setCodeError('');
            }}
            disabled={verifying}
            error={codeError}
            label="Email verification code"
          />

          {error ? <p className="form__error" role="alert">{error}</p> : null}

          <button
            type="submit"
            className="btn btn--solid form__submit"
            disabled={verifying || code.length !== 4}
          >
            {verifying ? 'Verifying the code…' : 'Verify & create account'}
          </button>

          <div className="signup-resend">
            <button
              type="button"
              className="link-btn mono"
              onClick={sendCode}
              disabled={sending || cooldown > 0 || verifying}
            >
              {sending ? 'Sending…' : cooldown > 0 ? `Send another code in ${cooldown}s` : 'Send another code'}
            </button>
            <span className="mono signup-resend__note">The code expires after 5 minutes.</span>
          </div>

          <p className="auth__note mono">
            Not the right address? <button type="button" className="link-btn" onClick={backToDetails}>Use different details</button>
          </p>
        </form>
        </div>
      ) : null}
    </AuthShell>
  );
}
