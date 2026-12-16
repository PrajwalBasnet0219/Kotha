import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import { ThemeToggle } from '../ui/ThemeToggle';
import { AccountMenu } from './AccountMenu';
import { startScroll, stopScroll } from '../../lib/smooth';

const LINKS: Array<{ href: string; label: string; id: string; route?: boolean }> = [
  { href: '#blueprint', label: 'Blueprint', id: 'blueprint' },
  { href: '#room', label: 'Room', id: 'room' },
  { href: '#workspace', label: 'Workspace', id: 'workspace' },
  { href: '#showcase', label: 'Showcase', id: 'showcase' },
  { href: '#studio', label: 'Studio', id: 'studio' },
  { href: '/market', label: 'Market', id: 'market', route: true },
];

export function Nav() {
  const { user } = useAuth();
  const burgerRef = useRef<HTMLButtonElement>(null);

  const [stuck, setStuck] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string>('');

  useEffect(() => {
    const onScroll = () => setStuck(window.scrollY > 32);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const sections = LINKS.map((link) => document.getElementById(link.id)).filter(
      (el): el is HTMLElement => Boolean(el),
    );
    if (!sections.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(entry.target.id);
        }
      },
      { rootMargin: '-45% 0px -50% 0px', threshold: 0 },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;
    stopScroll();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        burgerRef.current?.focus({ preventScroll: true });
      }
    };
    window.addEventListener('keydown', onKey);
    const frame = requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('.nav-sheet.is-open a')?.focus({ preventScroll: true });
    });
    return () => {
      startScroll();
      window.removeEventListener('keydown', onKey);
      cancelAnimationFrame(frame);
    };
  }, [open]);

  // auto-close on resize
  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia('(max-width: 980px)');
    const onChange = (event: MediaQueryListEvent) => {
      if (!event.matches) setOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [open]);

  const go = (href: string) => {
    setOpen(false);
    document.querySelector(href)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <>
      <header className={`nav ${stuck ? 'is-stuck' : ''}`}>
        <a href="#top" className="brand" aria-label="Kotha Studio, back to top">
          <svg className="brand__mark" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 12C9.4 8.8 7.5 7.6 5.7 8.4c-1.9 1-1.9 3.1 0 4.1 1.8.9 3.7-.3 6.3-3.4 2.6-3.1 4.5-4.3 6.3-3.4 1.9 1 1.9 3.1 0 4.1-1.8.9-3.7-.3-6.3-3.4Z" />
          </svg>
          <span className="brand__word">Kotha Studio</span>
        </a>

        <nav className="nav__menu" aria-label="Sections">
          {LINKS.map((link, index) =>
            link.route ? (
              <Link key={link.id} to={link.href} className={active === link.id ? 'is-active' : ''}>
                <span className="nav__index">{String(index + 1).padStart(2, '0')}</span>
                {link.label}
              </Link>
            ) : (
              <a
                key={link.id}
                href={link.href}
                className={active === link.id ? 'is-active' : ''}
                onClick={(event) => {
                  event.preventDefault();
                  go(link.href);
                }}
              >
                <span className="nav__index">{String(index + 1).padStart(2, '0')}</span>
                {link.label}
              </a>
            ),
          )}
        </nav>

        <div className="nav__actions">
          <ThemeToggle />
          {user ? (
            <AccountMenu />
          ) : (
            <>
              <Link className="link-btn" to="/signin">
                Sign in
              </Link>
              <Link className="btn btn--solid btn--sm" to="/signup">
                Open a plan
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          ref={burgerRef}
          className={`burger ${open ? 'is-open' : ''}`}
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="nav-sheet"
          aria-label={open ? 'Close menu' : 'Open menu'}
        >
          <span />
          <span />
        </button>
      </header>

      <div id="nav-sheet" className={`nav-sheet ${open ? 'is-open' : ''}`} aria-hidden={!open} inert={!open}>
        <div className="nav-sheet__inner">
          {LINKS.map((link, index) =>
            link.route ? (
              <Link key={link.id} to={link.href} onClick={() => setOpen(false)}>
                <span>{String(index + 1).padStart(2, '0')}</span>
                {link.label}
              </Link>
            ) : (
              <a
                key={link.id}
                href={link.href}
                onClick={(event) => {
                  event.preventDefault();
                  go(link.href);
                }}
              >
                <span>{String(index + 1).padStart(2, '0')}</span>
                {link.label}
              </a>
            ),
          )}
          <div className="nav-sheet__foot">
            <ThemeToggle />
            {user ? (
              <AccountMenu up />
            ) : (
              <>
                <Link className="btn btn--solid" to="/signup" onClick={() => setOpen(false)}>
                  Open a plan
                </Link>
                <Link className="btn" to="/signin" onClick={() => setOpen(false)}>
                  Sign in
                </Link>
              </>
            )}
            <p className="mono">Kathmandu</p>
          </div>
        </div>
      </div>
    </>
  );
}
