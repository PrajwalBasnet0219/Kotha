import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useDb, formatDate } from '../lib/store';
import { useEffect } from 'react';
import { refreshPublicMarket } from '../lib/studioSync';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { AccountMenu } from '../components/layout/AccountMenu';
import { LikeButton } from '../components/ui/LikeButton';
import { BlueprintThumbnail } from '../components/landing/BlueprintThumbnail';
import BlueprintText from '../components/blueprint/BlueprintText';
import '../styles/profile.css';

export function Market() {
  const db = useDb();
  const { user } = useAuth();

  useEffect(() => {
    void refreshPublicMarket();
  }, []);
  const plans = [...db.projects]
    .filter((project) => project.listing?.status === 'published')
    .sort((a, b) => (b.likes?.length ?? 0) - (a.likes?.length ?? 0));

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
          Designer plans approved by the studio. Prices are guides; the studio issues the final quote.
        </p>

        {plans.length ? (
          <div className="designer-grid">
            {plans.map((plan) => (
              <article key={plan.id} className="designer-card">
                <div className="plan-card__thumb">
                  <BlueprintThumbnail projectId={plan.id} projectName={plan.name} />
                  <span className="plan-card__status plan-card__status--ready">Ready</span>
                </div>
                <h2 className="designer-card__name">{plan.name}</h2>
                <p className="mono designer-card__meta">
                  {plan.rooms} rooms · {plan.area ? `${plan.area.toFixed(1)} m²` : 'uncalibrated'}
                </p>
                <p className="designer-card__headline">
                  Guide price · NPR {plan.listing?.price.toLocaleString()}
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
              </article>
            ))}
          </div>
        ) : (
          <div className="directory__empty">
            <p className="directory__empty-title">The shelf is empty.</p>
            <p className="directory__empty-lede">
              Approved plans will appear here with a guide price and a read-only preview.
            </p>
            <Link className="btn" to="/studio">Open a plan</Link>
          </div>
        )}
      </main>
    </div>
  );
}
