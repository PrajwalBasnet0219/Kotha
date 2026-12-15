import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import { sound } from '../../lib/sound';
import ThoughtLine from '../reactbits/ThoughtLine';
import '../reactbits/ThoughtLine.css';
import {
  formatDate,
  lifecycleLabel,
  lifecycleOf,
  useDb,
  type ProjectRecord,
} from '../../lib/store';
import { wallLength } from '../../blueprint/geometry';
import { scheduleStudioPush } from '../../lib/studioSync';
import {
  copyPublished,
  readDoc,
  ownerSignOff,
  reviewProject,
  revokeShare,
  shareIsLive,
  submitForReview,
  type CheckResult,
} from '../../lib/publishing';

type Props = {
  project: ProjectRecord;
  /** Render the rope timeline inline (inside the plan popup) instead of opening its own dialog. */
  inlineTimeline?: boolean;
  /** Called after a copy is made so the studio can select the new draft. */
  onCopy?: (id: string) => void;
  /** Fires after the automated checks pass and the version is sealed. */
  onSubmitted?: () => void;
};

type Decision = Parameters<typeof reviewProject>[2];

type Trace = {
  label: string;
  doneLabel: string;
  steps: string[];
  working: boolean;
  tone: 'ok' | 'error';
};

const STEPS = ['Draft', 'Checks', 'Sealed', 'Review', 'Published'] as const;

const DECISION_COPY: Record<Decision, { label: string; done: string }> = {
  approve: { label: 'Reviewing the sealed plan', done: 'Approved — ready to publish' },
  changes: { label: 'Reviewing the sealed plan', done: 'Changes requested' },
  reject: { label: 'Reviewing the sealed plan', done: 'Rejected' },
  publish: { label: 'Publishing to the market', done: 'Live on the market' },
  unpublish: { label: 'Updating the market listing', done: 'Removed from the market' },
  supersede: { label: 'Superseding the version', done: 'Version superseded' },
};

/** One paint so a real operation has a moment to show before it finishes. */
const nextFrame = () =>
  new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });

function stepIndex(project: ProjectRecord): number {
  const state = lifecycleOf(project);
  if (state === 'published') return 4;
  if (state === 'approved') return 3;
  if (state === 'submitted' || state === 'in-review') return 2;
  if (state === 'changes-requested' || state === 'rejected') return 1;
  return 0;
}

/** Publishing flow stuff. */
export function PublishFlow({ project, onCopy, onSubmitted, inlineTimeline = false }: Props) {
  const { user } = useAuth();
  const db = useDb();
  const [checks, setChecks] = useState<CheckResult | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [trace, setTrace] = useState<Trace | null>(null);
  const [timelineOpen, setTimelineOpen] = useState(false);

  useEffect(() => {
    setChecks(null);
    setMessage(null);
    setTrace(null);
    setNote('');
    setTimelineOpen(false);
  }, [project.id]);

  // Open the rope timeline whenever a real operation starts reporting.
  useEffect(() => {
    if (trace && !inlineTimeline) setTimelineOpen(true);
  }, [trace, inlineTimeline]);

  useEffect(() => {
    if (!timelineOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTimelineOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [timelineOpen]);

  const navigate = useNavigate();

  const fixInfo = useMemo(() => {
    if (!checks || checks.ok) return null;
    const saved = readDoc(project.id);
    if (!saved) return null;
    let orphans = 0;
    let locate: { floorId: string; ids: string[] } | null = null;
    for (const floor of saved.floors) {
      const wallIds = new Set(floor.walls.map((w) => w.id));
      orphans += floor.openings.filter((o) => !wallIds.has(o.wallId)).length;
      if (!locate) {
        const ids: string[] = [];
        for (const wall of floor.walls) if (wallLength(wall) < 300) ids.push(wall.id);
        for (const opening of floor.openings) {
          const wall = floor.walls.find((w) => w.id === opening.wallId);
          if (wall && (opening.width < 300 || opening.width > wallLength(wall))) ids.push(opening.id);
        }
        for (const room of floor.rooms) if (room.points.length < 3) ids.push(room.id);
        if (ids.length) locate = { floorId: floor.id, ids };
      }
    }
    return { orphans, locate };
  }, [checks, project.id]);

  const removeOrphans = () => {
    const saved = readDoc(project.id);
    if (!saved) return;
    const cleaned = {
      ...saved,
      floors: saved.floors.map((f) => ({
        ...f,
        openings: f.openings.filter((o) => f.walls.some((w) => w.id === o.wallId)),
      })),
    };
    window.localStorage.setItem(`kotha:blueprint:${project.id}`, JSON.stringify(cleaned));
    window.dispatchEvent(new CustomEvent('kotha:blueprint-changed'));
    scheduleStudioPush();
    setChecks(null);
    setTrace(null);
    sound.success();
    setMessage('Orphan openings removed. Submit again.');
  };

  if (!user) return null;
  const state = lifecycleOf(project);
  const isOwner = project.ownerId === user.id;
  const isAdmin = user.role === 'admin';
  const latest = project.reviews?.[0];
  const share = project.share;
  const shareLive = shareIsLive(project);
  const canSubmit = ['draft', 'changes-requested', 'rejected', 'unpublished', 'superseded'].includes(state);
  const canReview = ['submitted', 'in-review'].includes(state);

  const submit = async () => {
    setBusy(true);
    setMessage(null);
    sound.processing();
    const label = 'Checking and sealing the plan';
    const doneLabel = 'Sealed and queued for admin review';
    const steps: string[] = [];
    const push = (step: string) => {
      steps.push(step);
      setTrace({ label, doneLabel, steps: [...steps], working: true, tone: 'ok' });
    };
    setTrace({ label, doneLabel, steps: [], working: true, tone: 'ok' });
    await nextFrame();
    const result = await submitForReview(project, user.name, db.projects, push);
    setChecks(result);
    setBusy(false);
    if (result.ok) {
      sound.success();
      setMessage('Checks passed. The version is sealed and queued for review.');
      setTrace({ label, doneLabel, steps: [...steps], working: false, tone: 'ok' });
      onSubmitted?.();
    } else {
      sound.error();
      setMessage('Fix the listed items, then submit again.');
      setTrace({
        label,
        doneLabel: 'Checks stopped — fix the items below',
        steps: [...steps, `Stopped: ${result.issues[0] ?? 'a check did not pass'}`],
        working: false,
        tone: 'error',
      });
    }
  };

  const decide = async (decision: Decision) => {
    if (busy) return;
    const copy = DECISION_COPY[decision];
    setBusy(true);
    setMessage(null);
    sound.processing();
    const steps: string[] = [];
    const push = (step: string) => {
      steps.push(step);
      setTrace({ label: copy.label, doneLabel: copy.done, steps: [...steps], working: true, tone: 'ok' });
    };
    setTrace({ label: copy.label, doneLabel: copy.done, steps: [], working: true, tone: 'ok' });
    await nextFrame();
    const result = reviewProject(project, user.name, decision, note.trim() || undefined, push);
    setBusy(false);
    if (result.ok) {
      sound.success();
      setMessage('Recorded in the review log.');
      setNote('');
      setTrace({ label: copy.label, doneLabel: copy.done, steps: [...steps], working: false, tone: 'ok' });
    } else {
      sound.error();
      const error = result.error ?? 'That action is not allowed.';
      setMessage(error);
      setTrace({
        label: copy.label,
        doneLabel: 'Review action stopped',
        steps: [...steps, `Stopped: ${error}`],
        working: false,
        tone: 'error',
      });
    }
  };

  const signOff = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    sound.processing();
    const label = 'Recording owner sign-off';
    const doneLabel = 'Signed off — ready to publish';
    const steps: string[] = [];
    const push = (step: string) => {
      steps.push(step);
      setTrace({ label, doneLabel, steps: [...steps], working: true, tone: 'ok' });
    };
    setTrace({ label, doneLabel, steps: [], working: true, tone: 'ok' });
    await nextFrame();
    const result = ownerSignOff(project, user.name, note.trim() || undefined, push);
    setBusy(false);
    if (result.ok) {
      sound.success();
      setMessage('Owner sign-off recorded.');
      setNote('');
      setTrace({ label, doneLabel, steps: [...steps], working: false, tone: 'ok' });
    } else {
      sound.error();
      const error = result.error ?? 'That action is not allowed.';
      setMessage(error);
      setTrace({
        label,
        doneLabel: 'Sign-off stopped',
        steps: [...steps, `Stopped: ${error}`],
        working: false,
        tone: 'error',
      });
    }
  };

  return (
    <section className="publish-flow" aria-label="Publishing flow">
      <header className="publish-flow__head">
        <div>
          <p className="mono publish-flow__kicker">Publishing flow</p>
          <h3 className="publish-flow__state">{lifecycleLabel(state)}</h3>
        </div>
        {project.escalated && state !== 'published' ? (
          <span className="publish-flow__flag mono">Owner sign-off</span>
        ) : null}
      </header>

      {inlineTimeline ? (
        <>
          <RopeTimeline
            current={timelineCurrent(trace, project)}
            error={Boolean(trace && !trace.working && trace.tone === 'error')}
          />
          {trace ? (
            <div className="publish-timeline__trace">
              <p className="mono">{trace.working ? trace.label : trace.doneLabel}</p>
              {trace.steps.map((step) => (
                <p key={step} className="mono publish-timeline__step">
                  · {step}
                </p>
              ))}
            </div>
          ) : null}
        </>
      ) : (
      <>
      <div className="publish-flow__timeline-row">
        <p className="mono publish-flow__timeline-state">
          Step {stepIndex(project) + 1} of {STEPS.length} · {STEPS[stepIndex(project)]}
        </p>
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => setTimelineOpen(true)}
          aria-haspopup="dialog"
        >
          View timeline →
        </button>
      </div>

      {timelineOpen
        ? createPortal(
            <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="publish-timeline-title">
              <button type="button" className="dialog__scrim" aria-label="Close timeline" onClick={() => setTimelineOpen(false)} />
              <div className="dialog__card publish-timeline">
                <div className="google__top">
                  <span className="mono">Publishing timeline</span>
                  <button type="button" className="dialog__close" onClick={() => setTimelineOpen(false)} aria-label="Close" autoFocus>
                    ✕
                  </button>
                </div>
                <h2 id="publish-timeline-title" className="publish-timeline__title">
                  {lifecycleLabel(state)}
                </h2>
                <RopeTimeline
                  current={timelineCurrent(trace, project)}
                  error={Boolean(trace && !trace.working && trace.tone === 'error')}
                />
                {trace ? (
                  <div className="publish-timeline__trace">
                    <p className="mono">{trace.working ? trace.label : trace.doneLabel}</p>
                    {trace.steps.map((step) => (
                      <p key={step} className="mono publish-timeline__step">
                        · {step}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="mono publish-timeline__hint">
                    Submit the plan for review and each stage lights up here as it happens.
                  </p>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
      </>
      )}

      {trace && !inlineTimeline ? (
        <ThoughtLine
          label={trace.label}
          doneLabel={trace.doneLabel}
          glyph="dot"
          steps={trace.steps}
          working={trace.working}
          collapsible={false}
          collapseOnSettle={false}
          showTimer={false}
          settleAfter={0}
          fontSize={11}
          className={`publish-flow__trace${trace.tone === 'error' ? ' is-error' : ''}`}
        />
      ) : null}

      {project.seal ? (
        <p className="publish-flow__seal mono">
          Sealed v{project.seal.version} · {project.seal.hash.slice(0, 12)}… · {formatDate(project.seal.at)}
        </p>
      ) : null}

      {latest ? (
        <p className="publish-flow__last mono">
          {latest.actor} · {latest.action}
          {latest.note ? ` — ${latest.note}` : ''}
        </p>
      ) : null}

      {project.listing ? (
        <p className="mono publish-flow__price">
          Guide price · NPR {Number(project.listing.price ?? 0).toLocaleString()}
          {project.listing.suggestedPrice
            ? ` · admin suggests NPR ${Number(project.listing.suggestedPrice).toLocaleString()}`
            : ''}
        </p>
      ) : null}

      {checks ? (
        <div className={`publish-flow__checks ${checks.ok ? 'is-ok' : 'is-error'}`}>
          <p className="mono">
            {checks.ok
              ? `${checks.rooms} rooms · ${checks.area.toFixed(2)} m² · checks passed`
              : 'Checks failed'}
          </p>
          {checks.issues.map((issue) => (
            <p key={issue} className="mono">
              · {issue}
            </p>
          ))}
          {checks.warnings.map((warning) => (
            <p key={warning} className="mono publish-flow__warn">
              ! {warning}
            </p>
          ))}
          {!checks.ok && fixInfo ? (
            <div className="publish-flow__fixes">
              {fixInfo.orphans ? (
                <button type="button" className="btn btn--sm" onClick={removeOrphans}>
                  Remove {fixInfo.orphans} orphan opening{fixInfo.orphans === 1 ? '' : 's'}
                </button>
              ) : null}
              {fixInfo.locate ? (
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() =>
                    navigate(`/blueprint/${project.id}?floor=${fixInfo.locate!.floorId}&error=${fixInfo.locate!.ids.join('+')}`)
                  }
                >
                  Show in editor
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {canSubmit ? (
        <div className="publish-flow__actions">
          {isOwner && !(Number(project.listing?.price ?? 0) > 0) ? (
            <p className="mono publish-flow__warn">Set a guide price above before submitting for review.</p>
          ) : null}
          {isOwner && (project.listing?.pricingNote || project.listing?.suggestedPrice) ? (
            <div className="publish-flow__checks is-ok">
              <p className="mono">Admin pricing guidance</p>
              {project.listing?.suggestedPrice ? (
                <p className="mono">Suggested · NPR {project.listing.suggestedPrice.toLocaleString()}</p>
              ) : null}
              {project.listing?.pricingNote ? <p className="mono">· {project.listing.pricingNote}</p> : null}
            </div>
          ) : null}
          <button type="button" className="btn btn--solid btn--sm" onClick={() => void submit()} disabled={busy}>
            {busy ? 'Running checks…' : state === 'draft' ? 'Submit for review' : 'Fix and resubmit'}
          </button>
          {state === 'changes-requested' || state === 'rejected' ? (
            <p className="mono publish-flow__hint">
              Edit the sheet, then resubmit. A new version replaces the old seal.
            </p>
          ) : null}
        </div>
      ) : null}

      {canReview ? (
        <div className="publish-flow__review">
          {isAdmin && !isOwner ? (
            <>
              <label className="field">
                <span className="mono">Reviewer note</span>
                <textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
              </label>
              <div className="publish-flow__row">
                <button
                  type="button"
                  className="btn btn--solid btn--sm"
                  onClick={() => void decide('approve')}
                  disabled={busy}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => void decide('changes')}
                  disabled={busy}
                >
                  Request changes
                </button>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => void decide('reject')}
                  disabled={busy}
                >
                  Reject
                </button>
              </div>
            </>
          ) : isAdmin && !isOwner && project.escalated ? (
            <>
              <label className="field">
                <span className="mono">Owner sign-off</span>
                <textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
              </label>
              <button
                type="button"
                className="btn btn--solid btn--sm"
                onClick={() => void signOff()}
                disabled={busy}
              >
                Sign off this version
              </button>
            </>
          ) : (
            <p className="mono publish-flow__hint">
              {project.escalated
                ? 'Escalated to the studio owner for final sign-off.'
                : 'With the admin reviewer. You will be notified when it is decided.'}
            </p>
          )}
        </div>
      ) : null}

      {state === 'approved' ? (
        <div className="publish-flow__actions">
          {isAdmin ? (
            <button
              type="button"
              className="btn btn--solid btn--sm"
              onClick={() => void decide('publish')}
              disabled={busy}
            >
              Publish to the library
            </button>
          ) : (
            <p className="mono publish-flow__hint">Approved. The studio will publish it.</p>
          )}
        </div>
      ) : null}

      {state === 'published' ? (
        <div className="publish-flow__actions">
          <p className="mono publish-flow__hint">
            Live in the library · {project.publishedAt ? formatDate(project.publishedAt) : formatDate(project.updatedAt)}.
            Changes create a new version.
          </p>
          {isAdmin || isOwner ? (
            <div className="publish-flow__row">
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => void decide('unpublish')}
                disabled={busy}
              >
                Unpublish
              </button>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => void decide('supersede')}
                disabled={busy}
              >
                Supersede
              </button>
            </div>
          ) : project.preview === false ? (
            <button
              type="button"
              className="btn btn--solid btn--sm"
              onClick={() => {
                const id = copyPublished(project, user.name, user.id);
                onCopy?.(id);
              }}
            >
              Use as copy · credit {project.owner}
            </button>
          ) : (
            <p className="mono publish-flow__hint">
              Purchase this plan from the <Link to="/market">market</Link> to view the full sheet.
            </p>
          )}
        </div>
      ) : null}

      {share && shareLive ? (
        <div className="publish-flow__share">
          <p className="mono publish-flow__label">Read-only share link</p>
          <div className="publish-flow__row">
            <input
              readOnly
              className="publish-flow__link"
              value={`${window.location.origin}/plan/${project.id}?share=${share.token}`}
              onFocus={(event) => event.currentTarget.select()}
            />
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => {
                void revokeShare(project);
              }}
            >
              Revoke
            </button>
          </div>
          <p className="mono publish-flow__hint">
            Expires {formatDate(share.expiresAt)} · view only · revocable at any time.
          </p>
        </div>
      ) : null}

      {message ? (
        <p className="publish-flow__message mono" role="status">
          {message}
        </p>
      ) : null}

      {project.reviews?.length ? (
        <details className="publish-flow__log">
          <summary className="mono">Audit log · {project.reviews.length} entries</summary>
          <ul>
            {project.reviews.slice(0, 8).map((entry) => (
              <li key={entry.id}>
                <span>{entry.action}</span>
                <span className="mono">
                  {entry.actor} · {formatDate(entry.at)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function timelineCurrent(trace: Trace | null, project: ProjectRecord): number {
  if (trace?.working) {
    if (trace.label.startsWith('Checking')) return 1;
    if (trace.label.startsWith('Publishing')) return 4;
    return 3;
  }
  return stepIndex(project);
}

/** Lifecycle stages hung along a sagging rope that sways gently. */
function RopeTimeline({ current, error }: { current: number; error: boolean }) {
  const P0 = { x: 58, y: 34 };
  const C = { x: 320, y: 104 };
  const P2 = { x: 582, y: 34 };
  const point = (t: number) => {
    const u = 1 - t;
    return {
      x: u * u * P0.x + 2 * u * t * C.x + t * t * P2.x,
      y: u * u * P0.y + 2 * u * t * C.y + t * t * P2.y,
    };
  };
  return (
    <svg className="rope-timeline" viewBox="0 0 640 150" role="img" aria-label={`Publishing stages: ${STEPS.join(', ')}`}>
      <g className="rope-sway" key={current}>
        <path
          d={`M ${P0.x} ${P0.y} Q ${C.x} ${C.y} ${P2.x} ${P2.y}`}
          fill="none"
          stroke="var(--ink-55)"
          strokeWidth="2.5"
          strokeDasharray="1 7"
          strokeLinecap="round"
        />
        <path
          className="rope-progress"
          d={`M ${P0.x} ${P0.y} Q ${C.x} ${C.y} ${P2.x} ${P2.y}`}
          fill="none"
          stroke="var(--ink)"
          strokeWidth="2.5"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={100}
          strokeDashoffset={100 - (current / (STEPS.length - 1)) * 100}
        />
        {STEPS.map((step, index) => {
          const p = point(index / (STEPS.length - 1));
          const done = index < current;
          const isCurrent = index === current;
          return (
            <g
              key={`${step}-${done ? 'done' : isCurrent ? 'current' : 'todo'}`}
              className={`rope-node${done ? ' is-done' : ''}${isCurrent ? ' is-current' : ''}${isCurrent && error ? ' is-error' : ''}`}
            >
              <line x1={p.x} y1={p.y - 16} x2={p.x} y2={p.y - 2} stroke="var(--ink-38)" strokeWidth="2" />
              {isCurrent ? <circle className="rope-node__halo" cx={p.x} cy={p.y} r="16" /> : null}
              <circle className="rope-node__dot" cx={p.x} cy={p.y} r="11" />
              <text className="rope-node__glyph" x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central">
                {done ? '✓' : index + 1}
              </text>
              <text className="rope-node__label" x={p.x} y={p.y + 34} textAnchor="middle">
                {step}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
