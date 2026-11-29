import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useDb, formatDate, profileImage } from '../lib/store';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { LikeButton } from '../components/ui/LikeButton';
import { Availability } from '../components/profile/ProfileCard';
import { makeBadgeImage } from '../components/profile/badge';
import Lanyard from '../components/reactbits/Lanyard';
import '../components/reactbits/Lanyard.css';
import { MiniPlan } from '../components/landing/MiniPlan';
import '../styles/profile.css';

export function DesignerProfile() {
  const { designerId } = useParams();
  const db = useDb();
  const { user } = useAuth();

  const designer = db.users.find((entry) => entry.id === designerId && entry.role === 'designer');
  const profile = designer?.profile ?? {};
  const plans = designer
    ? db.projects
        .filter((project) => project.ownerId === designer.id && project.status === 'ready')
        .sort((a, b) => (b.likes?.length ?? 0) - (a.likes?.length ?? 0))
    : [];
  const rooms = plans.reduce((sum, project) => sum + project.rooms, 0);
  const area = plans.reduce((sum, project) => sum + project.area, 0);
  const website = profile.website
    ? profile.website.startsWith('http')
      ? profile.website
      : `https://${profile.website}`
    : null;

  const [searchParams] = useSearchParams();
  const [profileOpen, setProfileOpen] = useState(searchParams.get('expand') === '1');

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
                  <a className="btn btn--sm" href={website} target="_blank" rel="noreferrer">
                    Website ↗
                  </a>
                ) : null}
              </div>
            </div>
            </div>

            {profileOpen ? (
              <div className="profile-layout">
                <div className="profile-main">
                <section className="profile-section">
                  <p className="mono profile-section__title">About</p>
                  <p className="profile-bio">
                    {profile.bio ||
                      'This designer has not written a bio yet. Their plans on the board speak for themselves.'}
                  </p>
                </section>

                {profile.specialties?.length ? (
                  <section className="profile-section">
                    <p className="mono profile-section__title">Works with</p>
                    <ul className="tag-row">
                      {profile.specialties.map((entry) => (
                        <li key={entry} className="tag mono">
                          {entry}
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                <section className="profile-section">
                  <div className="profile-section__head">
                    <p className="mono profile-section__title">Plans ready for handover</p>
                    <span className="mono profile-section__count">
                      {plans.length.toString().padStart(2, '0')}
                    </span>
                  </div>
                  {plans.length ? (
                    <div className="plan-grid">
                      {plans.map((project, index) => (
                        <article key={project.id} className="plan-card">
                          <div className="plan-card__thumb">
                            <MiniPlan />
                            <span className="plan-card__status plan-card__status--ready">Ready</span>
                          </div>
                          <div className="plan-card__body">
                            <div className="plan-card__row">
                              <h3>{project.name}</h3>
                              <LikeButton
                                projectId={project.id}
                                likes={project.likes}
                                userId={user?.id ?? null}
                              />
                            </div>
                            <p className="mono">
                              {project.rooms} room{project.rooms === 1 ? '' : 's'}
                              {project.area ? ` · ${project.area.toFixed(1)} m²` : ''}
                            </p>
                            {index === 0 && (project.likes?.length ?? 0) > 0 ? (
                              <span className="tag mono">Most liked</span>
                            ) : null}
                            <p className="mono plan-card__date">
                              Handed over {formatDate(project.updatedAt)}
                            </p>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className="mono empty-inline">
                      No plans are marked ready yet. A plan appears here once its owner hands it over.
                    </p>
                  )}
                </section>
              </div>

              <aside className="profile-aside">
                <div className="profile-stat">
                  <p className="profile-stat__num">{plans.length.toString().padStart(2, '0')}</p>
                  <p className="mono">Plans ready</p>
                </div>
                <div className="profile-stat">
                  <p className="profile-stat__num">{rooms}</p>
                  <p className="mono">Rooms drawn</p>
                </div>
                <div className="profile-stat">
                  <p className="profile-stat__num">{area ? area.toFixed(0) : '—'}</p>
                  <p className="mono">m² documented</p>
                </div>
                <div className="profile-contact">
                  <p className="mono profile-section__title">Work with {designer.name.split(' ')[0]}</p>
                  <p className="profile-contact__lede">
                    Plans are commissioned through the studio. Open a sheet, sketch the brief, and
                    the drawing starts from there.
                  </p>
                  <Link className="btn btn--solid btn--sm" to={user ? '/studio' : '/signup'}>
                    {user ? 'Open a plan' : 'Create an account'}
                  </Link>
                </div>
              </aside>
            </div>
            ) : (
              <div className="profile-collapsed">
                <p className="mono profile-section__title">Profile is folded</p>
                <p className="profile-collapsed__lede">
                  The badge above is the designer's card. Click it — or the button beside it — to
                  unfold their bio, specialities and plans ready for handover.
                </p>
                <button type="button" className="btn btn--solid btn--sm" onClick={() => setProfileOpen(true)}>
                  Unfold full profile
                </button>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
