import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { roleHome, useAuth } from '../../auth/AuthProvider';
import { isOwnerEmail } from '../../lib/store';

type AccountMenuProps = {
  /** Open the panel upward — used inside the workspace sidebars. */
  up?: boolean;
  /** Hide the name so the control can sit in a tight header. */
  compact?: boolean;
};

/**
 * One control for every account destination. Pages used to repeat separate
 * "profile", "workspace", "directory" and "sign out" buttons; they all live
 * here now so the HUD has a single entry point.
 */
export function AccountMenu({ up = false, compact = false }: AccountMenuProps) {
  const { user, signOut } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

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
        <span className="account__avatar">{user.name.slice(0, 1).toUpperCase()}</span>
        {!compact ? <span className="account__name">{user.name.split(' ')[0]}</span> : null}
      </button>
      {open ? (
        <div className="account__menu" role="menu">
          <span className="mono account__email">
            {user.email} · {user.role}
          </span>
          {items.map((item) => (
            <Link key={item.to} to={item.to} onClick={() => setOpen(false)}>
              {item.label}
            </Link>
          ))}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              signOut();
            }}
          >
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}
