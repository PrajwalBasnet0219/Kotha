import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useDb } from '../lib/store';
import { fetchServerDesigners } from '../lib/designers';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { AccountMenu } from '../components/layout/AccountMenu';
import { ProfileCard } from '../components/profile/ProfileCard';
import '../styles/profile.css';

export function Designers() {
  const db = useDb();
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [specialty, setSpecialty] = useState('All');
  const [serverDesigners, setServerDesigners] = useState<Awaited<ReturnType<typeof fetchServerDesigners>>>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      void fetchServerDesigners().then((list) => {
        // Keep the last successful server snapshot on a failed poll. `null`
        // only falls back to the local cache before the first answer.
        if (alive && list) setServerDesigners(list);
      });
    };
    load();
    // Event-driven updates; periodic polling is only a recovery fallback.
    const timer = window.setInterval(load, 30_000);
    const onChange = () => load();
    window.addEventListener('kotha:db-changed', onChange);
    window.addEventListener('kotha:server-changed', onChange);
    window.addEventListener('kotha:session-changed', onChange);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('kotha:db-changed', onChange);
      window.removeEventListener('kotha:server-changed', onChange);
      window.removeEventListener('kotha:session-changed', onChange);
    };
  }, []);

  const designers = useMemo(() => {
    // The server directory is authoritative once it answers: a deleted or
    // removed account must not linger in a browser that still has an old local
    // cache. Local profile fields are only layered onto people the server has.
    if (serverDesigners) {
      const local = new Map(db.users.map((entry) => [entry.id, entry]));
      return serverDesigners.map((entry) => {
        const cached = local.get(entry.id);
        return cached
          ? {
              ...entry,
              ...cached,
              id: entry.id,
              profile: { ...entry.profile, ...cached.profile },
            }
          : entry;
      });
    }
    return db.users.filter((entry) => entry.role === 'designer');
  }, [db.users, serverDesigners]);

  const specialties = useMemo(() => {
    const set = new Set<string>();
    for (const designer of designers) {
      for (const entry of designer.profile?.specialties ?? []) set.add(entry);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [designers]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return designers.filter((designer) => {
      const profile = designer.profile ?? {};
      if (specialty !== 'All' && !(profile.specialties ?? []).includes(specialty)) return false;
      if (!q) return true;
      const haystack = [
        designer.name,
        profile.headline,
        profile.studio,
        profile.location,
        profile.bio,
        ...(profile.specialties ?? []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [designers, query, specialty]);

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
          {user ? (
            <AccountMenu />
          ) : (
            <>
              <Link className="link-btn mono" to="/signin">
                Sign in
              </Link>
              <Link className="btn btn--solid btn--sm" to="/signup">
                Open a plan
              </Link>
            </>
          )}
        </div>
      </header>

      <main className="directory__main">
        <p className="mono directory__kicker">The people behind the drawings</p>
        <h1 className="directory__title">Designers on the board.</h1>
        <p className="directory__lede">
          Every plan is drawn by a person. See how each designer works and which plans are ready.
        </p>

        <div className="directory__toolbar">
          <label className="field field--inline">
            <span className="mono">Search</span>
            <input
              type="search"
              value={query}
              placeholder="Name, studio, city…"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label className="field field--inline">
            <span className="mono">Speciality</span>
            <select value={specialty} onChange={(event) => setSpecialty(event.target.value)}>
              <option value="All">All</option>
              {specialties.map((entry) => (
                <option key={entry} value={entry}>
                  {entry}
                </option>
              ))}
            </select>
          </label>
          <p className="mono directory__count">
            {filtered.length.toString().padStart(2, '0')} designer{filtered.length === 1 ? '' : 's'}
          </p>
        </div>

        {filtered.length ? (
          <div className="designer-grid">
            {filtered.map((designer) => (
              <ProfileCard key={designer.id} designer={designer} />
            ))}
          </div>
        ) : (
          <div className="directory__empty">
            <p className="directory__empty-title">
              {designers.length ? 'No designer matches that filter.' : 'The directory is still being drawn.'}
            </p>
            <p className="directory__empty-lede">
              {designers.length
                ? 'Try a broader search, or clear the speciality filter.'
                : 'Designer accounts appear here once they publish a profile.'}
            </p>
            {designers.length ? null : (
              <Link className="btn btn--solid" to={user ? '/profile' : '/signup'}>
                {user ? 'Open your profile' : 'Open a plan'}
              </Link>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
