import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { formatDate, roleLabel, getUiSettings, setUiSetting } from '../lib/store';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { Availability, Monogram } from '../components/profile/ProfileCard';
import { ProfileBoard } from '../components/profile/ProfileBoard';
import '../styles/profile.css';

type Tab = 'dashboard' | 'profile' | 'card' | 'security' | 'settings';

export function Profile() {
  const { user, updateProfile, changePassword, signOut } = useAuth();

  const [tab, setTab] = useState<Tab>('dashboard');
  const [name, setName] = useState(user?.name ?? '');
  const [headline, setHeadline] = useState(user?.profile?.headline ?? '');
  const [studio, setStudio] = useState(user?.profile?.studio ?? '');
  const [location, setLocation] = useState(user?.profile?.location ?? '');
  const [years, setYears] = useState(user?.profile?.years ? String(user.profile.years) : '');
  const [specialties, setSpecialties] = useState((user?.profile?.specialties ?? []).join(', '));
  const [website, setWebsite] = useState(user?.profile?.website ?? '');
  const [phone, setPhone] = useState(user?.profile?.phone ?? '');
  const [avatarUrl, setAvatarUrl] = useState(user?.profile?.avatarUrl ?? '');
  const [avatarData, setAvatarData] = useState(user?.profile?.avatarData ?? '');
  const [avatarError, setAvatarError] = useState('');
  const [bannerUrl, setBannerUrl] = useState(user?.profile?.bannerUrl ?? '');
  const [bannerData, setBannerData] = useState(user?.profile?.bannerData ?? '');
  const [bannerError, setBannerError] = useState('');
  const [bio, setBio] = useState(user?.profile?.bio ?? '');
  const [available, setAvailable] = useState(user?.profile?.available ?? true);

  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [status, setStatus] = useState<{ message: string; tone: 'ok' | 'error' } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [ui, setUi] = useState(getUiSettings());

  const specialtyList = useMemo(
    () =>
      specialties
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean),
    [specialties],
  );

  const avatarPreview = avatarData || avatarUrl.trim() || null;

  const onAvatarFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setAvatarError('Choose an image file (PNG, JPG, WebP or SVG).');
      return;
    }
    if (file.size > 1_500_000) {
      setAvatarError('That file is over 1.5 MB. Pick a smaller image — it is stored on this device.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAvatarData(String(reader.result));
      setAvatarError('');
    };
    reader.onerror = () => setAvatarError('That file could not be read. Try another image.');
    reader.readAsDataURL(file);
  };

  const onBannerFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setBannerError('Choose an image file.');
      return;
    }
    if (file.size > 2_000_000) {
      setBannerError('Banner image must be under 2 MB (stored on this device).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setBannerData(String(reader.result));
      setBannerError('');
    };
    reader.onerror = () => setBannerError('That image could not be read.');
    reader.readAsDataURL(file);
  };

  if (!user) return null;

  const saveProfile = (event: React.FormEvent) => {
    event.preventDefault();
    const parsedYears = Number.parseInt(years, 10);
    const result = updateProfile({
      name,
      profile: {
        headline: headline.trim(),
        studio: studio.trim(),
        location: location.trim(),
        years: Number.isFinite(parsedYears) && parsedYears > 0 ? parsedYears : undefined,
        specialties: specialtyList,
        website: website.trim(),
        phone: phone.trim(),
        avatarUrl: avatarUrl.trim(),
        avatarData,
        bannerUrl: bannerUrl.trim(),
        bannerData,
        bio: bio.trim(),
        available: user.role === 'designer' ? available : undefined,
      },
    });
    setStatus(
      result.ok
        ? { message: 'Profile saved. The studio uses it on your plans and handover sheet.', tone: 'ok' }
        : { message: result.error, tone: 'error' },
    );
  };

  const savePassword = (event: React.FormEvent) => {
    event.preventDefault();
    if (nextPassword !== confirmPassword) {
      setStatus({ message: 'The new passwords do not match.', tone: 'error' });
      return;
    }
    const result = changePassword(currentPassword, nextPassword);
    if (result.ok) {
      setCurrentPassword('');
      setNextPassword('');
      setConfirmPassword('');
      setStatus({ message: 'Password changed.', tone: 'ok' });
    } else {
      setStatus({ message: result.error, tone: 'error' });
    }
  };

  const preview = {
    name: name.trim() || user.name,
    headline: headline.trim(),
    studio: studio.trim(),
    location: location.trim(),
    specialties: specialtyList,
    bio: bio.trim(),
    years: Number.parseInt(years, 10) || undefined,
    available: user.role === 'designer' ? available : undefined,
  };

  return (
    <div className="shell profile-shell">
      <aside className="shell__side">
        <Link to="/" className="brand shell__brand">
          <svg className="brand__mark" viewBox="0 0 24 24">
            <path d="M12 12C9.4 8.8 7.5 7.6 5.7 8.4c-1.9 1-1.9 3.1 0 4.1 1.8.9 3.7-.3 6.3-3.4 2.6-3.1 4.5-4.3 6.3-3.4 1.9 1 1.9 3.1 0 4.1-1.8.9-3.7-.3-6.3-3.4Z" />
          </svg>
          <span className="brand__word">Kotha Studio</span>
        </Link>

        <nav className="shell__nav" aria-label="Profile">
          {(
            [
              ['dashboard', 'Overview'],
              ['profile', 'Profile'],
              ['card', 'Public card'],
              ['security', 'Security'],
              ['settings', 'Settings'],
            ] as Array<[Tab, string]>
          ).map(([id, label], index) => (
            <button
              key={id}
              type="button"
              className={`shell__nav-btn ${tab === id ? 'is-active' : ''}`}
              onClick={() => {
                setTab(id);
                setStatus(null);
              }}
            >
              <span className="mono">{String(index + 1).padStart(2, '0')}</span>
              {label}
            </button>
          ))}
        </nav>

        <div className="shell__side-foot">
          <ThemeToggle />
          <Link to="/designers" className="shell__side-link mono">
            Designer directory →
          </Link>
          <Link to={user.role === 'admin' ? '/admin' : '/studio'} className="shell__side-link mono">
            ← Back to {user.role === 'admin' ? 'admin' : 'workspace'}
          </Link>
          <button type="button" className="shell__side-link mono" onClick={signOut}>
            Sign out
          </button>
        </div>
      </aside>

      <div className="shell__main">
        <header className="shell__head">
          <div>
            <p className="mono shell__kicker">Account · {roleLabel(user.role)}</p>
            <h1 className="shell__title">
              {tab === 'dashboard'
                ? 'Your board.'
                : tab === 'profile'
                  ? 'How you appear.'
                  : tab === 'card'
                    ? 'Your public card.'
                    : tab === 'settings'
                      ? 'Settings.'
                      : 'Security.'}
            </h1>
          </div>
          <div className="shell__head-actions">
            <div className="profile-menu">
              <button
                type="button"
                className="btn btn--sm"
                aria-expanded={settingsOpen}
                onClick={() => setSettingsOpen((value) => !value)}
              >
                ⚙ Settings
              </button>
              {settingsOpen ? (
                <div className="profile-menu__panel">
                  <button type="button" onClick={() => { setTab('profile'); setSettingsOpen(false); }}>Edit profile</button>
                  <button type="button" onClick={() => { setTab('card'); setSettingsOpen(false); }}>Public card</button>
                  <button type="button" onClick={() => { setTab('security'); setSettingsOpen(false); }}>Change password</button>
                  <button type="button" onClick={() => { setTab('settings'); setSettingsOpen(false); }}>Notifications &amp; display</button>
                </div>
              ) : null}
            </div>

            <div className="shell__user">
              <Monogram user={{ name }} avatar={avatarPreview} />
              <div>
                <p className="shell__user-name">{name || user.name}</p>
                <p className="mono">{user.email}</p>
              </div>
            </div>
          </div>
        </header>

        {status ? (
          <p className={`profile-status profile-status--${status.tone} mono`} role="status">
            {status.message}
          </p>
        ) : null}

        {tab === 'dashboard' ? (
          <ProfileBoard
            user={user}
            own
            onEdit={() => setTab('profile')}
            onSecurity={() => setTab('security')}
          />
        ) : tab === 'profile' ? (
          <div className="profile-editor">
            <form className="profile-form" onSubmit={saveProfile}>
              <div className="profile-form__grid">
                <label className="field">
                  <span className="mono">Name</span>
                  <input value={name} onChange={(event) => setName(event.target.value)} required />
                </label>
                <label className="field">
                  <span className="mono">Headline</span>
                  <input
                    value={headline}
                    onChange={(event) => setHeadline(event.target.value)}
                    placeholder="Interior designer, small homes"
                  />
                </label>
                <label className="field">
                  <span className="mono">Studio or practice</span>
                  <input value={studio} onChange={(event) => setStudio(event.target.value)} placeholder="Independent" />
                </label>
                <label className="field">
                  <span className="mono">City</span>
                  <input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Kathmandu" />
                </label>
                <label className="field">
                  <span className="mono">Years in practice</span>
                  <input
                    type="number"
                    min={0}
                    max={70}
                    value={years}
                    onChange={(event) => setYears(event.target.value)}
                    placeholder="6"
                  />
                </label>
                <label className="field">
                  <span className="mono">Specialities · comma separated</span>
                  <input
                    value={specialties}
                    onChange={(event) => setSpecialties(event.target.value)}
                    placeholder="Small homes, stair cores, daylight"
                  />
                </label>
                <label className="field">
                  <span className="mono">Website</span>
                  <input value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="studio.example" />
                </label>
                <label className="field">
                  <span className="mono">Phone</span>
                  <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+977 …" />
                </label>
                <label className="field">
                  <span className="mono">Photo URL · optional</span>
                  <input
                    value={avatarUrl}
                    onChange={(event) => setAvatarUrl(event.target.value)}
                    placeholder="https://…"
                  />
                </label>
                <label className="field">
                  <span className="mono">Or pick a photo from this device</span>
                  <input type="file" accept="image/*" onChange={onAvatarFile} />
                </label>
                {avatarPreview ? (
                  <div className="avatar-preview">
                    <img src={avatarPreview} alt="Your profile photo preview" />
                    <div>
                      <p className="mono">Profile photo</p>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => {
                          setAvatarData('');
                          setAvatarUrl('');
                        }}
                      >
                        Remove photo
                      </button>
                    </div>
                  </div>
                ) : null}
                {avatarError ? (
                  <p className="profile-status profile-status--error mono" role="status">
                    {avatarError}
                  </p>
                ) : null}
                <label className="field">
                  <span className="mono">Cover banner URL</span>
                  <input
                    value={bannerUrl}
                    onChange={(event) => setBannerUrl(event.target.value)}
                    placeholder="https://…"
                  />
                </label>
                <label className="field">
                  <span className="mono">Or pick a cover image</span>
                  <input type="file" accept="image/*" onChange={onBannerFile} />
                </label>
                {bannerData ? (
                  <div className="banner-preview">
                    <img src={bannerData} alt="Cover banner preview" />
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => setBannerData('')}
                    >
                      Remove banner
                    </button>
                  </div>
                ) : null}
                {bannerError ? (
                  <p className="profile-status profile-status--error mono" role="status">
                    {bannerError}
                  </p>
                ) : null}
              </div>

              <label className="field">
                <span className="mono">About</span>
                <textarea
                  rows={5}
                  value={bio}
                  onChange={(event) => setBio(event.target.value)}
                  placeholder="What you draw, how you work, the kinds of rooms you like solving."
                />
              </label>

              {user.role === 'designer' ? (
                <label className="check profile-check">
                  <input
                    type="checkbox"
                    checked={available}
                    onChange={(event) => setAvailable(event.target.checked)}
                  />
                  <span>Taking new plans — show this on the public directory</span>
                </label>
              ) : (
                <p className="mono profile-hint">
                  Client profiles stay private. Your name and contact details are printed on the
                  handover sheet for your own plans.
                </p>
              )}

              <div className="profile-form__actions">
                <button type="submit" className="btn btn--solid">
                  Save profile
                </button>
                <Link className="btn" to={user.role === 'admin' ? '/admin' : '/studio'}>
                  Cancel
                </Link>
              </div>
            </form>

            <aside className="profile-preview">
              <p className="mono profile-section__title">Live preview</p>
              <div className="profile-preview__card">
                <div className="designer-card__top">
                  <Monogram user={{ name: preview.name }} avatar={avatarPreview} />
                  <Availability available={preview.available} />
                </div>
                <h2 className="designer-card__name">{preview.name}</h2>
                <p className="designer-card__headline">{preview.headline || 'Designer at Kotha Studio'}</p>
                <p className="mono designer-card__meta">
                  {[preview.studio, preview.location].filter(Boolean).join(' · ') || 'Kathmandu'}
                  {preview.years ? ` · ${preview.years} yr${preview.years === 1 ? '' : 's'}` : ''}
                </p>
                {preview.bio ? <p className="designer-card__bio">{preview.bio}</p> : null}
                {preview.specialties.length ? (
                  <ul className="tag-row">
                    {preview.specialties.slice(0, 4).map((entry) => (
                      <li key={entry} className="tag mono">
                        {entry}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
              <p className="mono profile-preview__note">
                No photographs, no uploads. A monogram, a clear headline, and the plans you have
                actually drawn.
              </p>
            </aside>
          </div>
        ) : null}

        {tab === 'card' ? (
          <div className="profile-card-page">
            {user.role === 'designer' ? (
              <>
                <div className="profile-card-page__head">
                  <div>
                    <p className="mono profile-section__title">Public profile</p>
                    <p className="profile-card-page__lede">
                      This is what clients see in the directory and when a plan links back to you.
                    </p>
                  </div>
                  <div className="profile-card-page__actions">
                    <Link className="btn btn--solid btn--sm" to={`/designers/${user.id}`}>
                      Open public page ↗
                    </Link>
                    <button type="button" className="btn btn--sm" onClick={() => setTab('profile')}>
                      Edit details
                    </button>
                  </div>
                </div>

                <div className="profile-preview__card profile-preview__card--wide">
                  <div className="designer-card__top">
                    <Monogram user={{ name: preview.name }} size="lg" avatar={avatarPreview} />
                    <Availability available={preview.available} />
                  </div>
                  <h2 className="designer-card__name">{preview.name}</h2>
                  <p className="designer-card__headline">
                    {preview.headline || 'Designer at Kotha Studio'}
                  </p>
                  <p className="mono designer-card__meta">
                    {[preview.studio, preview.location].filter(Boolean).join(' · ') || 'Kathmandu'}
                    {preview.years ? ` · ${preview.years} yr${preview.years === 1 ? '' : 's'}` : ''}
                  </p>
                  {preview.bio ? <p className="designer-card__bio">{preview.bio}</p> : null}
                  {preview.specialties.length ? (
                    <ul className="tag-row">
                      {preview.specialties.map((entry) => (
                        <li key={entry} className="tag mono">
                          {entry}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="profile-card-page__empty">
                <p className="mono profile-section__title">Private by design</p>
                <p className="profile-card-page__lede">
                  Only designer accounts are listed publicly. Your profile still travels with your
                  plans: the name and contact details here are used on the handover sheet, and an
                  admin can see them when reviewing a plan.
                </p>
                <Link className="btn btn--solid btn--sm" to="/studio">
                  Back to the workspace
                </Link>
              </div>
            )}
          </div>
        ) : null}

        {tab === 'settings' ? (
          <div className="security-grid">
            <section className="security-card">
              <p className="mono profile-section__title">Notifications</p>
              <label className="check profile-check">
                <input
                  type="checkbox"
                  checked={ui.notifications}
                  onChange={(event) => {
                    setUiSetting('notifications', event.target.checked);
                    setUi({ ...ui, notifications: event.target.checked });
                  }}
                />
                <span>Show the studio feed in the bottom-right corner</span>
              </label>
              <p className="mono profile-hint">
                The feed shows validation messages, who brought in a plan, and recent activity.
              </p>
            </section>
            <section className="security-card">
              <p className="mono profile-section__title">Editor</p>
              <label className="check profile-check">
                <input
                  type="checkbox"
                  checked={ui.compactEditor}
                  onChange={(event) => {
                    setUiSetting('compactEditor', event.target.checked);
                    setUi({ ...ui, compactEditor: event.target.checked });
                  }}
                />
                <span>Remember compact editor layout</span>
              </label>
              <ThemeToggle showLabel />
            </section>
          </div>
        ) : null}

        {tab === 'security' ? (
          <div className="security-grid">
            <section className="security-card">
              <p className="mono profile-section__title">Account</p>
              <dl className="security-list">
                <div>
                  <dt className="mono">Email</dt>
                  <dd>{user.email}</dd>
                </div>
                <div>
                  <dt className="mono">Role</dt>
                  <dd>{roleLabel(user.role)}</dd>
                </div>
                <div>
                  <dt className="mono">Sign-in method</dt>
                  <dd>{user.source === 'google' ? 'Google' : 'Email and password'}</dd>
                </div>
                <div>
                  <dt className="mono">Joined</dt>
                  <dd>{formatDate(user.createdAt)}</dd>
                </div>
              </dl>
              <p className="mono profile-hint">
                Roles are issued by Gritfeat. Ask an admin if your role needs to change.
              </p>
            </section>

            <section className="security-card">
              <p className="mono profile-section__title">Password</p>
              {user.source === 'google' ? (
                <p className="profile-card-page__lede">
                  This account signs in with Google. There is no studio password to change.
                </p>
              ) : (
                <form className="security-form" onSubmit={savePassword}>
                  <label className="field">
                    <span className="mono">Current password</span>
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                      autoComplete="current-password"
                      required
                    />
                  </label>
                  <label className="field">
                    <span className="mono">New password</span>
                    <input
                      type="password"
                      value={nextPassword}
                      onChange={(event) => setNextPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={10}
                      required
                    />
                  </label>
                  <label className="field">
                    <span className="mono">Repeat new password</span>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={10}
                      required
                    />
                  </label>
                  <p className="mono profile-hint">
                    At least 10 characters, with a letter and a number.
                  </p>
                  <button type="submit" className="btn btn--solid">
                    Change password
                  </button>
                </form>
              )}
            </section>

            <section className="security-card">
              <p className="mono profile-section__title">Session</p>
              <p className="profile-card-page__lede">
                Signing out clears this device. Your plans stay on the board.
              </p>
              <div className="profile-form__actions">
                <button type="button" className="btn" onClick={signOut}>
                  Sign out
                </button>
                {user.role === 'admin' ? (
                  <Link className="btn" to="/admin">
                    Admin dashboard
                  </Link>
                ) : null}
              </div>
            </section>
          </div>
        ) : null}
      </div>
    </div>
  );
}
