import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { roleHome, useAuth } from '../../auth/AuthProvider';
import { isOwnerEmail, profileImage, roleLabel } from '../../lib/store';
import { safeImageSrc } from '../../lib/safe';

type AccountMenuProps = {
  /** Open the panel upward — used inside the workspace sidebars. */
  up?: boolean;
  /** Hide the name so the control can sit in a tight header. */
  compact?: boolean;
};

/**
 * One control for every account destination, so the HUD has a single entry
 * point.
 */
export function AccountMenu({ up = false, compact = false }: AccountMenuProps) {
  const { user, signOut } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;

  const workspace = isOwnerEmail(user.email) ? '/studio' : roleHome(user.role);
  const avatar = safeImageSrc(profileImage(user.profile));
  const items = [
    { to: workspace, label: 'Workspace' },
    { to: '/profile', label: 'Profile' },
    { to: '/settings', label: 'Settings' },
    { to: '/designers', label: 'Designers' },
    { to: '/market', label: 'Market' },
    ...(user.role === 'admin' ? [{ to: '/admin', label: 'Admin' }] : []),
  ].filter((item) => item.to !== pathname);

  return (
    <div className={`account ${up ? 'account--up' : ''}`} ref={rootRef}>
      <button
        type="button"
        className="account__btn"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="account__avatar">
          {avatar ? <img src={avatar} alt="" /> : user.name.slice(0, 1).toUpperCase()}
        </span>
        {!compact ? <span className="account__name">{user.name.split(' ')[0]}</span> : null}
      </button>
      {open ? (
        <div className="account__menu" role="menu" aria-label="Account navigation">
          <div className="account__head">
            <div className="account__head-copy">
              <span className="mono account__kicker">Signed in</span>
              <span className="mono account__email" title={user.email}>
                {user.email}
              </span>
            </div>
            <span className="mono account__role">{roleLabel(user.role)}</span>
          </div>
          <div className="account__list">
            {items.map((item, index) => (
              <Link
                key={item.to}
                to={item.to}
                role="menuitem"
                className="account__item"
                onClick={() => setOpen(false)}
              >
                <span className="mono account__index">{String(index + 1).padStart(2, '0')}</span>
                <span className="account__label">{item.label}</span>
                <span className="account__arrow" aria-hidden="true">
                  →
                </span>
              </Link>
            ))}
          </div>
          <button
            type="button"
            role="menuitem"
            className="account__item account__item--signout"
            onClick={() => {
              setOpen(false);
              signOut();
            }}
          >
            <span className="mono account__index">×</span>
            <span className="account__label">Sign out</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
