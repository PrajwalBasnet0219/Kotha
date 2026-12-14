import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useDb } from '../lib/store';
import { fetchServerDesigners } from '../lib/designers';
import { refreshPublicMarket } from '../lib/studioSync';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { AccountMenu } from '../components/layout/AccountMenu';
import { ProfileCard } from '../components/profile/ProfileCard';
import '../styles/profile.css';

export function Designers() {
  const db = useDb();
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [specialty, setSpecialty] = useState('All');
  const [work, setWork] = useState('all');
  const [serverDesigners, setServerDesigners] = useState<Awaited<ReturnType<typeof fetchServerDesigners>>>(null);

  useEffect(() => {
    let alive = true;
    // Pull published plans once on mount (not in load(): merging emits
    // db-changed, which would retrigger load() in a loop).
    void refreshPublicMarket();
    const load = () => {
      void fetchServerDesigners().then((list) => {
        // Keep the last good snapshot on a failed poll; null only before first answer.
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
    // Server directory wins once it answers; stale local-only accounts must not linger.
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

  // Real plans per designer, from the synced store (published market plans
  // are pulled above; own drafts only ever appear for their owner).
  const plansByDesigner = useMemo(() => {
    const map = new Map<string, { all: typeof db.projects; market: typeof db.projects }>();
    for (const project of db.projects) {
      if (!project.ownerId) continue;
      const entry = map.get(project.ownerId) ?? { all: [], market: [] };
      entry.all.push(project);
      if (project.listing?.status === 'published') entry.market.push(project);
      map.set(project.ownerId, entry);
    }
    return map;
  }, [db.projects]);

  const specialtyCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const designer of designers) {
      for (const entry of designer.profile?.specialties ?? []) {
        counts.set(entry, (counts.get(entry) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [designers]);

  const workOptions = useMemo(() => {
    const has = (id: string, pred: (d: (typeof designers)[number]) => boolean) => ({
      value: id,
      count: designers.filter(pred).length,
    });
    return [
      has('market', (d) => (plansByDesigner.get(d.id)?.market.length ?? 0) > 0),
      has('plans', (d) => (plansByDesigner.get(d.id)?.all.length ?? 0) > 0),
      has('available', (d) => d.profile?.available === true),
      has('booked', (d) => d.profile?.available === false),
    ].filter((option) => option.count > 0);
  }, [designers, plansByDesigner]);

  const workLabels: Record<string, string> = {
    market: 'Has plans on the market',
    plans: 'Has plans',
    available: 'Taking new plans',
    booked: 'Fully booked',
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return designers.filter((designer) => {
      const profile = designer.profile ?? {};
      const plans = plansByDesigner.get(designer.id);
      if (specialty !== 'All' && !(profile.specialties ?? []).includes(specialty)) return false;
      if (work === 'market' && !(plans?.market.length ?? 0)) return false;
      if (work === 'plans' && !(plans?.all.length ?? 0)) return false;
      if (work === 'available' && profile.available !== true) return false;
      if (work === 'booked' && profile.available !== false) return false;
      if (!q) return true;
      const haystack = [
        designer.name,
        profile.headline,
        profile.studio,
        profile.location,
        profile.bio,
        profile.years ? `${profile.years} years` : '',
        profile.available === true ? 'taking new plans available' : profile.available === false ? 'fully booked' : '',
        ...(profile.specialties ?? []),
        ...(plans?.all.map((p) => p.name) ?? []),
        ...(plans?.market.map((p) => `${p.name} on market`) ?? []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [designers, query, specialty, work, plansByDesigner]);

  const filtersActive = query.trim() !== '' || specialty !== 'All' || work !== 'all';
  const clearFilters = () => {
    setQuery('');
    setSpecialty('All');
    setWork('all');
  };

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
              placeholder="Name, studio, city, plan…"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label className="field field--inline">
            <span className="mono">Speciality</span>
            <select value={specialty} onChange={(event) => setSpecialty(event.target.value)}>
              <option value="All">All ({designers.length})</option>
              {specialtyCounts.map(([entry, count]) => (
                <option key={entry} value={entry}>
                  {entry} ({count})
                </option>
              ))}
            </select>
          </label>
          <label className="field field--inline">
            <span className="mono">Plans &amp; work</span>
            <select value={work} onChange={(event) => setWork(event.target.value)}>
              <option value="all">Everyone ({designers.length})</option>
              {workOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {workLabels[option.value]} ({option.count})
                </option>
              ))}
            </select>
          </label>
          {filtersActive ? (
            <button type="button" className="link-btn" onClick={clearFilters}>
              Clear filters
            </button>
          ) : null}
          <p className="mono directory__count">
            {filtered.length.toString().padStart(2, '0')} designer{filtered.length === 1 ? '' : 's'}
          </p>
        </div>

        {filtered.length ? (
          <div className="designer-grid">
            {filtered.map((designer) => {
              const plans = plansByDesigner.get(designer.id);
              return (
                <ProfileCard
                  key={designer.id}
                  designer={designer}
                  marketPlans={(plans?.market ?? []).map((p) => ({
                    name: p.name,
                    rooms: p.rooms,
                    area: p.area,
                  }))}
                  planCount={plans?.all.length ?? 0}
                />
              );
            })}
          </div>
        ) : (
          <div className="directory__empty">
            <p className="directory__empty-title">
              {designers.length ? 'No designer matches that filter.' : 'The directory is still being drawn.'}
            </p>
            <p className="directory__empty-lede">
              {designers.length
                ? 'Try a broader search, or clear the filters — search covers names, studios, cities, specialities and plan names.'
                : 'Designer accounts appear here once they publish a profile.'}
            </p>
            {designers.length && filtersActive ? (
              <button type="button" className="btn" onClick={clearFilters}>
                Clear filters
              </button>
            ) : null}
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
