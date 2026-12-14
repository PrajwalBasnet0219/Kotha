import { useEffect, useState, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { initials, profileImage, type UserRecord } from '../../lib/store';
import { safeImageSrc } from '../../lib/safe';
import Lanyard from '../reactbits/Lanyard';
import '../reactbits/Lanyard.css';
import { makeBadgeImage } from './badge';

export function Monogram({
  user,
  size = 'md',
  avatar,
}: {
  user: Pick<UserRecord, 'name'>;
  size?: 'sm' | 'md' | 'lg';
  avatar?: string | null;
}) {
  const safeAvatar = safeImageSrc(avatar);
  return (
    <span className={`monogram monogram--${size}`} aria-hidden="true">
      {safeAvatar ? <img src={safeAvatar} alt="" /> : initials(user.name) || user.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function Availability({ available }: { available?: boolean }) {
  if (available === undefined) return null;
  return (
    <span className={`availability ${available ? 'is-open' : 'is-closed'}`}>
      <span className="availability__dot" aria-hidden="true" />
      {available ? 'Taking new plans' : 'Fully booked'}
    </span>
  );
}

export function ProfileCard({
  designer,
  marketPlans = [],
  planCount = 0,
}: {
  designer: UserRecord;
  /** This designer's published plans, shown so directory filters make sense. */
  marketPlans?: Array<{ name: string; rooms: number; area: number }>;
  planCount?: number;
}) {
  const navigate = useNavigate();
  const profile = designer.profile ?? {};
  const avatar = profileImage(profile);

  const [badge, setBadge] = useState({ front: '', back: '' });

  useEffect(() => {
    let alive = true;
    const meta = [profile.years ? `${profile.years} yrs` : '', profile.location]
      .filter(Boolean)
      .join(' · ')
      .toUpperCase();
    Promise.all([
      makeBadgeImage(designer.name, profile.headline ?? '', profile.location ?? '', false, {
        avatarSrc: avatar,
        fullPhoto: true,
        meta,
      }),
      makeBadgeImage(designer.name, profile.headline ?? '', profile.location ?? '', true, { meta }),
    ]).then(([front, back]) => {
      if (alive) setBadge({ front, back });
    });
    return () => {
      alive = false;
    };
  }, [avatar, designer.name, profile.headline, profile.location, profile.years]);

  const openProfile = () => navigate(`/designers/${designer.id}`);
  const press = useRef<{ x: number; y: number; t: number } | null>(null);

  return (
    <article className="designer-card">
      <div
        className="designer-card__lanyard"
        onPointerDown={(event) => {
          press.current = { x: event.clientX, y: event.clientY, t: performance.now() };
        }}
        onPointerUp={(event) => {
          const start = press.current;
          press.current = null;
          if (!start) return;
          const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
          // A drag swings the badge; a tap opens the profile.
          if (moved < 7 && performance.now() - start.t < 450) openProfile();
        }}
        onPointerCancel={() => {
          press.current = null;
        }}
      >
        {badge.front && badge.back ? (
          <Lanyard
            frontImage={badge.front}
            backImage={badge.back}
          cardColor="#efece4"
          orientation="portrait"
          finish="matte"
          strapColor="#1a1917"
          strapLength={0.32}
          metal="graphite"
          gravity={0.7}
          damping={0.75}
          elasticity={0.4}
          breeze={0}
          intro={false}
          size={0.9}
          className="designer-card__badge"
        />
        ) : (
          <div className="lanyard-placeholder" aria-hidden="true" />
        )}
      </div>

      <div className="designer-card__top">
        <Monogram user={designer} avatar={avatar} size="sm" />
        <Availability available={profile.available} />
      </div>
      <h2 className="designer-card__name">{designer.name}</h2>
      <p className="designer-card__headline">{profile.headline || 'Designer at Kotha Studio'}</p>
      <p className="mono designer-card__meta">
        {[profile.studio, profile.location].filter(Boolean).join(' · ')}
        {profile.years ? ` · ${profile.years} yr${profile.years === 1 ? '' : 's'}` : ''}
      </p>
      {profile.bio ? <p className="designer-card__bio">{profile.bio}</p> : null}
      {marketPlans.length ? (
        <p className="mono designer-card__plans">
          On market: {marketPlans.slice(0, 2).map((p) => p.name).join(' · ')}
          {marketPlans.length > 2 ? ` +${marketPlans.length - 2} more` : ''}
          {' '}— {marketPlans[0].rooms} room{marketPlans[0].rooms === 1 ? '' : 's'}
          {marketPlans[0].area ? ` · ${marketPlans[0].area.toFixed(1)} m²` : ''}
        </p>
      ) : planCount ? (
        <p className="mono designer-card__plans">
          {planCount} plan{planCount === 1 ? '' : 's'} on the board
        </p>
      ) : null}
      {profile.specialties?.length ? (
        <ul className="tag-row" aria-label="Specialities">
          {profile.specialties.slice(0, 4).map((entry) => (
            <li key={entry} className="tag mono">
              {entry}
            </li>
          ))}
        </ul>
      ) : null}
      <Link className="designer-card__link mono" to={`/designers/${designer.id}`}>
        View profile
      </Link>
    </article>
  );
}
