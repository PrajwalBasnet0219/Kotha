import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useDb, profileImage, type UserRecord } from '../lib/store';
import { fetchServerDesigners } from '../lib/designers';
import { safeLink } from '../lib/safe';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { Availability } from '../components/profile/ProfileCard';
import { ImagePickerDialog } from '../components/profile/ImagePickerDialog';
import { ProfileBoard } from '../components/profile/ProfileBoard';
import { makeBadgeImage } from '../components/profile/badge';
import Lanyard from '../components/reactbits/Lanyard';
import '../components/reactbits/Lanyard.css';
import '../styles/profile.css';

export function DesignerProfile() {
  const { designerId } = useParams();
  const db = useDb();
  const { user, updateProfile } = useAuth();

  const [serverDesigner, setServerDesigner] = useState<UserRecord | null>(null);

  useEffect(() => {
    let alive = true;
    if (!designerId || db.users.some((entry) => entry.id === designerId && entry.role === 'designer')) return;
    void fetchServerDesigners().then((list) => {
      if (alive) setServerDesigner(list.find((entry) => entry.id === designerId) ?? null);
    });
    return () => {
      alive = false;
    };
  }, [designerId, db.users]);

  const designer =
    db.users.find((entry) => entry.id === designerId && entry.role === 'designer') ??
    serverDesigner ??
    null;
  const profile = designer?.profile ?? {};
  const website = safeLink(profile.website);

  const [searchParams] = useSearchParams();
  const [profileOpen, setProfileOpen] = useState(searchParams.get('expand') === '1');
  const [picker, setPicker] = useState<'avatar' | 'banner' | null>(null);

  const avatar = profileImage(profile) ?? '/my_pic3.png';
  const [badge, setBadge] = useState({ front: '', back: '' });
  useEffect(() => {
    let alive = true;
    const meta = [
      profile.years ? `${profile.years} yrs` : '',
      ...(profile.specialties ?? []).slice(0, 2),
      profile.available === false ? 'Fully booked' : profile.available ? 'Taking new plans' : '',
      profile.location,
    ]
      .filter(Boolean)
      .join(' · ')
      .toUpperCase();
    Promise.all([
      makeBadgeImage(designer?.name ?? '', profile.headline ?? '', profile.location ?? '', false, {
        avatarSrc: avatar,
        fullPhoto: true,
        meta,
      }),
      makeBadgeImage(designer?.name ?? '', profile.headline ?? '', profile.location ?? '', true, {
        meta,
      }),
    ]).then(([front, back]) => {
      if (alive) setBadge({ front, back });
    });
    return () => {
      alive = false;
    };
  }, [avatar, designer?.name, profile.headline, profile.location, profile.years, profile.available, profile.specialties?.join(',')]);

  return (
    <div className="directory">
      <header className="directory__bar">
        <Link to="/" className="brand">
          <svg className="brand__mark" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 12C9.4 8.8 7.5 7.6 5.7 8.4c-1.9 1-1.9 3.1 0 4.1 1.8.9 3.7-.3 6.3-3.4 2.6-3.1 4.5-4.3 6.3-3.4 1.9 1 1.9 3.1 0 4.1-1.8.9-3.7-.3-6.3-3.4Z" />
          </svg>
          <span className="brand__word">Kotha Studio</span>
        </Link>
        <div className="directory__actions">
          <ThemeToggle />
          <Link className="link-btn mono" to="/designers">
            ← All designers
          </Link>
          {user ? (
            <Link className="btn btn--solid btn--sm" to="/studio">
              Workspace
            </Link>
          ) : (
            <Link className="btn btn--solid btn--sm" to="/signup">
              Open a plan
            </Link>
          )}
        </div>
      </header>

      <main className="directory__main">
        {!designer ? (
          <div className="directory__empty">
            <p className="directory__empty-title">That profile is not on the board.</p>
            <p className="directory__empty-lede">
              The designer may have changed roles, or the link may be out of date.
            </p>
            <Link className="btn" to="/designers">
              Back to the directory
            </Link>
          </div>
        ) : (
          <>
            <div className="profile-hero-wrap">
              <div className="profile-banner">
                {profile.bannerData || profile.bannerUrl ? (
                  <img src={profile.bannerData || profile.bannerUrl} alt={`${designer.name} cover`} />
                ) : (
                  <span className="mono">KOTHA STUDIO · COVER SHEET</span>
                )}
                {user?.id === designer.id ? (
                  <button
                    type="button"
                    className="profile-cover__edit mono"
                    onClick={() => setPicker('banner')}
                  >
                    ✎ Edit cover
                  </button>
                ) : null}
              </div>

              <div className="profile-hero">
              <div className="profile-hero__badge">
              {badge.front && badge.back ? (
                <Lanyard
                  frontImage={badge.front}
                  backImage={badge.back}
                  cardColor="#efece4"
                  orientation="portrait"
                  finish="matte"
                  strapColor="#1a1917"
                  strapLength={0.35}
                  metal="graphite"
                  gravity={0.8}
                  damping={0.72}
                  elasticity={0.45}
                  breeze={0}
                  intro={false}
                  size={0.9}
                  className="profile-lanyard"
                />
                ) : (
                  <div className="lanyard-placeholder" aria-hidden="true" />
                )}
                <button
                  type="button"
                  className="mono profile-hero__badge-btn"
                  onClick={() => setProfileOpen(true)}
                >
                  Click the badge · open full profile
                </button>
                {user?.id === designer.id ? (
                  <button
                    type="button"
                    className="profile-photo__edit mono"
                    onClick={() => setPicker('avatar')}
                    aria-label="Edit profile photo"
                  >
                    ✎
                  </button>
                ) : null}
              </div>
              <div className="profile-hero__identity">
                <div>
                  <p className="mono profile-hero__kicker">Designer · Kotha Studio</p>
                  <h1 className="profile-hero__name">{designer.name}</h1>
                  <p className="profile-hero__headline">
                    {profile.headline || 'Drawing plans, one room at a time.'}
                  </p>
                  <p className="mono profile-hero__meta">
                    {[profile.studio, profile.location].filter(Boolean).join(' · ') || 'Kathmandu'}
                  </p>
                  <div className="profile-hero__badges">
                    <Availability available={profile.available} />
                    {profile.years ? (
                      <span className="tag mono">
                        {profile.years} yr{profile.years === 1 ? '' : 's'} in practice
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="profile-hero__actions">
                {user?.id === designer.id ? (
                  <Link className="btn btn--solid btn--sm" to="/profile">
                    Edit your profile
                  </Link>
                ) : user ? (
                  <Link className="btn btn--solid btn--sm" to="/studio">
                    Open a plan
                  </Link>
                ) : (
                  <Link className="btn btn--solid btn--sm" to="/signup">
                    Start a plan
                  </Link>
                )}
                {website ? (
                  <a className="btn btn--sm" href={website} target="_blank" rel="noopener noreferrer">
                    Website ↗
                  </a>
                ) : null}
              </div>
            </div>
            </div>

            {profileOpen ? (
              <ProfileBoard user={designer} own={user?.id === designer.id} />
            ) : (
              <div className="profile-collapsed">
                <p className="mono profile-section__title">Profile is folded</p>
                <p className="profile-collapsed__lede">
                  Click the badge to unfold the designer's bio and plans.
                </p>
                <button type="button" className="btn btn--solid btn--sm" onClick={() => setProfileOpen(true)}>
                  Unfold full profile
                </button>
              </div>
            )}
          </>
        )}
      </main>
      <ImagePickerDialog
        open={picker !== null}
        kind={picker ?? 'avatar'}
        value={
          picker === 'avatar'
            ? profile.avatarData || profile.avatarUrl || ''
            : profile.bannerData || profile.bannerUrl || ''
        }
        onClose={() => setPicker(null)}
        onApply={(value) => {
          const isData = value.startsWith('data:');
          const patch =
            picker === 'avatar'
              ? { avatarData: isData ? value : '', avatarUrl: isData ? '' : value }
              : { bannerData: isData ? value : '', bannerUrl: isData ? '' : value };
          updateProfile({ profile: { ...profile, ...patch } });
          setPicker(null);
        }}
      />
    </div>
  );
}
