import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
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
import {
  copyPublished,
  ownerSignOff,
  reviewProject,
  revokeShare,
  shareIsLive,
  submitForReview,
  type CheckResult,
} from '../../lib/publishing';

type Props = {
  project: ProjectRecord;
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

/**
 * The publishing flow from the studio's flow map: private draft, automated
 * checks, sealed version, human review, owner sign-off when escalated, and a
 * published plan in the library. Every action is written to the review log.
 *
 * The ThoughtLine is driven by those real operations — it reports each step
 * only after the check, seal, approval or listing write actually happened.
 */
export function PublishFlow({ project, onCopy, onSubmitted }: Props) {
  const { user } = useAuth();
  const db = useDb();
  const [checks, setChecks] = useState<CheckResult | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [trace, setTrace] = useState<Trace | null>(null);

  useEffect(() => {
    setChecks(null);
    setMessage(null);
    setTrace(null);
    setNote('');
  }, [project.id]);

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

      <ol className="publish-flow__steps" aria-label="Lifecycle">
        {STEPS.map((step, index) => {
          const at = stepIndex(project);
          return (
            <li
              key={step}
              className={`${index < at ? 'is-done' : ''} ${index === at ? 'is-current' : ''}`}
            >
              <span>{String(index + 1).padStart(2, '0')}</span>
              <strong>{step}</strong>
            </li>
          );
        })}
      </ol>

      {trace ? (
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
