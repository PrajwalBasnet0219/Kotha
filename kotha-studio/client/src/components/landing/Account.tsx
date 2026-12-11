import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { CraftText } from '../motion/CraftText';
import { Reveal } from '../motion/Reveal';
import { useStageDrift } from '../../lib/scrollFx';

/**
 * Account is the real profile surface: a private client record, the
 * designer-facing profile fields, the avatar/cover crop, and the public
 * designer card. Values are placeholders — no invented person or studio.
 */
export function Account() {
  const boardRef = useRef<HTMLDivElement>(null);

  useStageDrift(boardRef, { from: 24, to: -16, rotateFrom: -0.4 });

  return (
    <section id="account" className="feature feature--account">
      <div className="feature__inner feature__inner--account">
        <div className="feature__stage accountstage" ref={boardRef}>
          <div className="accountstage__sheet">
            <div className="accountstage__sheet-head mono">
              <span>Profile</span>
              <span>Private editor</span>
            </div>

            <div className="accountstage__media">
              <span className="accountstage__avatar">Y</span>
              <div className="accountstage__cover">
                <span className="mono">Cover banner</span>
              </div>
            </div>

            <div className="accountstage__fields">
              <span className="accountstage__field">
                <span className="mono">Display name</span>
                <span>Your name</span>
              </span>
              <span className="accountstage__field">
                <span className="mono">Headline</span>
                <span>Your practice, in one line</span>
              </span>
              <span className="accountstage__field">
                <span className="mono">Studio</span>
                <span>Your studio</span>
              </span>
              <span className="accountstage__field">
                <span className="mono">Location</span>
                <span>Your city</span>
              </span>
              <span className="accountstage__field">
                <span className="mono">Specialities</span>
                <span>Residential · Interiors · 3D</span>
              </span>
              <span className="accountstage__field">
                <span className="mono">Availability</span>
                <span>Taking new plans</span>
              </span>
            </div>

            <div className="accountstage__tools mono">
              <span>Avatar crop</span>
              <span>Cover crop</span>
              <span>Saved</span>
            </div>
          </div>

          <figure className="accountstage__card">
            <div className="accountstage__card-cover">
              <span className="mono">Public designer card</span>
            </div>
            <span className="accountstage__card-avatar">Y</span>
            <figcaption>
              <p className="accountstage__card-name">Your name</p>
              <p className="accountstage__card-line">Your practice, in one line</p>
              <p className="mono accountstage__card-meta">Your studio · Your city</p>
              <span className="accountstage__card-available">
                <i />
                Taking new plans
              </span>
              <span className="accountstage__card-link mono">View profile</span>
            </figcaption>
          </figure>

          <p className="accountstage__lanyard mono">Lanyard card · the profile photo, not a text card</p>
        </div>

        <Reveal className="feature__copy">
          <p className="kicker">
            <span className="kicker__num">06</span>
            The account
          </p>

          <CraftText as="h2" text="A profile that travels with the drawing." className="feature__title blueprint-type" />

          <p className="feature__lede">
            Your account keeps the plan, the profile and the review history together. Clients stay
            private; designers can publish a public card and appear in the directory.
          </p>

          <ul className="spec-list">
            <li>
              <span className="mono">Photo</span>
              <span>Avatar and cover crop with a live result</span>
            </li>
            <li>
              <span className="mono">Card</span>
              <span>Name, practice, studio, location and availability</span>
            </li>
            <li>
              <span className="mono">Directory</span>
              <span>Public designer profiles, drawn from real accounts</span>
            </li>
            <li>
              <span className="mono">Privacy</span>
              <span>Client profiles and private plans stay off the market</span>
            </li>
          </ul>

          <div className="feature__actions">
            <Link to="/signup" className="btn btn--solid btn--sm">
              Create an account
            </Link>
            <Link to="/designers" className="btn btn--sm">
              Meet the designers
            </Link>
          </div>

          <p className="feature__note">
            The lanyard face is the person&apos;s photo. Details such as name, studio and
            availability stay on the profile and the back of the card.
          </p>
        </Reveal>
      </div>
    </section>
  );
}
