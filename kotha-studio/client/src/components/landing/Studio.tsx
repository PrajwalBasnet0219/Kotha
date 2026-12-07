import { CraftText } from '../motion/CraftText';
import { MiniPlan } from './MiniPlan';

export function Studio() {
  return (
    <section id="studio" className="feature feature--studio">
      <div className="feature__inner feature__inner--studio">
        <div className="feature__stage studio">
          <div className="studio__board" aria-hidden="true">
            <div className="studio__bar">
              <span className="mono">Shared sheet</span>
              <div className="studio__here">
                <i />
                <i />
                <span className="mono">Live room</span>
              </div>
              <span className="mono">2D + 3D</span>
            </div>

            <div className="studio__paper">
              <MiniPlan />
              <span className="cursor cursor--a">
                <svg viewBox="0 0 12 16" aria-hidden="true">
                  <path d="M1 1l9 8-4 .6L3.6 14 1 1Z" fill="currentColor" />
                </svg>
                <em>You</em>
              </span>
              <span className="cursor cursor--b">
                <svg viewBox="0 0 12 16" aria-hidden="true">
                  <path d="M1 1l9 8-4 .6L3.6 14 1 1Z" fill="currentColor" />
                </svg>
                <em>Team</em>
              </span>
              <div className="studio__comment">
                <span className="studio__pin" />
                <p>Draw together. Point with the optional laser.</p>
                <span className="mono">Shared notes · shared cursors</span>
              </div>
            </div>

            <div className="studio__foot">
              <span className="mono">Read-only share</span>
              <span className="mono">Review log</span>
            </div>
          </div>
        </div>

        <div className="feature__copy">
          <p className="kicker">
            <span className="kicker__num">04</span>
            The studio
          </p>

          <CraftText as="h2" text="Two people, one drawing." className="feature__title blueprint-type" />

          <p className="feature__lede">
            Shared cursors, notes, an optional laser pointer and read-only review links live on the plan.
          </p>

          <ul className="spec-list">
            <li>
              <span className="mono">Presence</span>
              <span>Cursors with names, live</span>
            </li>
            <li>
              <span className="mono">Notes</span>
              <span>Annotations on the drawing</span>
            </li>
            <li>
              <span className="mono">Reviews</span>
              <span>Actions recorded in the review log</span>
            </li>
            <li>
              <span className="mono">Access</span>
              <span>Owner · designer · shared link</span>
            </li>
          </ul>

          <p className="feature__note">
            Choose who can see a sheet; read-only links expire and can be revoked.
          </p>
        </div>
      </div>
    </section>
  );
}
