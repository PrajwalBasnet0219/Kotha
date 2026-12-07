/** Verified product trust facts — no invented testimonials or customer logos. */
const POINTS = [
  {
    title: 'One accurate sheet',
    body: 'Walls, rooms, openings, furniture and dimensions in millimetres drive the 2D plan, 3D preview and exports.',
  },
  {
    title: 'Private by default',
    body: 'A plan is not public until you share it. Read-only share links expire and can be revoked; market listings require approval.',
  },
  {
    title: 'Work across roles',
    body: 'Clients draw and review. Designers can join live rooms. Published market sheets, profiles and shared links can open for anyone.',
  },
  {
    title: 'Take real work away',
    body: 'Export print / PDF, dimensioned SVG, editable materials CSV and JSON snapshots from the same saved drawing.',
  },
  {
    title: 'Your calls stay visible',
    body: 'Edits are recorded, sharing is opt-in, and admin approvals are separate from private drawing. Nothing is silently made public.',
  },
];

export function Trust() {
  return (
    <section className="trust" aria-labelledby="trust-title">
      <div className="trust__inner">
        <header className="trust__head">
          <p className="kicker"><span className="kicker__num">05</span>Trust</p>
          <h2 id="trust-title" className="trust__title">Clear rules. Real output.</h2>
        </header>
        <ul className="trust__grid">
          {POINTS.map((point) => (
            <li key={point.title} className="trust__item">
              <h3>{point.title}</h3>
              <p>{point.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
