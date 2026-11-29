import FlexCarousel from '../reactbits/FlexCarousel';

const WALL = '#000000';
const PAPER = '#ffffff';

function planSheet(lines: string, label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="400" viewBox="0 0 560 400">
    <rect width="560" height="400" fill="${PAPER}"/>
    <g stroke="#e6e6e6" stroke-width="1">
      ${Array.from({ length: 14 }, (_, i) => `<path d="M0 ${i * 30}H560"/>`).join('')}
      ${Array.from({ length: 19 }, (_, i) => `<path d="M${i * 30} 0V400"/>`).join('')}
    </g>
    <g fill="none" stroke="${WALL}" stroke-width="12" stroke-linejoin="miter">${lines}</g>
    <g font-family="Georgia, serif" font-size="26" fill="${WALL}">
      <text x="28" y="368">${label}</text>
    </g>
    <g font-family="monospace" font-size="14" fill="#555" letter-spacing="2">
      <text x="28" y="32">KOTHA STUDIO · PLAN SHEET</text>
      <text x="28" y="388">SCALE 1:50 @ A3</text>
    </g>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const ITEMS = [
  {
    src: planSheet('<path d="M90 70H330V250H90Z"/><path d="M330 70H470V160H330Z"/><path d="M90 250H330V320H90Z"/><path d="M210 250V320"/>', 'SUNNY TWO-ROOM'),
    alt: 'Two-room plan with a shared wall and a stair void',
    title: 'Sunny two-room',
    subtitle: '2 rooms · 21.6 m² · ground floor',
  },
  {
    src: planSheet('<path d="M70 70H490V320H70Z"/><path d="M280 70V320"/><path d="M70 195H280"/><path d="M280 195H490V320"/>', 'ATTIC STUDY'),
    alt: 'Attic study plan with four rooms',
    title: 'Attic study',
    subtitle: '4 rooms · 32.8 m² · upper floor',
  },
  {
    src: planSheet('<path d="M110 80H450V300H110Z"/><path d="M280 80V300"/><path d="M110 190H280"/><path d="M280 190H450"/>', 'THRESHOLD HOUSE'),
    alt: 'Compact house plan with a central corridor',
    title: 'Threshold house',
    subtitle: '4 rooms · 46.1 m² · two floors',
  },
  {
    src: planSheet('<path d="M80 100H300V280H80Z"/><path d="M300 100H480V280H300Z"/><path d="M190 100V280"/><path d="M390 100V280"/>', 'STUDIO ANNEX'),
    alt: 'Studio annex plan with two work rooms',
    title: 'Studio annex',
    subtitle: '2 rooms · 18.2 m² · ground floor',
  },
  {
    src: planSheet('<path d="M100 70H460V320H100Z"/><path d="M100 200H460"/><path d="M280 70V200"/><path d="M280 200V320"/>', 'COURTYARD PLAN'),
    alt: 'Courtyard house plan with a central opening',
    title: 'Courtyard plan',
    subtitle: '4 rooms · 54.0 m² · two floors',
  },
];

export function Showcase() {
  return (
    <section className="showcase" aria-labelledby="showcase-title">
      <div className="showcase__inner">
        <header className="showcase__head">
          <div>
            <p className="kicker">
              <span className="kicker__num">—</span>
              Showcase
            </p>
            <h2 id="showcase-title" className="feature__title">
              Off the sheet, into the room.
            </h2>
          </div>
          <p className="showcase__note">
            A few plans drawn in the studio. Drag the row, click a sheet, or let it drift — every
            card is the same drawing the client receives at handover.
          </p>
        </header>

        <div className="showcase__stage">
          <FlexCarousel
            items={ITEMS}
            preset="ribbon"
            intro="none"
            cardHeight={0.62}
            gap={18}
            radius={14}
            fit="landscape"
            captions
            captureWheel={false}
            autoplay
            interval={3800}
            className="showcase__carousel"
            style={{ height: 440 }}
          />
        </div>

        <p className="mono showcase__hint">
          Drag to explore · click a sheet to focus · all dimensions in millimetres
        </p>
      </div>
    </section>
  );
}
