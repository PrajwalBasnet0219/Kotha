import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CraftText } from '../motion/CraftText';
import { Reveal } from '../motion/Reveal';
import { useStageDrift } from '../../lib/scrollFx';
import { useDb } from '../../lib/store';
import { BlueprintSnapshot, BlueprintThumbnail } from './BlueprintThumbnail';

type Paper = 'A4' | 'A3' | 'A2' | 'Letter';
type Output = 'pdf' | 'svg' | 'csv' | 'json';

const PAPERS: Paper[] = ['A4', 'A3', 'A2', 'Letter'];
const SCALES = [20, 50, 100, 200];
const OUTPUTS: Array<{ id: Output; label: string; note: string }> = [
  { id: 'pdf', label: 'Print / PDF', note: 'Dimensioned plan, ready to print' },
  { id: 'svg', label: 'SVG plan', note: 'Editable linework in millimetres' },
  { id: 'csv', label: 'Material schedule CSV', note: 'Doors, windows, furniture and areas' },
  { id: 'json', label: 'JSON snapshot', note: 'The whole saved drawing, portable' },
];

/** Rows are labelled only, so the landing never invents a client's numbers. */
const SCHEDULE = [
  ['Room', 'Name · area m²'],
  ['Wall', 'Thickness · length'],
  ['Door', 'Width × height'],
  ['Window', 'Width × height · sill'],
  ['Furniture', 'Footprint · rotation'],
];

/**
 * The plot room mirrors the real export panel in the blueprint editor:
 * file name, 1:50 scale, A4/A3/A2/Letter paper, a viewport preview and the
 * four real outputs. It is a preview of the panel, not a fake download.
 */
export function Handover() {
  const db = useDb();
  const previewRef = useRef<HTMLElement>(null);
  const [paper, setPaper] = useState<Paper>('A4');
  const [scale, setScale] = useState(50);
  const [output, setOutput] = useState<Output>('pdf');
  const [name, setName] = useState('ground-floor');

  const project = useMemo(() => {
    return (
      db.projects.find((entry) => entry.listing?.status === 'published') ??
      db.projects[0] ??
      null
    );
  }, [db.projects]);

  useStageDrift(previewRef, { from: 20, to: -16, rotateFrom: 0.34 });

  const outputLabel = useMemo(
    () => OUTPUTS.find((entry) => entry.id === output)?.label ?? 'Print / PDF',
    [output],
  );

  return (
    <section id="handover" className="feature feature--plot">
      <div className="feature__inner">
        <Reveal className="feature__copy">
          <p className="kicker">
            <span className="kicker__num">07</span>
            The plot room
          </p>

          <CraftText as="h2" text="Set the sheet. Take the model away." className="feature__title blueprint-type" />

          <p className="feature__lede">
            The floor you are drawing becomes the viewport. Choose the paper, the scale and the
            output; every format comes from the same saved drawing.
          </p>

          <ul className="spec-list">
            <li>
              <span className="mono">Print / PDF</span>
              <span>A dimensioned plan on A4, A3, A2 or Letter</span>
            </li>
            <li>
              <span className="mono">SVG</span>
              <span>Editable linework, still in millimetres</span>
            </li>
            <li>
              <span className="mono">CSV</span>
              <span>Material schedule for doors, windows, furniture and areas</span>
            </li>
            <li>
              <span className="mono">JSON</span>
              <span>The full drawing, portable between accounts</span>
            </li>
          </ul>

          <div className="feature__actions">
            <Link to="/signup" className="btn btn--solid btn--sm">
              Open a plan to export
            </Link>
          </div>

          <p className="feature__note">
            The viewport follows the floor you are drawing. Nothing is rendered separately, so the
            numbers never drift.
          </p>
        </Reveal>

        <div className="feature__stage plotroom">
          <div className="plotroom__controls">
            <div className="plotroom__row">
              <span className="mono plotroom__label">File name</span>
              <input
                className="plotroom__name"
                value={name}
                onChange={(event) => setName(event.target.value.replace(/[\\/:*?"<>|]+/g, '-'))}
                aria-label="Export file name"
              />
            </div>

            <div className="plotroom__row">
              <span className="mono plotroom__label">Paper</span>
              <div className="plotroom__options" role="group" aria-label="Paper size">
                {PAPERS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={paper === value ? 'is-active' : ''}
                    onClick={() => setPaper(value)}
                    aria-pressed={paper === value}
                  >
                    {value}
                  </button>
                ))}
              </div>
            </div>

            <div className="plotroom__row">
              <span className="mono plotroom__label">Scale</span>
              <div className="plotroom__options" role="group" aria-label="Drawing scale">
                {SCALES.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={scale === value ? 'is-active' : ''}
                    onClick={() => setScale(value)}
                    aria-pressed={scale === value}
                  >
                    1:{value}
                  </button>
                ))}
              </div>
            </div>

            <div className="plotroom__row plotroom__row--outputs">
              <span className="mono plotroom__label">Output</span>
              <div className="plotroom__options plotroom__options--outputs" role="group" aria-label="Export output">
                {OUTPUTS.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={output === entry.id ? 'is-active' : ''}
                    onClick={() => setOutput(entry.id)}
                    aria-pressed={output === entry.id}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <figure className="plotroom__preview" ref={previewRef}>
            <div className="plotroom__paper">
              {output === 'csv' ? (
                <table className="plotroom__table mono">
                  <thead>
                    <tr>
                      <th>Schedule</th>
                      <th>Fields</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SCHEDULE.map(([label, fields]) => (
                      <tr key={label}>
                        <td>{label}</td>
                        <td>{fields}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : output === 'json' ? (
                project ? (
                  <BlueprintSnapshot projectId={project.id} projectName={project.name} />
                ) : (
                  <span className="plotroom__empty mono">No blueprint yet. Create a plan to see its real preview.</span>
                )
              ) : project ? (
                <div className="plotroom__art" key={`${project.id}-${output}-${paper}-${scale}`}>
                  <BlueprintThumbnail projectId={project.id} projectName={project.name} />
                </div>
              ) : (
                <span className="plotroom__empty mono">No blueprint yet. Create a plan to see its real preview.</span>
              )}
            </div>

            <figcaption className="plotroom__block">
              <div>
                <p className="mono plotroom__code">{outputLabel} · {paper}</p>
                <p className="plotroom__title">Current floor plan</p>
              </div>
              <dl className="plotroom__meta mono">
                <div>
                  <dt>Scale</dt>
                  <dd>1:{scale}</dd>
                </div>
                <div>
                  <dt>Paper</dt>
                  <dd>{paper} landscape</dd>
                </div>
                <div>
                  <dt>Output</dt>
                  <dd>{name || 'ground-floor'}</dd>
                </div>
              </dl>
            </figcaption>
          </figure>

          <p className="plotroom__summary mono">
            Format · print / PDF · SVG · CSV · JSON
          </p>
        </div>
      </div>
    </section>
  );
}
