import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useDb, formatDate } from '../lib/store';
import { refreshPublicMarket } from '../lib/studioSync';
import { fetchPlanPurchases, startPlanPurchase } from '../lib/market';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { AccountMenu } from '../components/layout/AccountMenu';
import { LikeButton } from '../components/ui/LikeButton';
import { BlueprintThumbnail } from '../components/landing/BlueprintThumbnail';
import BlueprintText from '../components/blueprint/BlueprintText';
import '../styles/profile.css';

type Sort = 'popular' | 'newest' | 'price-asc' | 'price-desc';

const SORT_LABEL: Record<Sort, string> = {
  popular: 'Most liked',
  newest: 'Newest',
  'price-asc': 'Price · low to high',
  'price-desc': 'Price · high to low',
};

export function Market() {
  const db = useDb();
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [rooms, setRooms] = useState('');
  const [minArea, setMinArea] = useState('');
  const [maxArea, setMaxArea] = useState('');
  const [sort, setSort] = useState<Sort>('popular');
  const [owned, setOwned] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    void refreshPublicMarket();
  }, []);

  useEffect(() => {
    let alive = true;
    if (!user) {
      setOwned(new Set());
      return () => {
        alive = false;
      };
    }
    void fetchPlanPurchases().then((result) => {
      if (!alive || !result.ok) return;
      setOwned(new Set(result.data.map((purchase) => purchase.projectId)));
    });
    return () => {
      alive = false;
    };
  }, [user?.id]);

  const plans = useMemo(() => {
    const text = query.trim().toLowerCase();
    const min = Number(minPrice);
    const max = Number(maxPrice);
    const wantedRooms = Number(rooms);
    const areaMin = Number(minArea);
    const areaMax = Number(maxArea);
    return [...db.projects]
      .filter((project) => project.listing?.status === 'published')
      .filter((project) => {
        if (!text) return true;
        return `${project.name} ${project.owner}`.toLowerCase().includes(text);
      })
      .filter((project) => {
        const price = project.listing?.price ?? 0;
        if (minPrice && Number.isFinite(min) && price < min) return false;
        if (maxPrice && Number.isFinite(max) && price > max) return false;
        if (rooms && Number.isFinite(wantedRooms) && project.rooms !== wantedRooms) return false;
        if (minArea && Number.isFinite(areaMin) && project.area < areaMin) return false;
        if (maxArea && Number.isFinite(areaMax) && project.area > areaMax) return false;
        return true;
      })
      .sort((a, b) => {
        if (sort === 'newest') return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
        if (sort === 'price-asc') return (a.listing?.price ?? 0) - (b.listing?.price ?? 0);
        if (sort === 'price-desc') return (b.listing?.price ?? 0) - (a.listing?.price ?? 0);
        return (b.likes?.length ?? 0) - (a.likes?.length ?? 0);
      });
  }, [db.projects, query, minPrice, maxPrice, rooms, minArea, maxArea, sort]);

  const activeFilters = [minPrice, maxPrice, rooms, minArea, maxArea].filter(Boolean).length;

  const buy = async (projectId: string) => {
    setError('');
    setBusyId(projectId);
    const result = await startPlanPurchase(projectId);
    setBusyId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.data.alreadyOwned) {
      setOwned((current) => new Set(current).add(projectId));
      return;
    }
    if (result.data.paymentUrl) {
      window.location.assign(result.data.paymentUrl);
      return;
    }
    setError('The payment could not be started. Try again.');
  };

  const resetFilters = () => {
    setMinPrice('');
    setMaxPrice('');
    setRooms('');
    setMinArea('');
    setMaxArea('');
    setSort('popular');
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
              <Link className="link-btn mono" to="/designers">
                Designers
              </Link>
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
        <p className="mono directory__kicker">Admin-approved plans</p>
        <h1 className="directory__title">
          <BlueprintText text="THE SHELF" className="market__plate" />
        </h1>
        <p className="directory__lede">
          Buy a designer's drawing securely with Khalti. The full sheet unlocks in your studio after payment.
        </p>

        <div className="market-toolbar">
          <label className="field market-search">
            <span className="mono">Search plans</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Name or designer"
            />
          </label>

          <div className={`market-filters ${filtersOpen ? 'is-open' : ''}`}>
            <button
              type="button"
              className="market-filters__toggle"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((value) => !value)}
            >
              <span className="mono">Filters</span>
              {activeFilters ? <span className="market-filters__badge">{activeFilters}</span> : null}
              <span className="market-filters__chev" aria-hidden="true" />
            </button>
            {filtersOpen ? (
              <div className="market-filters__panel">
                <div className="market-filters__row">
                  <label className="field">
                    <span className="mono">Min NPR</span>
                    <input
                      type="number"
                      min={0}
                      value={minPrice}
                      onChange={(event) => setMinPrice(event.target.value)}
                      placeholder="0"
                    />
                  </label>
                  <label className="field">
                    <span className="mono">Max NPR</span>
                    <input
                      type="number"
                      min={0}
                      value={maxPrice}
                      onChange={(event) => setMaxPrice(event.target.value)}
                      placeholder="Any"
                    />
                  </label>
                </div>
                <div className="market-filters__row">
                  <label className="field">
                    <span className="mono">Min m²</span>
                    <input
                      type="number"
                      min={0}
                      value={minArea}
                      onChange={(event) => setMinArea(event.target.value)}
                      placeholder="0"
                    />
                  </label>
                  <label className="field">
                    <span className="mono">Max m²</span>
                    <input
                      type="number"
                      min={0}
                      value={maxArea}
                      onChange={(event) => setMaxArea(event.target.value)}
                      placeholder="Any"
                    />
                  </label>
                </div>
                <div className="market-filters__row">
                  <label className="field">
                    <span className="mono">Rooms</span>
                    <select value={rooms} onChange={(event) => setRooms(event.target.value)}>
                      <option value="">Any</option>
                      {[1, 2, 3, 4, 5].map((count) => (
                        <option key={count} value={count}>
                          {count}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span className="mono">Sort</span>
                    <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                      {(Object.keys(SORT_LABEL) as Sort[]).map((value) => (
                        <option key={value} value={value}>
                          {SORT_LABEL[value]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <button type="button" className="link-btn mono" onClick={resetFilters}>
                  Reset filters
                </button>
              </div>
            ) : null}
          </div>

          <p className="mono directory__count">
            {plans.length} plan{plans.length === 1 ? '' : 's'}
          </p>
        </div>

        {error ? (
          <p className="market-error mono" role="alert">
            {error}
          </p>
        ) : null}

        {plans.length ? (
          <div className="designer-grid">
            {plans.map((plan) => {
              const isOwner = user?.id === plan.ownerId;
              const isOwned = owned.has(plan.id);
              return (
                <article key={plan.id} className="designer-card">
                  <div className="plan-card__thumb">
                    <BlueprintThumbnail projectId={plan.id} projectName={plan.name} />
                    <span className="plan-card__status plan-card__status--ready">
                      {isOwned ? 'Owned' : 'For sale'}
                    </span>
                  </div>
                  <h2 className="designer-card__name">{plan.name}</h2>
                  <p className="mono designer-card__meta">
                    {plan.rooms} rooms · {plan.area ? `${plan.area.toFixed(1)} m²` : 'no drawing yet'}
                  </p>
                  <p className="designer-card__headline">
                    NPR {plan.listing?.price.toLocaleString()}
                  </p>
                  <p className="mono designer-card__meta">
                    By {db.users.find((entry) => entry.id === plan.ownerId)?.role === 'designer' ? (
                      <Link to={`/designers/${plan.ownerId}`}>{plan.owner}</Link>
                    ) : (
                      plan.owner
                    )} · {formatDate(plan.updatedAt)}
                  </p>
                  <div className="market-card__actions">
                    <Link className="btn btn--sm" to={`/plan/${plan.id}`}>
                      View sheet
                    </Link>
                    <LikeButton projectId={plan.id} likes={plan.likes} userId={user?.id ?? null} />
                  </div>
                  <div className="market-buy">
                    {isOwner ? (
                      <span className="mono market-buy__note">Your plan</span>
                    ) : isOwned ? (
                      <span className="mono market-buy__owned">Purchased · full sheet unlocked</span>
                    ) : user ? (
                      <button
                        type="button"
                        className="btn btn--solid btn--sm market-buy__button"
                        onClick={() => void buy(plan.id)}
                        disabled={busyId === plan.id}
                      >
                        {busyId === plan.id ? 'Opening Khalti…' : `Buy · NPR ${plan.listing?.price.toLocaleString()}`}
                      </button>
                    ) : (
                      <Link className="btn btn--solid btn--sm market-buy__button" to="/signin" state={{ from: '/market' }}>
                        Sign in to buy
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="directory__empty">
            <p className="directory__empty-title">{db.projects.some((p) => p.listing?.status === 'published') ? 'Nothing matches those filters.' : 'The shelf is empty.'}</p>
            <p className="directory__empty-lede">
              {db.projects.some((p) => p.listing?.status === 'published')
                ? 'Try a wider price range, fewer rooms, or a different search.'
                : 'Approved plans will appear here with a guide price and a preview.'}
            </p>
            {db.projects.some((p) => p.listing?.status === 'published') ? (
              <button type="button" className="btn" onClick={resetFilters}>
                Reset filters
              </button>
            ) : (
              <Link className="btn" to="/studio">Open a plan</Link>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
