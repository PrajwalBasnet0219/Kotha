import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { formatDate, roleLabel } from '../lib/store';
import { safeImageSrc, safeLink } from '../lib/safe';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { Availability, Monogram } from '../components/profile/ProfileCard';
import { ProfileBoard } from '../components/profile/ProfileBoard';
import { ImagePickerDialog } from '../components/profile/ImagePickerDialog';
import { CloseAccountDialog } from '../components/profile/CloseAccountDialog';
import { AccountMenu } from '../components/layout/AccountMenu';
import '../styles/profile.css';

type Tab = 'dashboard' | 'profile' | 'card' | 'security';

/** Testing ground: account soft-lock / removal controls stay disabled. */
const SOFT_LOCK_ACCOUNTS_ENABLED = false;

export function Profile() {
  const { user, updateProfile, changePassword, deleteAccount } = useAuth();

  const routeState = useLocation().state as { security?: boolean } | null;
  const [tab, setTab] = useState<Tab>(routeState?.security ? 'security' : 'dashboard');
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
  const [bannerUrl, setBannerUrl] = useState(user?.profile?.bannerUrl ?? '');
  const [bannerData, setBannerData] = useState(user?.profile?.bannerData ?? '');
  const [bio, setBio] = useState(user?.profile?.bio ?? '');
  const [available, setAvailable] = useState(user?.profile?.available ?? true);

  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [status, setStatus] = useState<{ message: string; tone: 'ok' | 'error' } | null>(null);
  const [picker, setPicker] = useState<'avatar' | 'banner' | null>(null);
  const [deleteText, setDeleteText] = useState('');
  const [confirmClose, setConfirmClose] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const specialtyList = useMemo(
    () =>
      specialties
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean),
    [specialties],
  );

  const avatarPreview = safeImageSrc(avatarData || avatarUrl.trim());
  const bannerPreview = safeImageSrc(bannerData || bannerUrl.trim());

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
        website: safeLink(website) ?? '',
        phone: phone.trim(),
        avatarUrl: safeImageSrc(avatarUrl) ?? '',
        avatarData: safeImageSrc(avatarData) ?? '',
        bannerUrl: safeImageSrc(bannerUrl) ?? '',
        bannerData: safeImageSrc(bannerData) ?? '',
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

  const savePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (nextPassword !== confirmPassword) {
      setStatus({ message: 'The new passwords do not match.', tone: 'error' });
      return;
    }
    const result = await changePassword(currentPassword, nextPassword);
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
          <AccountMenu up />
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
                    : 'Security.'}
            </h1>
          </div>
          <div className="shell__head-actions">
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
                {user.role === 'designer' ? (
                  <label className="field">
                    <span className="mono">Headline</span>
                    <input
                      value={headline}
                      onChange={(event) => setHeadline(event.target.value)}
                      placeholder="Interior designer, small homes"
                    />
                  </label>
                ) : null}
                {user.role === 'designer' ? (
                  <label className="field">
                    <span className="mono">Studio or practice</span>
                    <input value={studio} onChange={(event) => setStudio(event.target.value)} placeholder="Independent" />
                  </label>
                ) : null}
                <label className="field">
                  <span className="mono">City</span>
                  <input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="City or region" />
                </label>
                {user.role === 'designer' ? (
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
                ) : null}
                {user.role === 'designer' ? (
                  <label className="field">
                    <span className="mono">Specialities · comma separated</span>
                    <input
                      value={specialties}
                      onChange={(event) => setSpecialties(event.target.value)}
                      placeholder="Small homes, stair cores, daylight"
                    />
                  </label>
                ) : null}
                {user.role === 'designer' ? (
                  <label className="field">
                    <span className="mono">Website</span>
                    <input value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="studio.example" />
                  </label>
                ) : null}
                <label className="field">
                  <span className="mono">Phone</span>
                  <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+977 …" />
                </label>
                <div className="profile-image-fields">
                  <button
                    type="button"
                    className="image-tile image-tile--avatar"
                    onClick={() => setPicker('avatar')}
                  >
                    <Monogram user={{ name }} avatar={avatarPreview} size="lg" />
                    <span className="image-tile__pen mono" aria-hidden="true">Edit</span>
                    <span className="mono">Profile photo</span>
                  </button>
                  {user.role === 'designer' ? (
                    <button
                      type="button"
                      className="image-tile image-tile--banner"
                      onClick={() => setPicker('banner')}
                    >
                      {bannerPreview ? (
                        <img src={bannerPreview} alt="Cover banner preview" />
                      ) : (
                        <span className="mono">Cover sheet · click to set</span>
                      )}
                      <span className="image-tile__pen mono" aria-hidden="true">Edit</span>
                    </button>
                  ) : null}
                </div>
              </div>

              <label className="field">
                <span className="mono">About</span>
                <textarea
                  rows={5}
                  value={bio}
                  onChange={(event) => setBio(event.target.value)}
                  placeholder={user.role === 'designer'
                    ? 'What you draw, how you work, the kinds of rooms you like solving.'
                    : 'A short note about you for your handover sheets and account.'}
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
                  Your client profile stays private. Your name and contact details appear on your own handover sheets.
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
                <p className="designer-card__headline">{preview.headline || (user.role === 'designer' ? 'Designer at Kotha Studio' : 'Client at Kotha Studio')}</p>
                <p className="mono designer-card__meta">
                  {[preview.studio, preview.location].filter(Boolean).join(' · ')}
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
                      This is what clients see in the directory.
                    </p>
                  </div>
                  <div className="profile-card-page__actions">
                    <Link className="btn btn--solid btn--sm" to={`/designers/${user.id}`}>
                      Open public page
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
                    {preview.headline || (user.role === 'designer' ? 'Designer at Kotha Studio' : 'Client at Kotha Studio')}
                  </p>
                  <p className="mono designer-card__meta">
                    {[preview.studio, preview.location].filter(Boolean).join(' · ')}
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
                  Only designers are listed publicly. Your name and contact details still appear on handover sheets.
                </p>
                <Link className="btn btn--solid btn--sm" to="/studio">
                  Back to the workspace
                </Link>
              </div>
            )}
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
                    <input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" required />
                  </label>
                  <label className="field">
                    <span className="mono">New password</span>
                    <input type="password" value={nextPassword} onChange={(event) => setNextPassword(event.target.value)} autoComplete="new-password" minLength={10} required />
                  </label>
                  <label className="field">
                    <span className="mono">Repeat new password</span>
                    <input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={10} required />
                  </label>
                  <p className="mono profile-hint">At least 10 characters, with a letter and a number.</p>
                  <button type="submit" className="btn btn--solid">Change password</button>
                </form>
              )}
            </section>

            <section className="security-card security-card--danger">
              <p className="mono profile-section__title">Close account</p>
              <p className="profile-card-page__lede">
                Closing your account <strong>permanently deletes</strong> it. Your profile, settings and studio access
                are removed. This cannot be undone.
              </p>
              {user.role === 'admin' ? (
                <p className="mono profile-hint">Admin accounts cannot be closed from this screen.</p>
              ) : (
                <>
                  <label className="field">
                    <span className="mono">Type your email to confirm</span>
                    <input
                      value={deleteText}
                      onChange={(event) => setDeleteText(event.target.value)}
                      placeholder={user.email}
                      autoComplete="off"
                    />
                  </label>
                    <button
                    type="button"
                    className="btn btn--danger"
                    disabled={!SOFT_LOCK_ACCOUNTS_ENABLED || deleteText.trim().toLowerCase() !== user.email.toLowerCase()}
                    onClick={() => setConfirmClose(true)}
                  >
                    Close account
                  </button>
                  {!SOFT_LOCK_ACCOUNTS_ENABLED ? (
                    <p className="mono profile-hint">Account removal / soft-lock disabled for testing.</p>
                  ) : null}
                </>
              )}
            </section>
          </div>
        ) : null}
      </div>
      <CloseAccountDialog
        open={confirmClose}
        email={user.email}
        busy={deleting}
        onCancel={() => { if (!deleting) setConfirmClose(false); }}
        onConfirm={async () => {
          if (!SOFT_LOCK_ACCOUNTS_ENABLED) return; // temporary testing guard
          setDeleting(true);
          const result = await deleteAccount();
          setDeleting(false);
          setConfirmClose(false);
          if (!result.ok) setStatus({ message: result.error, tone: 'error' });
        }}
      />
      <ImagePickerDialog
        open={picker !== null}
        kind={picker ?? 'avatar'}
        value={picker === 'avatar' ? avatarPreview ?? '' : bannerPreview ?? ''}
        onClose={() => setPicker(null)}
        onApply={(value) => {
          if (picker === 'avatar') {
            if (value.startsWith('data:')) { setAvatarData(value); setAvatarUrl(''); }
            else { setAvatarUrl(value); setAvatarData(''); }
          } else if (value.startsWith('data:')) { setBannerData(value); setBannerUrl(''); }
          else { setBannerUrl(value); setBannerData(''); }
          setPicker(null);
        }}
      />
    </div>
  );
}
