import { Link } from 'react-router-dom';
import Aurora from '../reactbits/Aurora';
import { ThemeToggle } from '../ui/ThemeToggle';

export type AccessKind = 'signin' | 'signup' | 'admin';
export type AccessRole = 'client' | 'designer';

type AccessShellProps = {
  kind: AccessKind;
  /** Signup only: the role picked so far, so the left panel can preview it. */
  role?: AccessRole;
  /** Signup only: 1-based step, shown as a progress strip above the form. */
  step?: 1 | 2 | 3;
  eyebrow: string;
  title: string;
  lede?: string;
  children: React.ReactNode;
  foot?: React.ReactNode;
};

const STEPS = ['Role', 'Details', 'Verify'];

const COPY: Record<AccessKind, { kicker: string; head: string; points: Array<[string, string]> }> = {
  signin: {
    kicker: 'Welcome back',
    head: 'Your rooms are right where you left them.',
    points: [
      ['Plans', 'Every drawing, to scale, with its full version history.'],
      ['Comments', 'Notes stay pinned to the exact spot on the model.'],
      ['3D rooms', 'The same plan, stood up and walkable.'],
    ],
  },
  signup: {
    kicker: 'New account',
    head: 'Start with a blank sheet.',
    points: [],
  },
  admin: {
    kicker: 'Restricted area',
    head: 'Studio administration.',
    points: [
      ['Accounts', 'Review members, roles and closures.'],
      ['Review queue', 'Approve or return submitted blueprints.'],
      ['Library', 'See saved sheets, floors and rooms.'],
    ],
  },
};

const ROLE_POINTS: Record<AccessRole, Array<[string, string]>> = {
  client: [
    ['Draw', 'Set the scale, trace walls, doors and windows.'],
    ['Preview', 'Stand the plan up as a 3D room.'],
    ['Share', 'Invite a designer to review and comment.'],
  ],
  designer: [
    ['Review', 'Open the plans clients share with you.'],
    ['Comment', 'Pin notes to an exact point in the model.'],
    ['Approve', 'Sign off a layout before it is published.'],
  ],
};

/** Plan on the left, the same room standing up on the right. */
function PlanToRoom() {
  return (
    <svg className="ax-art__figure" viewBox="0 0 420 190" fill="none" aria-hidden="true">
      {/* plan */}
      <g stroke="currentColor" strokeWidth="1.2">
        <rect x="14" y="40" width="150" height="104" />
        <path d="M14 92 H 100 V 144" opacity="0.6" />
        <path d="M100 40 v 18 M100 78 v 14" strokeWidth="3.2" />
      </g>
      <g stroke="currentColor" strokeWidth="0.7" opacity="0.55">
        <path d="M14 26 H 164 M14 22 v 8 M164 22 v 8" />
        <path d="M178 40 V 144 M174 40 h 8 M174 144 h 8" />
      </g>
      <text x="89" y="21" textAnchor="middle" fontFamily="monospace" fontSize="8" fill="currentColor" opacity="0.7">4200</text>
      <text x="196" y="96" fontFamily="monospace" fontSize="8" fill="currentColor" opacity="0.7">3600</text>

      {/* arrow */}
      <g stroke="currentColor" strokeWidth="1" opacity="0.7">
        <path d="M206 92 H 246" strokeDasharray="3 4" />
        <path d="M240 86 l 8 6 l -8 6" />
      </g>

      {/* room standing up */}
      <g stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round">
        <path d="M338 168 L 410 130 L 338 92 L 266 130 Z" opacity="0.7" />
        <path d="M266 130 V 66 L 338 28 V 92" />
        <path d="M338 28 L 410 66 V 130" />
        <path d="M338 92 V 28" opacity="0.5" />
        <path d="M296 100 L 296 84 L 316 94 L 316 110 Z" opacity="0.8" />
      </g>
    </svg>
  );
}

function AdminArt() {
  return (
    <svg className="ax-art__figure ax-art__figure--admin" viewBox="0 0 420 190" fill="none" aria-hidden="true">
      <g stroke="currentColor" strokeWidth="1.2">
        <rect x="150" y="82" width="120" height="86" />
        <path d="M176 82 V 58 a 34 34 0 0 1 68 0 V 82" />
        <circle cx="210" cy="118" r="9" />
        <path d="M210 127 V 146" />
      </g>
      <g stroke="currentColor" strokeWidth="0.7" opacity="0.5" strokeDasharray="3 5">
        <path d="M14 125 H 140 M280 125 H 406" />
      </g>
      <g stroke="currentColor" strokeWidth="0.8" opacity="0.6">
        <path d="M14 20 h 10 M14 20 v 10 M406 20 h -10 M406 20 v 10 M14 170 h 10 M14 170 v -10 M406 170 h -10 M406 170 v -10" />
      </g>
    </svg>
  );
}

export function AccessShell({ kind, role = 'client', step, eyebrow, title, lede, children, foot }: AccessShellProps) {
  const copy = COPY[kind];
  const points = kind === 'signup' ? ROLE_POINTS[role] : copy.points;

  return (
    <div className={`ax ax--${kind}`}>
      <aside className="ax-art">
        <Aurora
          className="ax-art__aurora"
          colorStops={['#f1f0ec', '#6f6f69', '#f1f0ec']}
          amplitude={0.85}
          blend={0.55}
          speed={0.6}
          height={0.5}
          scale={1.15}
          glow={0.5}
          brightness={0.7}
          layers={2}
          opacity={0.42}
          intro
          mouseInteraction
        />

        <div className="ax-art__top">
          <Link to="/" className="brand ax-art__brand">
            <svg className="brand__mark" viewBox="0 0 24 24">
              <path d="M12 12C9.4 8.8 7.5 7.6 5.7 8.4c-1.9 1-1.9 3.1 0 4.1 1.8.9 3.7-.3 6.3-3.4 2.6-3.1 4.5-4.3 6.3-3.4 1.9 1 1.9 3.1 0 4.1-1.8.9-3.7-.3-6.3-3.4Z" />
            </svg>
            <span className="brand__word">Kotha Studio</span>
          </Link>
          {kind === 'admin' ? <span className="ax-art__flag mono">Admin only</span> : null}
        </div>

        <div className="ax-art__body">
          <p className="mono ax-art__kicker">{copy.kicker}</p>
          <h2 className="ax-art__title">{copy.head}</h2>

          {kind === 'signup' ? (
            <p className="mono ax-art__role">
              As a {role === 'client' ? 'client' : 'designer'} you can
            </p>
          ) : null}

          <ul className="ax-art__list">
            {points.map(([name, text]) => (
              <li key={name}>
                <span className="mono">{name}</span>
                <p>{text}</p>
              </li>
            ))}
          </ul>
        </div>

        <div className="ax-art__foot">{kind === 'admin' ? <AdminArt /> : <PlanToRoom />}</div>
      </aside>

      <main className="ax-main">
        <div className="ax-main__top">
          <Link to="/" className="ax-main__back mono">Back to site</Link>
          <div className="ax-main__tools"><ThemeToggle /></div>
        </div>

        <section className="ax-card" aria-labelledby="ax-title">
          {step ? (
            <ol className="ax-steps" aria-label="Sign-up progress">
              {STEPS.map((label, index) => {
                const number = index + 1;
                const state = number < step ? 'is-done' : number === step ? 'is-now' : '';
                return (
                  <li key={label} className={`ax-steps__item ${state}`} aria-current={number === step ? 'step' : undefined}>
                    <span className="ax-steps__num mono">{number < step ? '✓' : String(number).padStart(2, '0')}</span>
                    <span className="ax-steps__label mono">{label}</span>
                  </li>
                );
              })}
            </ol>
          ) : null}

          <header className="ax-head">
            <p className="mono ax-head__eyebrow">{eyebrow}</p>
            <h1 className="ax-head__title" id="ax-title">{title}</h1>
            {lede ? <p className="ax-head__lede">{lede}</p> : null}
          </header>

          {children}

          {foot ? <div className="ax-foot">{foot}</div> : null}
        </section>
      </main>
    </div>
  );
}
