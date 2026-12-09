import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { formatDate, useDb } from '../lib/store';
import { readBlueprintDocument } from '../blueprint/useBlueprint';
import { fetchSharedPlan } from '../lib/studioSync';
import { startPlanPurchase } from '../lib/market';
import { copyPublished } from '../lib/publishing';
import { PlanCanvas, type Selection } from '../components/blueprint/PlanCanvas';
import { Scene3D } from '../components/blueprint/Scene3D';
import '../styles/blueprint.css';
import '../styles/shared-plan.css';

/**
 * A read-only sheet opened from a signed share link or from the market.
 * Nothing here writes to the plan: the canvas keeps pan/zoom, editing is a no-op.
 */
export function SharedPlan() {
  const { projectId } = useParams<{ projectId: string }>();
  const [searchParams] = useSearchParams();
  const db = useDb();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const project = db.projects.find((entry) => entry.id === projectId) ?? null;
  const token = searchParams.get('share');
  const share = project?.share;

  const [floorId, setFloorId] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [remoteLoading, setRemoteLoading] = useState(true);
  const [remoteError, setRemoteError] = useState('');
  const [serverAccess, setServerAccess] = useState(false);
  const [access, setAccess] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [buying, setBuying] = useState(false);
  const [buyError, setBuyError] = useState('');
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');

  const shareValid = Boolean(
    token && share && share.token === token && !share.revoked && new Date(share.expiresAt).getTime() > Date.now(),
  );
  const onMarket = project?.listing?.status === 'published';
  const allowed = Boolean(project && (shareValid || onMarket || serverAccess));

  const saved = useMemo(() => {
    void revision;
    if (!project) return null;
    try {
      if (!window.localStorage.getItem(`kotha:blueprint:${project.id}`)) return null;
    } catch {
      return null;
    }
    return readBlueprintDocument(project.id, project.name);
  }, [project, revision]);

  const floor = saved ? saved.floors.find((entry) => entry.id === floorId) ?? saved.floors[0] : null;

  useEffect(() => {
    let alive = true;
    if (!projectId) return;
    setRemoteLoading(true);
    setRemoteError('');
    setServerAccess(false);
    setAccess(null);
    void fetchSharedPlan(projectId, token).then((result) => {
      if (!alive) return;
      if (result.ok && (result.access === 'collaborator' || result.access === 'owner')) {
        // An emailed invitation (or your own plan) opens the editor, not the read-only sheet.
        navigate(`/blueprint/${projectId}`, { replace: true });
        return;
      }
      if (!result.ok && result.status === 403 && !user) {
        // The invite email link: sign in with the invited address, then come back here.
        navigate('/signin', { replace: true, state: { from: location.pathname } });
        return;
      }
      if (result.ok) {
        setServerAccess(true);
        setAccess(result.access ?? null);
        setRevision((value) => value + 1);
      } else {
        // Revoke cached client-side affordances when the server refuses.
        setAccess(null);
        setServerAccess(false);
        setRemoteError(result.error);
      }
      setRemoteLoading(false);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, token, user?.id]);

  const frame = (content: React.ReactNode) => (
    <div className="sp-shell">
      <header className="sp-top">
        <Link to="/" className="brand">
          <span className="brand__word">Kotha Studio</span>
        </Link>
      </header>
      <div className="sp-empty">{content}</div>
    </div>
  );

  if (!project) {
    return frame(
      <>
        <p className="mono sp-empty__kicker">Shared sheet</p>
        <h1 className="sp-empty__title">{remoteLoading ? 'Checking the shared sheet…' : 'This shared sheet could not open.'}</h1>
        <p className="sp-empty__lede">
          {remoteLoading ? 'Fetching the drawing from the shared studio server.' : remoteError || 'Ask the owner for a fresh link, or browse approved market plans.'}
        </p>
        {!remoteLoading ? (
          <Link className="btn btn--solid" to="/market">Browse the market</Link>
        ) : null}
      </>,
    );
  }

  if (!allowed) {
    return frame(
      <>
        <p className="mono sp-empty__kicker">Shared sheet</p>
        <h1 className="sp-empty__title">{remoteLoading ? 'Checking access…' : 'This link has expired.'}</h1>
        <p className="sp-empty__lede">
          {remoteLoading
            ? 'Checking the shared studio server for your access.'
            : remoteError || 'Share links last seven days and can be revoked at any time. Ask the owner for a new one, or open the plan from your studio.'}
        </p>
        {!remoteLoading ? <Link className="btn btn--solid" to="/studio">Back to the studio</Link> : null}
      </>,
    );
  }

  return (
    <div className="sp-shell">
      <header className="sp-top">
        <Link to="/" className="brand">
          <svg className="brand__mark" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 12C9.4 8.8 7.5 7.6 5.7 8.4c-1.9 1-1.9 3.1 0 4.1 1.8.9 3.7-.3 6.3-3.4 2.6-3.1 4.5-4.3 6.3-3.4 1.9 1 1.9 3.1 0 4.1-1.8.9-3.7-.3-6.3-3.4Z" />
          </svg>
          <span className="brand__word">Kotha Studio</span>
        </Link>
        <div className="sp-top__meta">
          <p className="mono sp-top__tag">{onMarket ? 'Market plan' : 'Shared sheet'} · read only</p>
          <p className="mono sp-top__sub">
            By {project.owner} · {project.rooms} room{project.rooms === 1 ? '' : 's'} · {project.area.toFixed(1)} m²
            {shareValid && share ? ` · link expires ${formatDate(share.expiresAt)}` : ''}
          </p>
        </div>
        <div className="sp-top__actions">
          {onMarket ? <Link className="btn btn--sm" to="/market">All market plans</Link> : null}
          {onMarket && access === 'purchased' && user && user.id !== project.ownerId ? (
            <button
              type="button"
              className="btn btn--solid btn--sm"
              onClick={() => {
                const id = copyPublished(project, user.name, user.id);
                navigate(`/blueprint/${id}`);
              }}
            >
              Copy sheet
            </button>
          ) : null}
          <Link className="btn btn--sm" to="/">Close sheet</Link>
        </div>
      </header>

      <div className="sp-title">
        <h1>{project.name}</h1>
        {floor ? (
          <div className="sp-view-toggle" role="group" aria-label="Plan view">
            <button
              type="button"
              className={viewMode === '2d' ? 'is-active' : ''}
              aria-pressed={viewMode === '2d'}
              onClick={() => setViewMode('2d')}
            >
              2D Plan
            </button>
            <button
              type="button"
              className={viewMode === '3d' ? 'is-active' : ''}
              aria-pressed={viewMode === '3d'}
              onClick={() => setViewMode('3d')}
            >
              3D Plan
            </button>
          </div>
        ) : null}
        {project.preview ? (
          <div className="sp-locked">
            <p className="mono sp-locked__kicker">Preview · full sheet locked</p>
            <p className="sp-locked__lede">
              Buy this plan for <strong>NPR {project.listing?.price.toLocaleString()}</strong> to unlock the full
              drawing, furniture and room details in your studio.
            </p>
            {buyError ? <p className="mono sp-locked__error">{buyError}</p> : null}
            {user ? (
              <button
                type="button"
                className="btn btn--solid btn--sm"
                disabled={buying}
                onClick={() => {
                  setBuyError('');
                  setBuying(true);
                  void startPlanPurchase(project.id).then((result) => {
                    setBuying(false);
                    if (!result.ok) {
                      setBuyError(result.error);
                      return;
                    }
                    if (result.data.alreadyOwned) {
                      window.location.reload();
                      return;
                    }
                    if (result.data.paymentUrl) window.location.assign(result.data.paymentUrl);
                    else setBuyError('The payment could not be started.');
                  });
                }}
              >
                {buying ? 'Opening Khalti…' : `Buy securely · NPR ${project.listing?.price.toLocaleString()}`}
              </button>
            ) : (
              <Link className="btn btn--solid btn--sm" to="/signin" state={{ from: `/plan/${project.id}` }}>
                Sign in to buy this plan
              </Link>
            )}
          </div>
        ) : null}
        {saved && saved.floors.length > 1 ? (
          <div className="sp-floors" role="tablist" aria-label="Floors">
            {saved.floors.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={entry.id === floor?.id}
                className={`sp-floor mono ${entry.id === floor?.id ? 'is-active' : ''}`}
                onClick={() => setFloorId(entry.id)}
              >
                {entry.name}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="sp-canvas">
        {floor ? (
          viewMode === '3d' ? (
            <div className="sp-scene">
              <Scene3D
                floor={floor}
                floors={saved?.floors ?? []}
                stacked={false}
                wallHeight={saved?.wallHeight ?? 2800}
                ghostOpacity={saved?.ghostOpacity ?? 0.16}
                selectedId={null}
                onSelect={() => undefined}
                onMoveFurniture={() => undefined}
                onMoveOpening={() => undefined}
                renderMode="technical"
              />
            </div>
          ) : (
            <PlanCanvas
              floor={floor}
              underlays={[]}
              tool="select"
              selected={selection}
              layers={{ grid: true, walls: true, openings: true, rooms: true, furniture: true, dimensions: true, clearances: false }}
              activeProduct={null}
              onSelect={setSelection}
              onHighlight={() => undefined}
              onChange={() => undefined}
              onStatus={() => undefined}
            />
          )
        ) : (
          <div className="sp-empty">
            <h2 className="sp-empty__title">No drawing saved yet.</h2>
            <p className="sp-empty__lede">The plan exists, but the owner has not drawn its sheet.</p>
          </div>
        )}
      </div>
    </div>
  );
}
