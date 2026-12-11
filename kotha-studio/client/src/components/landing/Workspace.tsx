import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CraftText } from '../motion/CraftText';
import { Reveal } from '../motion/Reveal';
import { useStageDrift } from '../../lib/scrollFx';

type Tab = 'plans' | 'collaboration' | 'history';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'plans', label: 'Plans' },
  { id: 'collaboration', label: 'Collaboration' },
  { id: 'history', label: 'History' },
];

/** The real lifecycle written by the publishing functions, in order. */
const LIFECYCLE = [
  {
    key: 'draft',
    label: 'Draft',
    note: 'Private by default. Name the plan, set a guide price, keep drawing.',
  },
  {
    key: 'in-review',
    label: 'In review',
    note: 'Checks run, the geometry is fingerprinted and sealed, then an admin reviews it.',
  },
  {
    key: 'approved',
    label: 'Approved',
    note: 'The sealed version is signed off. A guide price above zero unlocks publishing.',
  },
  {
    key: 'published',
    label: 'Published',
    note: 'Live in the market with its real sheet and preview; buyers can purchase a copy.',
  },
];

const COLLAB = [
  ['Invite by email', 'Only an existing account you invite can join the room.'],
  ['Live room', 'Cursors, presence and edits sync from the same saved blueprint.'],
  ['Role tools', 'Designers get structural tools; clients get sketch, notes, furniture and measure.'],
  ['Read-only links', 'Share links expire and can be revoked without unpublishing the plan.'],
];

const HISTORY = [
  ['Submitted', 'a sealed plan entered admin review'],
  ['Approved', 'the reviewer signed off the version'],
  ['Published', 'the listing went live in the market'],
  ['Changes requested', 'the plan returned to the owner as a draft'],
];

/**
 * Workspace is the part of the product that owns a plan after it is drawn:
 * the studio tabs, the publishing lifecycle and the audit trail. It mirrors
 * what the signed-in Studio page actually exposes rather than a marketing
 * dashboard with invented projects.
 */
export function Workspace() {
  const boardRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>('plans');

  useStageDrift(boardRef, { from: 26, to: -18, rotateFrom: 0.36 });

  return (
    <section id="workspace" className="feature feature--workspace">
      <div className="feature__inner feature__inner--workspace">
        <Reveal className="feature__copy">
          <p className="kicker">
            <span className="kicker__num">03</span>
            The workspace
          </p>

          <CraftText as="h2" text="One account owns the whole story." className="feature__title blueprint-type" />

          <p className="feature__lede">
            Plans, collaboration and history live in the same workspace. Every state is written by
            a real action, from the first wall to a published market sheet.
          </p>

          <ul className="spec-list">
            <li>
              <span className="mono">Plans</span>
              <span>Draft, review, approved and published</span>
            </li>
            <li>
              <span className="mono">Publish</span>
              <span>Automated checks, seal, human review</span>
            </li>
            <li>
              <span className="mono">History</span>
              <span>Every submit, decision and listing</span>
            </li>
          </ul>

          <div className="feature__actions">
            <Link to="/studio" className="btn btn--solid btn--sm">
              Open the workspace
            </Link>
            <Link to="/market" className="btn btn--sm">
              See the market
            </Link>
          </div>

          <p className="feature__note">
            Nothing is public until it is approved and published. The market only shows real
            published sheets.
          </p>
        </Reveal>

        <div className="feature__stage workspace" ref={boardRef}>
          <div className="workspace__shell" aria-hidden="true">
            <span className="workspace__brand">Kotha Studio</span>
            <span className="workspace__tag mono">Workspace · designer</span>
          </div>

          <div className="workspace__tabs" role="tablist" aria-label="Workspace sections">
            {TABS.map((entry, index) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={tab === entry.id}
                className={tab === entry.id ? 'is-active' : ''}
                onClick={() => setTab(entry.id)}
              >
                <span className="mono">{String(index + 1).padStart(2, '0')}</span>
                {entry.label}
              </button>
            ))}
          </div>

          <div className="workspace__body" role="tabpanel">
            {tab === 'plans' ? (
              <>
                <div className="workspace__head">
                  <p className="mono">Plans · lifecycle</p>
                  <span className="mono workspace__count">Private → market</span>
                </div>
                <ol className="workspace__rail">
                  {LIFECYCLE.map((step, index) => (
                    <li key={step.key}>
                      <span className="workspace__dot" />
                      {index < LIFECYCLE.length - 1 ? <span className="workspace__line" /> : null}
                      <div>
                        <p className="workspace__state">{step.label}</p>
                        <p className="workspace__note">{step.note}</p>
                      </div>
                    </li>
                  ))}
                </ol>
                <div className="workspace__strip mono">
                  <span>Guide price required</span>
                  <span>Seal v1 · SHA-256</span>
                  <span>Admin review</span>
                </div>
              </>
            ) : null}

            {tab === 'collaboration' ? (
              <>
                <div className="workspace__head">
                  <p className="mono">Collaboration · shared rooms</p>
                  <span className="mono workspace__count">Invite only</span>
                </div>
                <ul className="workspace__list">
                  {COLLAB.map(([title, note]) => (
                    <li key={title}>
                      <span className="workspace__list-title">{title}</span>
                      <span className="workspace__list-note">{note}</span>
                    </li>
                  ))}
                </ul>
                <p className="workspace__hint mono">
                  A plan where someone invites you appears in your Collaboration tab.
                </p>
              </>
            ) : null}

            {tab === 'history' ? (
              <>
                <div className="workspace__head">
                  <p className="mono">History · audit trail</p>
                  <span className="mono workspace__count">Written, not animated</span>
                </div>
                <ul className="workspace__log">
                  {HISTORY.map(([action, note]) => (
                    <li key={action}>
                      <span className="workspace__log-mark mono" />
                      <span className="workspace__log-action">{action}</span>
                      <span className="workspace__log-note">{note}</span>
                    </li>
                  ))}
                </ul>
                <p className="workspace__hint mono">
                  The same entries appear in the plan&apos;s review log.
                </p>
              </>
            ) : null}
          </div>

          <div className="workspace__foot mono">
            <span>MongoDB-backed account</span>
            <span>Stored on the studio server</span>
          </div>
        </div>
      </div>
    </section>
  );
}
