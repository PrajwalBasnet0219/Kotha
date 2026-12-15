import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
} from '../lib/store';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { AccountMenu } from '../components/layout/AccountMenu';
import { LikeButton } from '../components/ui/LikeButton';
import { PublishFlow } from '../components/publish/PublishFlow';
import { DistortionWave } from '../components/libraries/DistortionWave';
import { readDoc } from '../lib/publishing';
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

type PlanBucket = 'draft' | 'in-review' | 'ready';

function planBucket(project: { status: string; listing?: { status?: string } }): PlanBucket {
  if (project.listing?.status === 'published' || project.status === 'ready') return 'ready';
  if (project.status === 'in-review') return 'in-review';
  return 'draft';
}

function planChip(bucket: PlanBucket): string {
  return bucket === 'ready' ? 'Ready' : bucket === 'in-review' ? 'In review' : 'Draft';
}

function planNote(project: { status: string; lifecycle?: string; listing?: { status?: string } }): string {
  if (project.listing?.status === 'published') return 'On the market';
  if (project.status === 'ready') return 'Marked ready';
  if (project.status === 'in-review') return 'Waiting for admin';
  if (project.lifecycle === 'changes-requested' || project.lifecycle === 'rejected') return 'Sent back';
  return 'Not submitted';
}

/** Real sheet facts from the saved drawing: floors + overall mm bounds. */
function planFacts(projectId: string): { floors: number; w: number; h: number } | null {
  const doc = readDoc(projectId);
  if (!doc?.floors?.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const eat = (x: number, y: number) => {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  };
  for (const floor of doc.floors) {
    for (const wall of floor.walls) { eat(wall.a.x, wall.a.y); eat(wall.b.x, wall.b.y); }
    for (const room of floor.rooms) for (const pt of room.points) eat(pt.x, pt.y);
  }
  if (!Number.isFinite(minX)) return null;
  const round10 = (v: number) => Math.round(v / 10) * 10;
  return { floors: doc.floors.length, w: round10(maxX - minX), h: round10(maxY - minY) };
}


export function Studio() {
  const { user } = useAuth();
  const db = useDb();

  const [tab, setTab] = useState<StudioTab>('plans');
  const [selected, setSelected] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const popupRef = useRef<HTMLDivElement>(null);
  const [scrollThumb, setScrollThumb] = useState({ h: 100, t: 0 });
  const updateScrollThumb = () => {
    const el = popupRef.current;
    if (!el || el.scrollHeight <= el.clientHeight) {
      setScrollThumb({ h: 100, t: 0 });
      return;
    }
    setScrollThumb({
      h: (el.clientHeight / el.scrollHeight) * 100,
      t: (el.scrollTop / el.scrollHeight) * 100,
    });
  };
  const [wavePlan, setWavePlan] = useState<string | null>(null);
  const [listingPrice, setListingPrice] = useState('');
  const [purchases, setPurchases] = useState<PlanPurchase[]>([]);
  const [purchasesState, setPurchasesState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [purchaseError, setPurchaseError] = useState('');
  const [planFilter, setPlanFilter] = useState<'all' | PlanBucket>('all');
  const [planQuery, setPlanQuery] = useState('');

  useEffect(() => {
    setWavePlan(null);
  }, [tab]);

  useEffect(() => {
    if (detailOpen) {
      const frame = requestAnimationFrame(updateScrollThumb);
      return () => cancelAnimationFrame(frame);
    }
  }, [detailOpen, selected]);

  useEffect(() => {
    if (!detailOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDetailOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detailOpen]);

  const projects = useMemo(() => {
    if (!user) return [];
    // Studio is personal; all-account plans live on Admin, so filter by owner here.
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

  const planCounts = useMemo(() => {
    const counts = { all: projects.length, draft: 0, 'in-review': 0, ready: 0 };
    for (const project of projects) counts[planBucket(project)] += 1;
    return counts;
  }, [projects]);

  const visibleProjects = useMemo(() => {
    const q = planQuery.trim().toLowerCase();
    return projects.filter(
      (project) =>
        (planFilter === 'all' || planBucket(project) === planFilter) &&
        (!q || project.name.toLowerCase().includes(q)),
    );
  }, [projects, planFilter, planQuery]);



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
    <div className="shell-wrap">
    <div className="shell">
      <aside className="shell__side">
        <Link to="/" className="shell__brand" aria-label="Kotha Studio, back to top">
          <span className="shell__brand-mark">KOTHA</span>
          <span className="shell__brand-sub">Studio · Drafting room</span>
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
            <p className="mono shell__kicker">
              {tab === 'plans' ? 'Sheet 01 — Your plans' : `Workspace · ${roleLabel(user.role)}`}
            </p>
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
          {tab === 'plans' ? (
            <div className="shell__head-actions">
              <button type="button" className="btn btn--solid btn--sm" onClick={createPlan}>
                + New plan
              </button>
            </div>
          ) : null}
        </header>

        {tab === 'plans' ? (
          <div className="studio-grid">
            <div className="studio-plans">
              <div className="studio-ref__bar">
                <div className="studio-ref__filters" role="tablist" aria-label="Filter plans">
                  {(
                    [
                      ['all', 'All', planCounts.all],
                      ['draft', 'Draft', planCounts.draft],
                      ['in-review', 'In review', planCounts['in-review']],
                      ['ready', 'Ready', planCounts.ready],
                    ] as const
                  ).map(([id, label, count]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={planFilter === id}
                      className={`studio-ref__filter ${planFilter === id ? 'is-active' : ''}`}
                      onClick={() => setPlanFilter(id)}
                    >
                      {label} <span className="mono">{count}</span>
                    </button>
                  ))}
                </div>
                <label className="studio-ref__search">
                  <input
                    value={planQuery}
                    onChange={(event) => setPlanQuery(event.target.value)}
                    placeholder="Search plans"
                    aria-label="Search plans"
                  />
                </label>
              </div>

              {projects.length === 0 ? (
                <div className="empty">
                  <p className="empty__title">No plans yet.</p>
                  <button type="button" className="btn" onClick={createPlan}>
                    Open a plan
                  </button>
                </div>
              ) : visibleProjects.length === 0 ? (
                <div className="empty">
                  <p className="empty__title">No plans match.</p>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setPlanFilter('all');
                      setPlanQuery('');
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              ) : (
                <div className="plan-grid">
                  {visibleProjects.map((project) => {
                    const facts = planFacts(project.id);
                    const bucket = planBucket(project);
                    return (
                    <article
                      key={project.id}
                      className={`plan-card ${selected === project.id ? 'is-selected' : ''}`}
                      onClick={() => {
                        setSelected(project.id);
                        setDetailOpen(true);
                        setWavePlan(null);
                      }}
                    >
                      <div className="plan-card__thumb">
                        <BlueprintThumbnail projectId={project.id} projectName={project.name} />
                        <span className={`plan-card__status plan-card__status--${bucket}`}>
                          {planChip(bucket)}
                        </span>
                      </div>
                      <div className="plan-card__body">
                        <h3>{project.name}</h3>
                        <div className="plan-card__cells mono">
                          <span>
                            <small>Floors</small>
                            {facts ? facts.floors : '—'}
                          </span>
                          <span>
                            <small>Rooms</small>
                            {project.rooms}
                          </span>
                          <span>
                            <small>Size · mm</small>
                            {facts ? `${facts.w.toLocaleString()} × ${facts.h.toLocaleString()}` : project.area ? `${project.area.toFixed(1)} m²` : '—'}
                          </span>
                        </div>
                        <div className="plan-card__foot">
                          <span className="plan-card__note">{planNote(project)}</span>
                          <LikeButton
                            projectId={project.id}
                            likes={project.likes}
                            userId={user?.id ?? null}
                          />
                          <Link
                            className="plan-card__open mono"
                            to={`/blueprint/${project.id}`}
                            onClick={(event) => event.stopPropagation()}
                          >
                            Open →
                          </Link>
                        </div>
                      </div>
                    </article>
                    );
                  })}
                </div>
              )}
            </div>

{selectedProject && detailOpen
              ? createPortal(
                  <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="plan-detail-title">
                    <button
                      type="button"
                      className="dialog__scrim"
                      aria-label="Close plan details"
                      onClick={() => setDetailOpen(false)}
                    />
                    <div ref={popupRef} className="dialog__card plan-popup" onScroll={updateScrollThumb}>
                      <div className="plan-popup__track" aria-hidden="true">
                        <div
                          className="plan-popup__thumb"
                          style={{
                            height: `${scrollThumb.h}%`,
                            top: `${scrollThumb.t}%`,
                            opacity: scrollThumb.h >= 100 ? 0 : 1,
                          }}
                        />
                      </div>
                      <div className="google__top">
                        <span className="mono">Plan details</span>
                        <button
                          type="button"
                          className="dialog__close"
                          onClick={() => setDetailOpen(false)}
                          aria-label="Close plan details"
                          autoFocus
                        >
                          ✕
                        </button>
                      </div>
                      <h2 id="plan-detail-title" className="sr-only">
                        {selectedProject.name}
                      </h2>
                      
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
              <div className="detail detail--popup">
                <div className="detail__main">
                  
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
                  <PublishFlow inlineTimeline
                    project={selectedProject}
                    onSubmitted={() => setWavePlan(selectedProject.id)}
                    onCopy={(id) => setSelected(id)}
                  />


                </div>
                <div className="detail__side">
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
                </div>
                </DistortionWave>
              
                    </div>
                  </div>,
                  document.body,
                )
              : null}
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
    </div>
  );
}
