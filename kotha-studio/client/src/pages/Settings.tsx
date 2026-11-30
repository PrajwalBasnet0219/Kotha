import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import {
  formatDate,
  getUiSettings,
  roleLabel,
  setUiSetting,
  signOutAll,
  useDb,
  type UiSettings,
} from '../lib/store';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { Monogram } from '../components/profile/ProfileCard';
import '../styles/profile.css';

type Section = 'notifications' | 'appearance' | 'account';

export function Settings() {
  const { user, signOut } = useAuth();
  const db = useDb();
  const navigate = useNavigate();
  const [section, setSection] = useState<Section>('notifications');
  const [ui, setUi] = useState<UiSettings>(getUiSettings());

  if (!user) return null;

  const toggle = (key: keyof UiSettings) => {
    const value = !ui[key];
    setUiSetting(key, value as never);
    setUi({ ...ui, [key]: value });
  };

  const switchRow = (key: keyof UiSettings, label: string, hint: string) => (
    <label className="board-switch">
      <span>{label}</span>
      <input type="checkbox" checked={Boolean(ui[key])} onChange={() => toggle(key)} />
      <small className="board-note mono">{hint}</small>
    </label>
  );

  const activity = db.activity.filter((entry) => entry.actor === user.name).length;

  return (
    <div className="shell profile-shell">
      <aside className="shell__side">
        <Link to="/" className="brand shell__brand">
          <svg className="brand__mark" viewBox="0 0 24 24">
            <path d="M12 12C9.4 8.8 7.5 7.6 5.7 8.4c-1.9 1-1.9 3.1 0 4.1 1.8.9 3.7-.3 6.3-3.4 2.6-3.1 4.5-4.3 6.3-3.4 1.9 1 1.9 3.1 0 4.1-1.8.9-3.7-.3-6.3-3.4Z" />
          </svg>
          <span className="brand__word">Kotha Studio</span>
        </Link>

        <nav className="shell__nav" aria-label="Settings">
          {(
            [
              ['notifications', 'Notifications'],
              ['appearance', 'Appearance'],
              ['account', 'Account'],
            ] as Array<[Section, string]>
          ).map(([id, label], index) => (
            <button
              key={id}
              type="button"
              className={`shell__nav-btn ${section === id ? 'is-active' : ''}`}
              onClick={() => setSection(id)}
            >
              <span className="mono">{String(index + 1).padStart(2, '0')}</span>
              {label}
            </button>
          ))}
        </nav>

        <div className="shell__side-foot">
          <ThemeToggle />
          <Link to="/profile" className="shell__side-link mono">
            ← Back to profile
          </Link>
          <Link to="/studio" className="shell__side-link mono">
            Workspace →
          </Link>
          <button type="button" className="shell__side-link mono" onClick={signOut}>
            Sign out
          </button>
        </div>
      </aside>

      <div className="shell__main">
        <header className="shell__head">
          <div>
            <p className="mono shell__kicker">Studio · Settings</p>
            <h1 className="shell__title">
              {section === 'notifications'
                ? 'What reaches you.'
                : section === 'appearance'
                  ? 'How the sheet looks.'
                  : 'Your account.'}
            </h1>
          </div>
          <div className="shell__user">
            <Monogram user={user} />
            <div>
              <p className="shell__user-name">{user.name}</p>
              <p className="mono">{user.email}</p>
            </div>
          </div>
        </header>

        {section === 'notifications' ? (
          <div className="security-grid">
            <section className="security-card">
              <p className="mono profile-section__title">Studio feed</p>
              {switchRow('notifications', 'Pop-up notifications', 'Show changes in the bottom-right corner')}
              {switchRow('notifActivity', 'Plan activity', 'Walls, rooms and furniture changes')}
              {switchRow('notifListings', 'Listing approvals', 'When a market plan is approved or rejected')}
              {switchRow('notifHandover', 'Plan handovers', 'When a plan is marked ready')}
            </section>
            <section className="security-card">
              <p className="mono profile-section__title">This device</p>
              <p className="profile-card-page__lede">
                {activity} activity entries on this device. Nothing is uploaded.
              </p>
              <Link className="btn btn--sm" to="/profile">
                Open your board
              </Link>
            </section>
          </div>
        ) : null}

        {section === 'appearance' ? (
          <div className="security-grid">
            <section className="security-card">
              <p className="mono profile-section__title">Theme</p>
              <ThemeToggle showLabel />
              <p className="mono profile-hint">
                The ink-wash transition respects reduced motion.
              </p>
            </section>
            <section className="security-card">
              <p className="mono profile-section__title">Blueprint editor</p>
              {switchRow('compactEditor', 'Compact layout', 'Remember the scaled editor at wide sizes')}
              <p className="mono profile-hint">
                The command line is always available at the bottom of the sheet.
              </p>
            </section>
          </div>
        ) : null}

        {section === 'account' ? (
          <div className="security-grid">
            <section className="security-card">
              <p className="mono profile-section__title">Identity</p>
              <dl className="security-list">
                <div><dt className="mono">Email</dt><dd>{user.email}</dd></div>
                <div><dt className="mono">Role</dt><dd>{roleLabel(user.role)}</dd></div>
                <div><dt className="mono">Sign-in</dt><dd>{user.source === 'google' ? 'Google' : 'Password'}</dd></div>
                <div><dt className="mono">Joined</dt><dd>{formatDate(user.createdAt)}</dd></div>
              </dl>
              <Link className="btn btn--sm" to="/profile">Edit profile</Link>
              <Link className="btn btn--sm" to="/profile" state={{ security: true }}>
                Change password
              </Link>
            </section>
            <section className="security-card">
              <p className="mono profile-section__title">Sessions</p>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => {
                  signOutAll();
                  signOut();
                  navigate('/signin');
                }}
              >
                Sign out everywhere
              </button>
              {user.role === 'admin' ? (
                <Link className="btn btn--solid btn--sm" to="/admin">Admin dashboard</Link>
              ) : null}
            </section>
          </div>
        ) : null}
      </div>
    </div>
  );
}
