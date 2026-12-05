import { Link } from 'react-router-dom';
import { ThemeToggle } from '../ui/ThemeToggle';

type AuthShellProps = {
  eyebrow: string;
  title: string;
  /** Optional: keep it empty when the form is self-explanatory. */
  lede?: string;
  children: React.ReactNode;
  foot?: React.ReactNode;
};

/**
 * Auth shell drawn as a pair of studio sheets: a cover sheet on the left with
 * the studio's animated swirl and a measured plan, and the form itself on a
 * titled drawing sheet — crop marks, a measure rule, and a title block.
 *
 * `.auth` is `100dvh` and never scrolls the page; only the form panel scrolls
 * internally on short screens.
 */
export function AuthShell({ eyebrow, title, lede, children, foot }: AuthShellProps) {
  return (
    <div className="auth">
      <aside className="auth__art" aria-hidden="true">
        <div className="auth__swirl">
          <span className="auth__swirl-band auth__swirl-band--a" />
          <span className="auth__swirl-band auth__swirl-band--b" />
          <span className="auth__swirl-band auth__swirl-band--c" />
          <span className="auth__swirl-band auth__swirl-band--d" />
        </div>

        <div className="auth__art-top">
          <Link to="/" className="brand auth__brand">
            <svg className="brand__mark" viewBox="0 0 24 24">
              <path d="M12 12C9.4 8.8 7.5 7.6 5.7 8.4c-1.9 1-1.9 3.1 0 4.1 1.8.9 3.7-.3 6.3-3.4 2.6-3.1 4.5-4.3 6.3-3.4 1.9 1 1.9 3.1 0 4.1-1.8.9-3.7-.3-6.3-3.4Z" />
            </svg>
            <span className="brand__word">Kotha Studio</span>
          </Link>
          <span className="mono auth__kicker">Sheet A-00</span>
        </div>

        <div className="auth__art-body">
          <p className="mono auth__art-kicker">Draw first. Build second.</p>
          <h2 className="auth__art-title">
            Every room begins as a <em>line</em>.
          </h2>
          <p className="auth__art-lede">
            Set the scale, draw the walls, then stand the same room up in 3D.
          </p>

          <figure className="auth__plan-figure">
            <svg className="auth__plan" viewBox="0 0 380 240" fill="none">
              {/* walls */}
              <g stroke="currentColor" fill="none">
                <rect x="40" y="30" width="300" height="172" strokeWidth="4" opacity="0.9" />
                <rect x="46" y="36" width="288" height="160" strokeWidth="0.5" opacity="0.3" />
                <path d="M210 30V96M210 122V202" strokeWidth="3" opacity="0.9" />
                <path d="M210 118H252M278 118H340" strokeWidth="3" opacity="0.9" />
              </g>

              {/* door swings */}
              <g stroke="currentColor" strokeWidth="0.7" strokeDasharray="3 3" opacity="0.55" fill="none">
                <path d="M210 96A26 26 0 0 1 236 122" />
                <path d="M252 118A26 26 0 0 1 278 144" />
              </g>

              {/* glazing on the top wall */}
              <g stroke="currentColor" strokeWidth="0.6" opacity="0.55">
                <path d="M78 26v8M78 28h66M78 34h66M144 26v8" />
                <path d="M246 26v8M246 28h58M246 34h58M304 26v8" />
              </g>

              {/* furniture footprints */}
              <g stroke="currentColor" strokeWidth="0.7" strokeDasharray="4 3" opacity="0.5" fill="none">
                <rect x="58" y="112" width="88" height="30" />
                <path d="M58 122h88" />
                <rect x="160" y="52" width="34" height="52" />
                <circle cx="100" cy="72" r="14" />
                <rect x="236" y="42" width="74" height="52" />
                <path d="M236 64h74" />
                <rect x="292" y="134" width="36" height="50" />
                <path d="M292 150h36" />
              </g>

              {/* room labels */}
              <g fill="currentColor" fontFamily="IBM Plex Mono, monospace" opacity="0.62">
                <text x="132" y="170" textAnchor="middle" fontSize="6.5" letterSpacing="1.6">
                  LIVING
                </text>
                <text x="132" y="179" textAnchor="middle" fontSize="5.5" opacity="0.8">
                  15.12 m²
                </text>
                <text x="275" y="110" textAnchor="middle" fontSize="6" letterSpacing="1.4">
                  KITCHEN
                </text>
                <text x="275" y="192" textAnchor="middle" fontSize="6" letterSpacing="1.4">
                  ENTRY
                </text>
              </g>

              {/* dimension chain */}
              <g stroke="currentColor" strokeWidth="0.6" opacity="0.55">
                <path d="M40 218H340" />
                <path d="M40 214v8M210 214v8M340 214v8" />
              </g>
              <g
                fill="currentColor"
                fontFamily="IBM Plex Mono, monospace"
                fontSize="5.5"
                letterSpacing="0.6"
                textAnchor="middle"
                opacity="0.7"
              >
                <text x="125" y="230">
                  4200
                </text>
                <text x="275" y="230">
                  2600
                </text>
              </g>
            </svg>
            <figcaption className="auth__plan-caption mono">
              <span>Ground floor</span>
              <span>1:50</span>
              <span>15.12 m²</span>
            </figcaption>
          </figure>
        </div>

        <div className="auth__art-foot">
          <span className="mono">Kathmandu</span>
          <span className="mono">Blueprint · 3D preview</span>
        </div>
      </aside>

      <main className="auth__panel">
        <div className="auth__top">
          <Link to="/" className="auth__back mono">
            ← Back to site
          </Link>
          <ThemeToggle />
        </div>

        <div className="auth__sheet">
          <span className="auth__crop auth__crop--tl" aria-hidden="true" />
          <span className="auth__crop auth__crop--tr" aria-hidden="true" />
          <span className="auth__crop auth__crop--bl" aria-hidden="true" />
          <span className="auth__crop auth__crop--br" aria-hidden="true" />
          <span className="auth__measure" aria-hidden="true" />

          <div className="auth__card">
            <header className="auth__head">
              <div className="auth__head-row">
                <p className="mono auth__eyebrow">{eyebrow}</p>
                <span className="mono auth__rev">Rev · A</span>
              </div>
              <h1 className="auth__title">{title}</h1>
              {lede ? <p className="auth__lede">{lede}</p> : null}
              <span className="auth__rule" aria-hidden="true" />
            </header>

            {children}

            {foot ? <div className="auth__foot">{foot}</div> : null}
          </div>

          <footer className="auth__titleblock" aria-hidden="true">
            <span className="auth__titleblock-cell">
              <span className="mono">Project</span>
              <span>Kotha Studio</span>
            </span>
            <span className="auth__titleblock-cell">
              <span className="mono">Subject</span>
              <span>{eyebrow}</span>
            </span>
            <span className="auth__titleblock-cell">
              <span className="mono">Scale</span>
              <span>1:1</span>
            </span>
          </footer>
        </div>
      </main>
    </div>
  );
}
