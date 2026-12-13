import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import {
  useDb,
  mutate,
  withActivity,
  uid,
  roleLabel,
  formatDate,
  setListing,
  lifecycleLabel,
  lifecycleOf,
  profileImage,
} from '../lib/store';
import { safeImageSrc } from '../lib/safe';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { AccountMenu } from '../components/layout/AccountMenu';
import { LikeButton } from '../components/ui/LikeButton';
import { PublishFlow } from '../components/publish/PublishFlow';
import { DistortionWave } from '../components/libraries/DistortionWave';
import { MiniPlan } from '../components/landing/MiniPlan';
import { BlueprintThumbnail } from '../components/landing/BlueprintThumbnail';
import { StudioDesignPanel } from '../components/studio/StudioDesignPanel';
import { removePlanInvitee, removeRemoteProject } from '../lib/studioSync';
import { fetchPlanPurchases, type PlanPurchase } from '../lib/market';

type StudioTab = 'plans' | 'collaboration' | 'history' | 'purchases';

const TABS: Array<{ id: StudioTab; label: string }> = [
  { id: 'plans', label: 'Plans' },
  { id: 'collaboration', label: 'Collaboration' },
  { id: 'history', label: 'History' },
  { id: 'purchases', label: 'Purchases' },
];

export function Studio() {
  const { user } = useAuth();
  const db = useDb();
  const avatar = safeImageSrc(profileImage(user?.profile));

  const [tab, setTab] = useState<StudioTab>('plans');
  const [selected, setSelected] = useState<string | null>(null);
  const [wavePlan, setWavePlan] = useState<string | null>(null);
  const [listingPrice, setListingPrice] = useState('');
  const [purchases, setPurchases] = useState<PlanPurchase[]>([]);
  const [purchasesState, setPurchasesState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [purchaseError, setPurchaseError] = useState('');

  useEffect(() => {
    setWavePlan(null);
  }, [tab]);

  const projects = useMemo(() => {
    if (!user) return [];
    // Studio is personal. Global all-account plans live on Admin, not every
    // admin's own workspace; server sync can receive more but we don't render it.
    return db.projects.filter((project) => project.ownerId === user.id);
  }, [db.projects, user]);

  const selectedProject = projects.find((project) => project.id === selected) ?? null;

  useEffect(() => {
    setListingPrice(selectedProject?.listing?.price ? String(selectedProject.listing.price) : '');
  }, [selectedProject?.id, selectedProject?.listing?.price]);

  const collaborationProjects = useMemo(() => {
    if (!user) return [];
    return db.projects
      .filter((project) => project.ownerId !== user.id && project.invited === true)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }, [db.projects, user]);

  const history = useMemo(() => {
    if (!user) return [];
    const entries =
      user.role === 'client'
        ? db.activity.filter((entry) => entry.actor === user.name)
        : db.activity;
    return entries.slice(0, 40);
  }, [db.activity, user]);

  useEffect(() => {
    if (tab !== 'purchases' || !user) return;
    let alive = true;
    setPurchasesState('loading');
    setPurchaseError('');
    void fetchPlanPurchases().then((result) => {
      if (!alive) return;
      if (!result.ok) {
        setPurchasesState('error');
        setPurchaseError(result.error);
        return;
      }
      setPurchases(result.data);
      setPurchasesState('ready');
    });
    return () => {
      alive = false;
    };
  }, [tab, user]);

  const createPlan = () => {
    if (!user) return;
    const count = projects.length + 1;
    const project = {
      id: uid('prj'),
      name: `Untitled plan ${String(count).padStart(2, '0')}`,
      owner: user.name,
      ownerId: user.id,
      status: 'draft' as const,
      lifecycle: 'draft' as const,
      rooms: 1,
      area: 0,
      updatedAt: new Date().toISOString(),
    };
    mutate((current) => withActivity({ ...current, projects: [project, ...current.projects] }, user.name, `created “${project.name}”`));
    setSelected(project.id);
  };

  const renameProject = (id: string, name: string) => {
    mutate((current) => ({
      ...current,
      projects: current.projects.map((project) =>
        project.id === id ? { ...project, name, updatedAt: new Date().toISOString() } : project,
      ),
    }));
  };

  const deleteProject = (id: string) => {
    mutate((current) => withActivity({ ...current, projects: current.projects.filter((p) => p.id !== id) }, user?.name ?? 'Someone', 'removed a plan'));
    if (selected === id) setSelected(null);
    try {
      window.localStorage.removeItem(`kotha:blueprint:${id}`);
    } catch {
      /* cache already gone */
    }
    void removeRemoteProject(id);
    window.dispatchEvent(new CustomEvent('kotha:remote-blueprint-changed', { detail: { projectId: id, removed: true } }));
  };

  if (!user) return null;

  return (
    <div className="shell">
      <aside className="shell__side">
        <Link to="/" className="brand shell__brand">
          <svg className="brand__mark" viewBox="0 0 24 24">
            <path d="M12 12C9.4 8.8 7.5 7.6 5.7 8.4c-1.9 1-1.9 3.1 0 4.1 1.8.9 3.7-.3 6.3-3.4 2.6-3.1 4.5-4.3 6.3-3.4 1.9 1 1.9 3.1 0 4.1-1.8.9-3.7-.3-6.3-3.4Z" />
          </svg>
          <span className="brand__word">Kotha Studio</span>
        </Link>

        <nav className="shell__nav" aria-label="Workspace">
          {TABS.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className={`shell__nav-btn ${tab === item.id ? 'is-active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              <span className="mono">{String(index + 1).padStart(2, '0')}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="shell__side-foot">
          <ThemeToggle />
          <AccountMenu up />
        </div>
      </aside>

      <div className="shell__main">
        <header className="shell__head">
          <div>
            <p className="mono shell__kicker">Workspace · {roleLabel(user.role)}</p>
            <h1 className="shell__title">
              {tab === 'plans'
                ? 'Plans.'
                : tab === 'collaboration'
                  ? 'Collaboration.'
                  : tab === 'history'
                    ? 'History.'
                    : 'Purchases.'}
            </h1>
          </div>
          <div className="shell__user">
            <span className="shell__avatar" aria-hidden="true">
              {avatar ? <img src={avatar} alt="" /> : user.name.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <p className="shell__user-name">{user.name}</p>
              <p className="mono">{user.email}</p>
            </div>
          </div>
        </header>

        {tab === 'plans' ? (
          <div className="studio-grid">
            <div className="studio-plans">
              <div className="studio-plans__head">
                <p className="mono">
                  {projects.length.toString().padStart(2, '0')} plan{projects.length === 1 ? '' : 's'}
                </p>
                <button type="button" className="btn btn--solid btn--sm" onClick={createPlan}>
                  New plan
                </button>
              </div>

              {projects.length === 0 ? (
                <div className="empty">
                  <p className="empty__title">No plans yet.</p>
                  <button type="button" className="btn" onClick={createPlan}>
                    Open a plan
                  </button>
                </div>
              ) : (
                <div className="plan-grid">
                  {projects.map((project) => (
                    <article
                      key={project.id}
                      className={`plan-card ${selected === project.id ? 'is-selected' : ''}`}
                      onClick={() => {
                        setSelected(project.id);
                        setWavePlan(null);
                      }}
                    >
                      <div className="plan-card__thumb">
                        <MiniPlan />
                        <span className={`plan-card__status plan-card__status--${project.status}`}>
                          {lifecycleLabel(lifecycleOf(project))}
                        </span>
                      </div>
                      <div className="plan-card__body">
                        <div className="plan-card__row">
                          <h3>{project.name}</h3>
                          <LikeButton
                            projectId={project.id}
                            likes={project.likes}
                            userId={user?.id ?? null}
                          />
                        </div>
                        <p className="mono">
                          {project.rooms} room{project.rooms === 1 ? '' : 's'} · {project.area ? `${project.area.toFixed(1)} m²` : 'no drawing yet'}
                        </p>
                        <p className="mono plan-card__date">Edited {formatDate(project.updatedAt)}</p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>

            <aside className="studio-detail">
              {selectedProject ? (
                <DistortionWave
                revealed={wavePlan === selectedProject.id}
                type="center"
                palette="mono"
                reducedMotion="system"
                revealedContent={
                  <div className="detail detail--sent">
                    <p className="mono detail__kicker">Sent for review</p>
                    <h2>{selectedProject.name} is with the admin.</h2>
                    <p className="detail__meta mono">Awaiting approval.</p>
                  </div>
                }
              >
              <div className="detail">
                  <p className="mono detail__kicker">Selected plan</p>
                  <input
                    className="detail__name"
                    value={selectedProject.name}
                    onChange={(event) => renameProject(selectedProject.id, event.target.value)}
                  />
                  <p className="mono detail__meta">
                    Owner · {selectedProject.owner} · {formatDate(selectedProject.updatedAt)}
                  </p>

                  <div className="detail__stats">
                    <div>
                      <p className="detail__num">{selectedProject.rooms}</p>
                      <p className="mono">Rooms</p>
                    </div>
                    <div>
                      <p className="detail__num">{selectedProject.area ? selectedProject.area.toFixed(1) : '—'}</p>
                      <p className="mono">Area m²</p>
                    </div>
                  </div>

                  <p className="mono detail__status-line">
                    Status · {lifecycleLabel(lifecycleOf(selectedProject))}
                  </p>

                  <StudioDesignPanel
                    projectId={selectedProject.id}
                    projectName={selectedProject.name}
                  />

                  <div className="detail__listing">
                    <p className="mono detail__label">Marketplace</p>
                    <label className="field field--inline">
                      <span className="mono">Guide price · NPR</span>
                      <input
                        type="number"
                        min={1}
                        value={listingPrice}
                        disabled={selectedProject.listing?.status === 'published'}
                        onChange={(event) => setListingPrice(event.target.value)}
                        placeholder="25000"
                      />
                    </label>
                    <p className="mono detail__meta">
                      {selectedProject.listing?.status === 'published'
                        ? 'Live price is locked. Ask an admin to change it.'
                        : 'A guide price is required before the sheet can go to review.'}
                    </p>
                    {selectedProject.listing?.pricingNote || selectedProject.listing?.suggestedPrice ? (
                      <div className="detail__listing-note">
                        <p className="mono detail__label">Admin pricing guidance</p>
                        {selectedProject.listing?.suggestedPrice ? (
                          <p className="mono">Suggested · NPR {selectedProject.listing.suggestedPrice.toLocaleString()}</p>
                        ) : null}
                        {selectedProject.listing?.pricingNote ? (
                          <p className="detail__meta">{selectedProject.listing.pricingNote}</p>
                        ) : null}
                      </div>
                    ) : null}
                    {selectedProject.listing?.status === 'published' ? (
                      <Link className="btn btn--sm" to="/market">View on market</Link>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => {
                          const price = Number(listingPrice);
                          if (!Number.isFinite(price) || price <= 0) return;
                          setListing(selectedProject.id, {
                            ...(selectedProject.listing ?? { price, status: 'pending' }),
                            price,
                            status: 'pending',
                          });
                        }}
                      >
                        {selectedProject.listing?.status === 'pending' ? 'Update guide price' : 'Set guide price'}
                      </button>
                    )}
                  </div>

                  <PublishFlow
                    project={selectedProject}
                    onSubmitted={() => setWavePlan(selectedProject.id)}
                    onCopy={(id) => setSelected(id)}
                  />

                  <div className="detail__actions">
                    <Link
                      className="btn btn--solid btn--sm"
                      to={`/blueprint/${selectedProject.id}`}
                    >
                      Open blueprint
                    </Link>
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => deleteProject(selectedProject.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
                </DistortionWave>
              ) : (
                <div className="empty empty--detail">
                  <p className="mono">Select a plan.</p>
                </div>
              )}
            </aside>
          </div>
        ) : null}

        {tab === 'collaboration' ? (
          <div className="collaboration-grid" aria-label="Shared collaboration plans">
            {collaborationProjects.length === 0 ? (
              <div className="empty">
                <p className="empty__title">No shared collaborations.</p>
                <p className="mono">Plans where someone invites you appear here.</p>
              </div>
            ) : (
              <div className="plan-grid">
                {collaborationProjects.map((project) => (
                  <article key={project.id} className="plan-card collaboration-card">
                    <div className="plan-card__body">
                      <div className="plan-card__row">
                        <h3>{project.name}</h3>
                        <span className={`plan-card__status plan-card__status--${project.status}`}>
                          {lifecycleLabel(lifecycleOf(project))}
                        </span>
                      </div>
                      <p className="mono">Owner · {project.owner}</p>
                      <p className="mono">
                        {project.rooms} room{project.rooms === 1 ? '' : 's'} ·{' '}
                        {project.area ? `${project.area.toFixed(1)} m²` : 'no drawing yet'} · edited {formatDate(project.updatedAt)}
                      </p>
                      <p className="mono plan-card__date">
                        {project.invitedExpiresAt ? `Invitation expires ${formatDate(project.invitedExpiresAt)}` : 'Invitation active'}
                      </p>
                      <div className="detail__actions">
                        <Link className="btn btn--solid btn--sm" to={`/blueprint/${project.id}`}>
                          Open blueprint
                        </Link>
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={() => {
                            if (!user) return;
                            void removePlanInvitee(project.id, user.id);
                          }}
                        >
                          Remove from collaboration
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {tab === 'purchases' ? (
          <div className="studio-purchases">
            <div className="studio-plans__head">
              <p className="mono">
                {purchases.length.toString().padStart(2, '0')} owned plan
                {purchases.length === 1 ? '' : 's'}
              </p>
              <Link className="btn btn--sm" to="/market">
                Browse market
              </Link>
            </div>

            {purchasesState === 'loading' ? (
              <div className="empty">
                <p className="mono">Loading purchases…</p>
              </div>
            ) : null}

            {purchasesState === 'error' ? (
              <div className="empty">
                <p className="empty__title">Purchases could not load.</p>
                <p className="mono">{purchaseError}</p>
              </div>
            ) : null}

            {purchasesState === 'ready' && purchases.length === 0 ? (
              <div className="empty">
                <p className="empty__title">No purchases yet.</p>
                <p className="mono">Plans you buy from the market appear here with the full sheet unlocked.</p>
                <Link className="btn" to="/market">
                  Browse the market
                </Link>
              </div>
            ) : null}

            {purchasesState === 'ready' && purchases.length ? (
              <div className="plan-grid">
                {purchases.map((purchase) => (
                  <article key={purchase.id} className="plan-card">
                    <div className="plan-card__thumb">
                      <BlueprintThumbnail
                        projectId={purchase.projectId}
                        projectName={purchase.name || 'Market plan'}
                      />
                      <span className="plan-card__status plan-card__status--ready">Owned</span>
                    </div>
                    <div className="plan-card__body">
                      <h3>{purchase.name || 'Market plan'}</h3>
                      <p className="mono">By {purchase.owner || 'Kotha designer'}</p>
                      <p className="mono">NPR {(purchase.amountPaisa / 100).toLocaleString()}</p>
                      <p className="mono plan-card__date">
                        {purchase.paidAt ? `Paid ${formatDate(purchase.paidAt)}` : 'Payment recorded'}
                      </p>
                      <div className="detail__actions">
                        <Link className="btn btn--solid btn--sm" to={`/plan/${purchase.projectId}`}>
                          Open sheet
                        </Link>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {tab === 'history' ? (
          <div className="studio-history">
            <div className="studio-history__head">
              <p className="mono">
                {history.length.toString().padStart(2, '0')} entr{history.length === 1 ? 'y' : 'ies'}
              </p>
            </div>

            {history.length === 0 ? (
              <div className="empty">
                <p className="empty__title">No history yet.</p>
                <button type="button" className="btn" onClick={() => setTab('plans')}>
                  Back to plans
                </button>
              </div>
            ) : (
              <ul className="activity-list studio-history__list">
                {history.map((entry) => (
                  <li key={entry.id}>
                    <p className="activity-list__action">{entry.action}</p>
                    <p className="mono">
                      {entry.actor} · {formatDate(entry.at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
