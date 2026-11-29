import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useDb } from '../lib/store';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { ProfileCard } from '../components/profile/ProfileCard';
import '../styles/profile.css';

export function Designers() {
  const db = useDb();
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [specialty, setSpecialty] = useState('All');

  const designers = useMemo(() => db.users.filter((entry) => entry.role === 'designer'), [db.users]);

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
            <>
              <Link className="link-btn mono" to="/profile">
                Your profile
              </Link>
              <Link className="link-btn mono" to="/studio">
                Workspace
              </Link>
            </>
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
          Every plan on Kotha is drawn by a person, not generated. Read how each designer works,
          what they specialise in, and the plans they have marked ready for handover.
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
                : 'Designer accounts appear here as soon as they publish a profile. Clients can open a plan and be matched with a designer.'}
            </p>
            <Link className="btn btn--solid" to="/signup">
              Open a plan
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
