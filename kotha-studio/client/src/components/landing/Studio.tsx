import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CraftText } from '../motion/CraftText';
import { Reveal } from '../motion/Reveal';
import { useStageDrift } from '../../lib/scrollFx';
import { MiniPlan } from './MiniPlan';

type Role = 'designer' | 'client';

/** The same split the blueprint editor uses for invited accounts. */
const TOOLS: Record<Role, string[]> = {
  designer: ['Wall', 'Room', 'Stair', 'Balcony', 'Door', 'Window', 'Furniture', 'Dimension', 'Note', 'Measure'],
  client: ['Select', 'Hand', 'Sketch', 'Eraser', 'Human', 'Furniture', 'Note', 'Measure'],
};

export function Studio() {
  const boardRef = useRef<HTMLDivElement>(null);
  const [role, setRole] = useState<Role>('designer');

  useStageDrift(boardRef, { from: 32, to: -20, rotateFrom: 0.55 });

  return (
    <section id="studio" className="feature feature--studio">
      <div className="feature__inner feature__inner--studio">
        <div className="feature__stage studio">
          <div className="studio__board" ref={boardRef}>
            <div className="studio__bar">
              <span className="mono">Shared sheet</span>
              <div className="studio__here">
                <i />
                <i />
                <span className="mono">Live room</span>
              </div>
              <span className="mono">Invite only</span>
            </div>

            <div className="studio__paper">
              <MiniPlan />
              <span className="cursor cursor--a" aria-hidden="true">
                <svg viewBox="0 0 12 16">
                  <path d="M1 1l9 8-4 .6L3.6 14 1 1Z" fill="currentColor" />
                </svg>
                <em>You</em>
              </span>
              <span className="cursor cursor--b" aria-hidden="true">
                <svg viewBox="0 0 12 16">
                  <path d="M1 1l9 8-4 .6L3.6 14 1 1Z" fill="currentColor" />
                </svg>
                <em>Invited</em>
              </span>
              <div className="studio__comment">
                <span className="studio__pin" aria-hidden="true" />
                <p>Invite by email. Cursors, notes and edits stay on the same saved sheet.</p>
                <span className="mono">Read-only share · review log</span>
              </div>
            </div>

            <div className="studio__roles" role="group" aria-label="Preview the tools for each role">
              {(['designer', 'client'] as const).map((entry) => (
                <button
                  key={entry}
                  type="button"
                  className={role === entry ? 'is-active' : ''}
                  onClick={() => setRole(entry)}
                  aria-pressed={role === entry}
                >
                  {entry === 'designer' ? 'Designer' : 'Client'}
                </button>
              ))}
            </div>

            <ul className="studio__tools" aria-label={`${role} tool set`}>
              {TOOLS[role].map((tool) => (
                <li key={tool} className="mono">
                  {tool}
                </li>
              ))}
            </ul>

            <div className="studio__foot">
              <span className="mono">Read-only links expire</span>
              <span className="mono">Revoke any time</span>
            </div>
          </div>
        </div>

        <Reveal className="feature__copy">
          <p className="kicker">
            <span className="kicker__num">05</span>
            The studio
          </p>

          <CraftText as="h2" text="Two people, one drawing." className="feature__title blueprint-type" />

          <p className="feature__lede">
            Invite an existing account by email. The room carries live cursors, shared edits and a
            client tool set that keeps structural tools with the designer.
          </p>

          <ul className="spec-list">
            <li>
              <span className="mono">Presence</span>
              <span>Cursors with names, live</span>
            </li>
            <li>
              <span className="mono">Roles</span>
              <span>Designer tools · client sketch, notes and measure</span>
            </li>
            <li>
              <span className="mono">Laser</span>
              <span>Point at the drawing while you talk</span>
            </li>
            <li>
              <span className="mono">Access</span>
              <span>Owner · invited account · expiring read-only link</span>
            </li>
          </ul>

          <div className="feature__actions">
            <Link to="/studio" className="btn btn--solid btn--sm">
              Open collaboration
            </Link>
          </div>

          <p className="feature__note">
            Read-only links can be revoked without removing the plan. Review actions are written to
            the same audit log.
          </p>
        </Reveal>
      </div>
    </section>
  );
}
