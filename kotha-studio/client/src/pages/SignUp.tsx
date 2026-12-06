import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth, roleHome } from '../auth/AuthProvider';
import { AccessShell } from '../components/auth/AccessShell';
import { CodeInput } from '../components/auth/CodeInput';
import { requestSignupCode, verifySignupCode } from '../lib/otp';
import type { Role } from '../lib/store';
import { passwordIssue } from '../lib/store';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_SECONDS = 45;

export function SignUp() {
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const { completeSignup } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [role, setRole] = useState<Role>('client');
  const [terms, setTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');

  const [step, setStep] = useState<'role' | 'details' | 'code'>('role');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [sentTo, setSentTo] = useState('');

  const strength = [password.length >= 12, /\d/.test(password), /[^A-Za-z0-9]/.test(password)].filter(Boolean).length;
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
    setSentTo(address);
    setCode('');
    setNotice('Creating your account…');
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
      return;
    }

    // Email verification disabled server-side: account is created, no 4-digit code.
    if (result.verificationRequired === false && result.user) {
      const local = await completeSignup(result.user, password);
      if (!local.ok) { setError(local.error); return; }
      navigate(from && from !== '/signup' ? from : roleHome(local.user.role), { replace: true });
      return;
    }

    // Verification on: only NOW reveal the four code boxes + send-code actions.
    setStep('code');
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
    navigate(from && from !== '/signup' ? from : roleHome(local.user.role), { replace: true });
  };

  const backToDetails = () => {
    setStep('details');
    setCode('');
    setCodeError('');
    setNotice('');
    setError('');
  };

  const stepNumber = step === 'role' ? 1 : step === 'details' ? 2 : 3;

  return (
    <AccessShell
      kind="signup"
      role={role === 'designer' ? 'designer' : 'client'}
      step={stepNumber}
      eyebrow={step === 'role' ? 'Step 1 of 3' : step === 'details' ? 'Step 2 of 3' : 'Step 3 of 3'}
      title={step === 'role' ? 'How will you use it?' : step === 'details' ? 'Your details' : 'Check your email'}
      lede={
        step === 'role'
          ? 'Pick the role that fits. It decides what your workspace shows first.'
          : step === 'details'
            ? `Creating a ${role} account.`
            : 'Enter the 4-digit code we sent you.'
      }
      foot={
        <>
          <p>
            Already have an account? <Link to="/signin">Sign in</Link>
          </p>
        </>
      }
    >
      {step === 'role' ? (
        <div className="ax-form">
          <fieldset className="ax-roles" aria-label="Role">
            {(['client', 'designer'] as Role[]).map((choice) => (
              <label key={choice} className={`ax-role ${role === choice ? 'is-active' : ''}`}>
                <input type="radio" name="role" value={choice} checked={role === choice} onChange={() => setRole(choice)} />
                <span className="ax-role__tag mono">{choice === 'client' ? 'For homeowners, renters, offices' : 'For interior designers and studios'}</span>
                <span className="ax-role__name">{choice === 'client' ? 'Client' : 'Designer'}</span>
                <span className="ax-role__desc">
                  {choice === 'client'
                    ? 'Draw your own plan, preview it in 3D and share it with a designer.'
                    : 'Review the plans clients share, pin comments and approve a layout.'}
                </span>
              </label>
            ))}
          </fieldset>
          <button type="button" className="ax-btn" onClick={() => setStep('details')}>
            Continue as {role}
          </button>
        </div>
      ) : null}

      {step === 'details' ? (
        <form className="ax-form" onSubmit={sendCode} noValidate>
          <div className="ax-grid2">
            <label className="ax-field">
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
          </div>

          <label className="ax-field">
            <span className="mono">Password</span>
            <div className="ax-field__row">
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
              <button type="button" className="ax-field__peek mono" onClick={() => setShowPassword((value) => !value)}>
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            <span className="ax-meter" aria-hidden="true">
              {[0, 1, 2].map((index) => (
                <span key={index} className={index < strength ? 'is-on' : ''} />
              ))}
            </span>
            <span className={`ax-field__hint ${validPassword ? 'is-ok' : ''}`}>
              {validPassword ? 'Strong enough.' : passwordMessage}
            </span>
          </label>

          <label className="ax-field">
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

          <label className="ax-check">
            <input type="checkbox" checked={terms} onChange={(event) => setTerms(event.target.checked)} />
            <span>I understand that plans and estimates are a design reference, and I agree to the studio terms.</span>
          </label>

          {error ? <p className="ax-error" role="alert">{error}</p> : null}

          <div className="ax-btns">
            <button type="button" className="ax-btn ax-btn--ghost" onClick={() => setStep('role')} disabled={sending}>
              Back
            </button>
            <button type="submit" className="ax-btn" disabled={sending}>
              {sending ? 'Sending code…' : 'Send verification code'}
            </button>
          </div>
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

          {error ? <p className="ax-error" role="alert">{error}</p> : null}

          <button
            type="submit"
            className="ax-btn"
            disabled={verifying || code.length !== 4}
          >
            {verifying ? 'Verifying the code…' : 'Verify & create account'}
          </button>

          <div className="ax-row">
            <button
              type="button"
              className="ax-link"
              onClick={sendCode}
              disabled={sending || cooldown > 0 || verifying}
            >
              {sending ? 'Sending…' : cooldown > 0 ? `Send another code in ${cooldown}s` : 'Send another code'}
            </button>
            <span className="mono ax-field__hint">The code expires after 5 minutes.</span>
          </div>

          <p className="ax-field__hint mono">
            Not the right address? <button type="button" className="ax-link" onClick={backToDetails}>Use different details</button>
          </p>
        </form>
        </div>
      ) : null}
    </AccessShell>
  );
}
