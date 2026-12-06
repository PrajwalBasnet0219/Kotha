import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { AccessShell } from '../components/auth/AccessShell';

/** Admin sign in. Email and password only: admin accounts are provisioned by
 *  the studio, never self-registered, and a member account is turned away
 *  here even when its password is right. */
export function AdminLogin() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, signIn, signOut } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrongRole, setWrongRole] = useState(false);

  const from = (location.state as { from?: string } | null)?.from;

  useEffect(() => {
    document.title = 'Admin sign in · Kotha Studio';
  }, []);

  if (user?.role === 'admin' && !wrongRole) {
    return <Navigate to={from && from.startsWith('/admin') ? from : '/admin'} replace />;
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setWrongRole(false);
    setBusy(true);
    const result = await signIn(email, password, false);
    // Explicit server session for the admin-only account directory.
    const { serverSignIn } = await import('../lib/otp');
    await serverSignIn(email.trim().toLowerCase(), password);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.user.role !== 'admin') {
      signOut();
      setWrongRole(true);
      setPassword('');
      setError('That account is not an administrator. Members sign in on the regular page.');
      return;
    }
    navigate(from && from.startsWith('/admin') ? from : '/admin', { replace: true });
  };

  return (
    <AccessShell
      kind="admin"
      eyebrow="Administrators only"
      title="Admin sign in"
      lede="Use the account the studio set up for you. Sessions here end when the browser closes."
      foot={
        <p>
          Not an admin? <Link to="/signin">Member sign in</Link>
        </p>
      }
    >
      <form className="ax-form" onSubmit={submit} noValidate>
        <p className="ax-lock">
          <span className="mono">Notice</span>
          <span>Admin accounts are created by Gritfeat. There is no sign-up on this page.</span>
        </p>

        <label className="ax-field">
          <span className="mono">Admin email</span>
          <input
            type="email"
            value={email}
            autoComplete="username"
            placeholder="admin@gritfeat.com"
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
              type={show ? 'text' : 'password'}
              value={password}
              autoComplete="current-password"
              placeholder="Your password"
              onChange={(event) => {
                setPassword(event.target.value);
                setError('');
              }}
            />
            <button type="button" className="ax-field__peek mono" onClick={() => setShow((value) => !value)}>
              {show ? 'Hide' : 'Show'}
            </button>
          </div>
        </label>

        {error ? <p className="ax-error" role="alert">{error}</p> : null}

        <button type="submit" className="ax-btn" disabled={busy}>
          {busy ? 'Checking access…' : 'Sign in to admin'}
        </button>

        <p className="ax-field__hint mono">Forgot the password? Use “Forgot password” on the member page, then return here.</p>
      </form>
    </AccessShell>
  );
}
