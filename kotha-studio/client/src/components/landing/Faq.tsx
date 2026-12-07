const QUESTIONS = [
  {
    q: 'Do I need design experience?',
    a: 'No. Draw walls on a 100 mm grid at real scale, drop in furniture, and check the room in 3D. If you can sketch a room, you can plan one here.',
  },
  {
    q: 'Who sees my plan?',
    a: 'Only you, until you share it. Expiring read-only links are the single way in, and you can revoke them at any time. Approved market sheets are public; new accounts need the 4-digit email code.',
  },
  {
    q: 'What can I take away?',
    a: 'A dimensioned PDF, editable SVG linework and a CSV schedule of doors, windows and areas. Every export comes from the same model, so the numbers never drift.',
  },
  {
    q: 'Can a designer work with me?',
    a: 'Yes. Invite a client or designer to a live room with shared cursors, an optional laser pointer, notes, edits, and read-only review links. The saved sheet stays on the shared account when you sign in.',
  },
];

/** Trust block: a short, accessible FAQ before the closing call to action. */
export function Faq() {
  return (
    <section id="faq" className="faq" aria-labelledby="faq-title">
      <div className="faq__inner">
        <header className="faq__head">
          <p className="kicker">
            <span className="kicker__num">06</span>
            Questions
          </p>
          <h2 id="faq-title" className="faq__title">
            Before you draw the first wall.
          </h2>
        </header>
        <div className="faq__list">
          {QUESTIONS.map((item) => (
            <details key={item.q} className="faq__item">
              <summary className="faq__question">
                <span>{item.q}</span>
                <span className="faq__mark mono" aria-hidden="true">
                  +
                </span>
              </summary>
              <p className="faq__answer">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
