import { useState } from 'react';
import { CraftText } from '../motion/CraftText';
import { GroundPlanArt, RoofPlanArt, SectionArt, UpperPlanArt } from './sheetArt';

type Sheet = {
  id: string;
  code: string;
  name: string;
  tag: string;
  note: string;
  scale: string;
  size: string;
  Art: () => React.ReactElement;
};

/* Four ways to read the same room. The set is the deliverable: no catalogue,
   no extras — one plan, one model, and the sheets that carry the numbers. */
const SHEETS: Sheet[] = [
  {
    id: 'ground',
    code: 'A-01',
    name: 'Ground-floor plan',
    tag: 'Walls · openings · rooms',
    note: 'Every room named and measured, with door swings and glazing on the wall line.',
    scale: '1:50',
    size: 'A3',
    Art: GroundPlanArt,
  },
  {
    id: 'upper',
    code: 'A-02',
    name: 'Upper-floor plan',
    tag: 'Stair · balcony · void',
    note: 'The stair run, the balcony rail and the void over the floor below, on the same grid.',
    scale: '1:50',
    size: 'A3',
    Art: UpperPlanArt,
  },
  {
    id: 'roof',
    code: 'A-03',
    name: 'Roof plan',
    tag: 'Ridge · slope · outlets',
    note: 'Ridge, fall and overhang, with the gutter line and rainwater outlets.',
    scale: '1:50',
    size: 'A3',
    Art: RoofPlanArt,
  },
  {
    id: 'section',
    code: 'A-04',
    name: 'Section A–A',
    tag: 'Floor · walls · roof',
    note: 'The room cut in half: slab, wall thickness, ceiling height and the pitched roof.',
    scale: '1:50',
    size: 'A3',
    Art: SectionArt,
  },
];

export function Collection() {
  const [activeId, setActiveId] = useState(SHEETS[0].id);
  const active = SHEETS.find((sheet) => sheet.id === activeId) ?? SHEETS[0];
  const Art = active.Art;

  return (
    <section id="collection" className="feature feature--collection">
      <div className="feature__inner feature__inner--collection">
        <header className="collection__head">
          <div>
            <p className="kicker">
              <span className="kicker__num">03</span>
              The sheet wall
            </p>
            <CraftText
              as="h2"
              text="The same room, read four ways."
              className="feature__title feature__title--wide blueprint-type"
            />
          </div>
          <p className="collection__note">
            Pick a sheet. The plan, the upper floor, the roof and a cut through the room all come
            from one model.
          </p>
        </header>

        <div className="sheetwall">
          <div className="sheetwall__index" role="group" aria-label="Drawing sheets">
            {SHEETS.map((sheet) => (
              <button
                key={sheet.id}
                type="button"
                className={sheet.id === active.id ? 'is-active' : ''}
                onClick={() => setActiveId(sheet.id)}
                aria-pressed={sheet.id === active.id}
              >
                <span className="sheetwall__code mono">{sheet.code}</span>
                <span className="sheetwall__text">
                  <span className="sheetwall__name">{sheet.name}</span>
                  <span className="sheetwall__tag mono">{sheet.tag}</span>
                </span>
                <span className="sheetwall__mark" aria-hidden="true" />
              </button>
            ))}
          </div>

          <figure className="sheetview">
            <div className="sheetview__plate">
              <div className="sheetview__art" key={active.id}>
                <Art />
              </div>
            </div>

            <figcaption className="sheetview__block">
              <div>
                <p className="mono sheetview__code">{active.code}</p>
                <p className="sheetview__name">{active.name}</p>
              </div>
              <dl className="sheetview__meta mono">
                <div>
                  <dt>Scale</dt>
                  <dd>{active.scale}</dd>
                </div>
                <div>
                  <dt>Sheet</dt>
                  <dd>{active.size}</dd>
                </div>
                <div>
                  <dt>Rev</dt>
                  <dd>C</dd>
                </div>
              </dl>
            </figcaption>

            <p className="sheetview__note">{active.note}</p>
          </figure>
        </div>

        <p className="collection__fine mono">
          Blueprint and 3D preview only · sheets are a design reference
        </p>
      </div>
    </section>
  );
}
