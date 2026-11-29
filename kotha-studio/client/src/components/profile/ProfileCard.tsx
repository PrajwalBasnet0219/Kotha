import { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { initials, profileImage, type UserRecord } from '../../lib/store';
import Lanyard from '../reactbits/Lanyard';
import '../reactbits/Lanyard.css';
import { makeBadgeImage } from './badge';
import BitsProfileCard from '../reactbits/ProfileCard';

export function Monogram({
  user,
  size = 'md',
  avatar,
}: {
  user: Pick<UserRecord, 'name'>;
  size?: 'sm' | 'md' | 'lg';
  avatar?: string | null;
}) {
  return (
    <span className={`monogram monogram--${size}`} aria-hidden="true">
      {avatar ? <img src={avatar} alt="" /> : initials(user.name) || user.name.slice(0, 1).toUpperCase()}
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

export function ProfileCard({ designer }: { designer: UserRecord }) {
  const navigate = useNavigate();
  const profile = designer.profile ?? {};
  const avatar = profileImage(profile) ?? (designer.role === 'designer' ? '/my_pic3.png' : null);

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

  const openProfile = () => navigate(`/designers/${designer.id}?expand=1`);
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
        <button type="button" className="mono designer-card__lanyard-hint" onClick={openProfile}>
          Click the card · open full profile
        </button>
      </div>

      <BitsProfileCard
        avatarUrl={avatar ?? '/my_pic3.png'}
        name={designer.name}
        title={profile.headline || 'Designer at Kotha Studio'}
        handle={[profile.studio, profile.location].filter(Boolean).join(' · ') || 'Kotha Studio'}
        status={profile.available === undefined ? undefined : profile.available ? 'Taking new plans' : 'Fully booked'}
        contactText="View profile"
        theme="dark"
        showUserInfo
        onContactClick={openProfile}
        className="designer-card__bits"
      />
    </article>
  );
}
