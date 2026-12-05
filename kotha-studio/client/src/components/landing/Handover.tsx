import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CraftText } from '../motion/CraftText';
import { PlotPlanArt } from './sheetArt';

type Format = 'PDF' | 'SVG' | 'CSV';
type LayerKey = 'dimensions' | 'rooms' | 'openings';

const FORMATS: Format[] = ['PDF', 'SVG', 'CSV'];
const PAPERS: Array<'A3' | 'A1'> = ['A3', 'A1'];
const LAYERS: Array<{ key: LayerKey; label: string }> = [
  { key: 'dimensions', label: 'Dimensions' },
  { key: 'rooms', label: 'Room names' },
  { key: 'openings', label: 'Opening tags' },
];

const SCHEDULE = [
  ['LIVING', '15.12 m²'],
  ['KITCHEN', '6.48 m²'],
  ['BATH', '3.24 m²'],
  ['D1 · door', '900 × 2100'],
  ['W1 · window', '1200 × 1350'],
];

/** The plot room: the visitor sets the export and the sheet responds, so the
 *  handover is something you try rather than a list you read. */
export function Handover() {
  const [format, setFormat] = useState<Format>('PDF');
  const [paper, setPaper] = useState<'A3' | 'A1'>('A3');
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    dimensions: true,
    rooms: true,
    openings: true,
  });

  const toggleLayer = (key: LayerKey) =>
    setLayers((current) => ({ ...current, [key]: !current[key] }));

  const isSchedule = format === 'CSV';
  const title = isSchedule ? 'Area & opening schedule' : 'Ground-floor plan';
  const code = isSchedule ? 'S-01' : 'A-01';

  return (
    <section id="handover" className="feature feature--plot">
      <div className="feature__inner">
        <div className="feature__copy">
          <p className="kicker">
            <span className="kicker__num">05</span>
            The plot room
          </p>

          <CraftText as="h2" text="Set the sheet. Plot the set." className="feature__title blueprint-type" />

          <p className="feature__lede">
            Choose the format, the paper and the layers. The preview is the sheet you take away.
          </p>

          <ul className="spec-list">
            <li>
              <span className="mono">PDF</span>
              <span>Dimensioned plan, ready to print</span>
            </li>
            <li>
              <span className="mono">SVG</span>
              <span>Editable linework, still in millimetres</span>
            </li>
            <li>
              <span className="mono">CSV</span>
              <span>Doors, windows and areas for the schedule</span>
            </li>
          </ul>

          <p className="feature__note">One model feeds every sheet, so the numbers never drift.</p>
        </div>

        <div className="feature__stage plotroom">
          <div className="plotroom__controls">
            <div className="plotroom__row">
              <span className="mono plotroom__label">Format</span>
              <div className="plotroom__options" role="group" aria-label="Export format">
                {FORMATS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={format === value ? 'is-active' : ''}
                    onClick={() => setFormat(value)}
                    aria-pressed={format === value}
                  >
                    {value}
                  </button>
                ))}
              </div>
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

            <div className="plotroom__row plotroom__row--layers">
              <span className="mono plotroom__label">Layers</span>
              <div className="plotroom__checks" role="group" aria-label="Drawing layers">
                {LAYERS.map((layer) => (
                  <label key={layer.key} className={layers[layer.key] ? 'is-on' : ''}>
                    <input
                      type="checkbox"
                      checked={layers[layer.key]}
                      onChange={() => toggleLayer(layer.key)}
                    />
                    <span>{layer.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <figure className="plotroom__preview">
            <div className="plotroom__paper">
              {isSchedule ? (
                <table className="plotroom__table mono">
                  <thead>
                    <tr>
                      <th>Room / opening</th>
                      <th>Size</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SCHEDULE.map(([name, size]) => (
                      <tr key={name}>
                        <td>{name}</td>
                        <td>{size}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="plotroom__art" key={`${format}-${paper}`}>
                  <PlotPlanArt {...layers} />
                </div>
              )}
            </div>

            <figcaption className="plotroom__block">
              <div>
                <p className="mono plotroom__code">{code} · {format}</p>
                <p className="plotroom__title">{title}</p>
              </div>
              <dl className="plotroom__meta mono">
                <div>
                  <dt>Scale</dt>
                  <dd>1:50</dd>
                </div>
                <div>
                  <dt>Paper</dt>
                  <dd>{paper}</dd>
                </div>
                <div>
                  <dt>Rev</dt>
                  <dd>C</dd>
                </div>
              </dl>
            </figcaption>
          </figure>

          <Link to="/signup" className="plotroom__cta btn">
            Open a plan to export
          </Link>
        </div>
      </div>
    </section>
  );
}
