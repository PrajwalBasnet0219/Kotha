import type { FlexCarouselItem } from '../reactbits/FlexCarousel';

/* Hand-drawn showcase sheets. Each one is a real plan composition — outer
   walls, openings, door swings, stairs and room labels — encoded as an SVG
   data URL so the WebGL carousel can use it as a texture without a request. */

const INK = '#141414';
const PAPER = '#ffffff';
const GRID = '#e9e8e3';
const MUTED = '#6f6f69';
const HATCH = '#c9c8c2';

const W = 800;
const H = 560;

type Sheet = {
  title: string;
  floor: string;
  meta: string;
  inner: string;
  sheetNo: string;
};

const wall = (d: string, width = 9) =>
  `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${width}" stroke-linejoin="miter" stroke-linecap="square"/>`;

const thin = (d: string, width = 2.4) =>
  `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${width}" stroke-linejoin="miter"/>`;

const cut = (d: string, width = 22) =>
  `<path d="${d}" fill="none" stroke="${PAPER}" stroke-width="${width}" stroke-linecap="butt"/>`;

const doorH = (x: number, y: number, r: number, up = false) =>
  cut(`M${x} ${y}H${x + r}`, 18) +
  `<path d="M${x + r} ${y} A${r} ${r} 0 0 ${up ? 0 : 1} ${x} ${y + (up ? -r : r)}" fill="none" stroke="${INK}" stroke-width="1.6"/>` +
  `<path d="M${x} ${y}V${y + (up ? -r : r)}" fill="none" stroke="${INK}" stroke-width="2"/>`;

const doorV = (x: number, y: number, r: number, left = false) =>
  cut(`M${x} ${y}V${y + r}`, 18) +
  `<path d="M${x} ${y + r} A${r} ${r} 0 0 ${left ? 0 : 1} ${x + (left ? -r : r)} ${y}" fill="none" stroke="${INK}" stroke-width="1.6"/>` +
  `<path d="M${x} ${y}H${x + (left ? -r : r)}" fill="none" stroke="${INK}" stroke-width="2"/>`;

const windowH = (x: number, y: number, w: number) =>
  `<path d="M${x} ${y}H${x + w}" stroke="${PAPER}" stroke-width="18"/>` +
  `<g stroke="${INK}" stroke-width="1.5" fill="none">` +
  `<path d="M${x} ${y - 4}H${x + w}"/><path d="M${x} ${y + 4}H${x + w}"/>` +
  `<path d="M${x} ${y - 6}V${y + 6}"/><path d="M${x + w} ${y - 6}V${y + 6}"/>` +
  `</g>`;

const windowV = (x: number, y: number, h: number) =>
  `<path d="M${x} ${y}V${y + h}" stroke="${PAPER}" stroke-width="18"/>` +
  `<g stroke="${INK}" stroke-width="1.5" fill="none">` +
  `<path d="M${x - 4} ${y}V${y + h}"/><path d="M${x + 4} ${y}V${y + h}"/>` +
  `<path d="M${x - 6} ${y}H${x + 6}"/><path d="M${x - 6} ${y + h}H${x + 6}"/>` +
  `</g>`;

const stairs = (x: number, y: number, w: number, h: number, steps: number, vertical = true) => {
  const lines: string[] = [];
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    lines.push(
      vertical
        ? `<path d="M${x + w * t} ${y}V${y + h}"/>`
        : `<path d="M${x} ${y + h * t}H${x + w}"/>`,
    );
  }
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${INK}" stroke-width="2.2"/>` +
    `<g stroke="${INK}" stroke-width="1.1">${lines.join('')}</g>`
  );
};

const room = (x: number, y: number, name: string, dim = '') =>
  `<text x="${x}" y="${y}" text-anchor="middle" font-family="Archivo, Helvetica, sans-serif" font-size="21" font-weight="600" fill="${INK}" letter-spacing="0.8">${name}</text>` +
  (dim
    ? `<text x="${x}" y="${y + 17}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="11.5" fill="${MUTED}" letter-spacing="1.4">${dim}</text>`
    : '');

const small = (x: number, y: number, text: string, anchor = 'middle') =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="IBM Plex Mono, monospace" font-size="12" fill="${MUTED}" letter-spacing="1.2">${text}</text>`;

const dimensionH = (x1: number, x2: number, y: number, label: string) =>
  `<g stroke="${MUTED}" stroke-width="1" fill="none">` +
  `<path d="M${x1} ${y}H${x2}"/>` +
  `<path d="M${x1} ${y - 5}V${y + 5}"/><path d="M${x2} ${y - 5}V${y + 5}"/>` +
  `</g>` +
  `<text x="${(x1 + x2) / 2}" y="${y - 7}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="11" fill="${MUTED}" letter-spacing="1.6">${label}</text>`;

const dimensionV = (x: number, y1: number, y2: number, label: string) =>
  `<g stroke="${MUTED}" stroke-width="1" fill="none">` +
  `<path d="M${x} ${y1}V${y2}"/>` +
  `<path d="M${x - 5} ${y1}H${x + 5}"/><path d="M${x - 5} ${y2}H${x + 5}"/>` +
  `</g>` +
  `<text x="${x + 7}" y="${(y1 + y2) / 2}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="11" fill="${MUTED}" letter-spacing="1.6" transform="rotate(90 ${x + 7} ${(y1 + y2) / 2})">${label}</text>`;

function sheet({ title, floor, meta, inner, sheetNo }: Sheet): string {
  const grid: string[] = [];
  for (let x = 0; x <= W; x += 20) grid.push(`M${x} 0V${H}`);
  for (let y = 0; y <= H; y += 20) grid.push(`M0 ${y}H${W}`);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="${W}" height="${H}" fill="${PAPER}"/>
    <path d="${grid.join('')}" stroke="${GRID}" stroke-width="1" fill="none"/>
    <g>
      ${inner}
    </g>
    <g font-family="IBM Plex Mono, monospace" fill="${MUTED}" font-size="11" letter-spacing="2">
      <text x="44" y="38">KOTHA STUDIO · PLAN SHEET</text>
      <text x="756" y="38" text-anchor="end">ALL DIMENSIONS IN MM</text>
    </g>
    <g stroke="${INK}" stroke-width="1.2" fill="none">
      <path d="M44 474H756"/>
      <path d="M44 492H756" stroke-width="0.6"/>
    </g>
    <text x="44" y="518" font-family="Georgia, serif" font-size="30" fill="${INK}" letter-spacing="1.5">${title}</text>
    <text x="44" y="541" font-family="IBM Plex Mono, monospace" font-size="12" fill="${MUTED}" letter-spacing="2">${floor} · ${meta}</text>
    <g font-family="IBM Plex Mono, monospace" font-size="11" fill="${MUTED}" letter-spacing="1.6" text-anchor="end">
      <text x="756" y="512">SCALE 1:50 @ A3</text>
      <text x="756" y="529">${sheetNo}</text>
    </g>
    <g stroke="${MUTED}" stroke-width="1" fill="none">
      <circle cx="742" cy="72" r="13"/>
      <path d="M742 62V82M738 66L742 62L746 66"/>
    </g>
    <text x="742" y="98" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="10" fill="${MUTED}" letter-spacing="1.4">N</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/* ---------------------------------------------------------------- ground floor */
const bagmatiGround = sheet({
  title: 'BAGMATI HOUSE',
  floor: 'GROUND FLOOR',
  meta: '4 ROOMS · 92.4 M²',
  sheetNo: 'SHEET A-01',
  inner: [
    wall('M80 90H720V430H80Z', 14),
    wall('M430 90V300', 8),
    doorV(430, 190, 50, true),
    wall('M430 300H720', 8),
    doorH(560, 300, 50, true),
    wall('M80 330H220', 7),
    wall('M220 330V430', 7),
    doorH(132, 330, 40, true),
    windowH(160, 90, 120),
    windowV(80, 170, 110),
    windowV(720, 320, 90),
    windowH(600, 430, 80),
    doorH(350, 430, 62, true),
    stairs(592, 104, 126, 164, 7, false),
    thin('M470 404H700', 4),
    thin('M560 384H600V404', 2),
    thin('M470 150H560V212H470Z', 2.6),
    thin('M130 152H250V196H130Z', 2.6),
    thin('M130 196H250', 1.6),
    room(250, 300, 'LIVING', '4 200 × 4 800'),
    room(510, 252, 'DINING', '3 200 × 3 000'),
    room(565, 372, 'KITCHEN', '3 000 × 3 600'),
    room(150, 392, 'TOILET', '1 800 × 1 200'),
    small(655, 190, 'STAIR', 'middle'),
    small(380, 462, 'ENTRY', 'middle'),
    dimensionH(80, 720, 68, '8 400'),
    dimensionV(748, 90, 430, '4 600'),
  ].join(''),
});

/* ---------------------------------------------------------------- first floor */
const bagmatiFirst = sheet({
  title: 'BAGMATI HOUSE',
  floor: 'FIRST FLOOR',
  meta: '3 BEDROOMS · 84.6 M²',
  sheetNo: 'SHEET A-02',
  inner: [
    wall('M80 90H720V430H80Z', 14),
    wall('M80 250H720', 8),
    wall('M80 310H720', 8),
    wall('M430 90V250', 7),
    wall('M430 310V430', 7),
    wall('M560 310V430', 7),
    doorH(200, 250, 46, true),
    doorH(560, 250, 46, true),
    doorH(200, 310, 46, false),
    doorH(480, 310, 44, false),
    stairs(576, 318, 128, 104, 7, true),
    windowH(180, 90, 110),
    windowH(520, 90, 110),
    windowV(80, 140, 80),
    windowV(720, 140, 80),
    windowH(200, 430, 110),
    windowH(470, 430, 90),
    thin('M150 120H300V200H150Z', 2.6),
    thin('M480 120H640V200H480Z', 2.6),
    thin('M150 340H300V400H150Z', 2.6),
    thin('M450 330H540V380H450Z', 2.4),
    room(310, 228, 'MASTER', '4 200 × 4 000'),
    room(585, 228, 'BED 02', '3 600 × 3 400'),
    room(352, 378, 'BED 03', '3 200 × 3 400'),
    room(495, 415, 'BATH'),
    small(400, 286, 'CORRIDOR', 'middle'),
    small(640, 372, 'STAIR', 'middle'),
    dimensionH(80, 720, 68, '8 400'),
    dimensionV(748, 90, 430, '4 600'),
  ].join(''),
});

/* ---------------------------------------------------------------- courtyard house */
const patan = sheet({
  title: 'PATAN COURTYARD HOUSE',
  floor: 'GROUND FLOOR',
  meta: '3 ROOMS · 76.2 M²',
  sheetNo: 'SHEET B-01',
  inner: [
    `<defs><pattern id="court" width="10" height="10" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><path d="M0 0V10" stroke="${HATCH}" stroke-width="1"/></pattern></defs>`,
    wall('M80 90H720V430H80Z', 14),
    wall('M300 90V430', 8),
    doorV(300, 240, 52, false),
    wall('M520 90V430', 8),
    doorV(520, 250, 46, true),
    wall('M520 220H720', 7),
    wall('M520 350H720', 7),
    doorH(560, 220, 42, true),
    doorH(560, 350, 42, true),
    `<rect x="300" y="170" width="220" height="180" fill="url(#court)" stroke="${INK}" stroke-width="2.4"/>`,
    stairs(104, 336, 112, 86, 6, true),
    windowH(140, 90, 110),
    windowV(80, 170, 120),
    windowH(580, 90, 90),
    windowV(720, 240, 80),
    windowH(150, 430, 110),
    thin('M130 160H250V240H130Z', 2.6),
    thin('M580 275H680V325H580Z', 2.4),
    room(190, 274, 'LIVING', '4 400 × 6 800'),
    room(410, 260, 'COURTYARD', '4 400 × 3 600'),
    room(620, 160, 'KITCHEN', '3 000 × 2 600'),
    room(620, 242, 'BED', '3 200 × 2 600'),
    room(620, 396, 'TOILET', '1 800 × 1 200'),
    small(160, 382, 'STAIR', 'middle'),
    dimensionH(80, 720, 68, '8 400'),
    dimensionV(748, 90, 430, '4 600'),
  ].join(''),
});

/* ---------------------------------------------------------------- studio office */
const office = sheet({
  title: 'JHAMSIKHEL OFFICE',
  floor: 'GROUND FLOOR',
  meta: '3 ROOMS · 62.8 M²',
  sheetNo: 'SHEET C-01',
  inner: [
    wall('M80 90H720V430H80Z', 14),
    wall('M300 90V430', 8),
    wall('M520 90V430', 8),
    doorV(300, 180, 46, true),
    doorV(520, 300, 46, true),
    windowH(140, 90, 110),
    windowH(360, 90, 100),
    windowH(580, 90, 90),
    windowV(80, 200, 100),
    windowV(720, 200, 100),
    doorH(360, 430, 58, true),
    stairs(108, 330, 130, 80, 6, true),
    thin('M330 300H490V370H330Z', 2.6),
    thin('M560 150H680V220H560Z', 2.6),
    room(200, 230, 'STUDIO', '4 400 × 6 800'),
    room(410, 230, 'MEETING', '4 400 × 6 800'),
    room(620, 330, 'CABIN', '4 000 × 6 800'),
    small(173, 382, 'STAIR', 'middle'),
    dimensionH(80, 720, 68, '8 400'),
    dimensionV(748, 90, 430, '4 600'),
  ].join(''),
});

export const SHOWCASE_PLANS: FlexCarouselItem[] = [
  {
    src: bagmatiGround,
    alt: 'Bagmati House ground floor plan with living, dining, kitchen and toilet',
    title: 'Bagmati House',
    subtitle: 'Ground floor · 4 rooms · 92.4 m²',
  },
  {
    src: bagmatiFirst,
    alt: 'Bagmati House first floor plan with three bedrooms and two baths',
    title: 'Bagmati House',
    subtitle: 'First floor · 3 bedrooms · 84.6 m²',
  },
  {
    src: patan,
    alt: 'Patan courtyard house plan with living, kitchen, bed and toilet around a courtyard',
    title: 'Patan Courtyard House',
    subtitle: 'Ground floor · 3 rooms · 76.2 m²',
  },
  {
    src: office,
    alt: 'Jhamsikhel office plan with studio, meeting room and cabin',
    title: 'Jhamsikhel Office',
    subtitle: 'Ground floor · 3 rooms · 62.8 m²',
  },
];

/* A neutral sheet for plans saved from the dashboard, so anything the studio
   publishes still arrives as a real drawing rather than a grey placeholder. */
export function projectSheet(name: string, meta: string): FlexCarouselItem {
  const inner = [
    wall('M80 90H720V430H80Z', 14),
    wall('M360 90V430', 8),
    wall('M360 260H720', 8),
    doorV(360, 170, 50, true),
    doorH(470, 260, 46, true),
    windowH(160, 90, 120),
    windowV(80, 180, 110),
    windowV(720, 130, 90),
    windowH(560, 430, 100),
    stairs(110, 330, 120, 84, 6, true),
    thin('M420 140H640V210H420Z', 2.6),
    thin('M150 170H280V240H150Z', 2.4),
    room(220, 320, 'ROOM 01', ''),
    room(540, 200, 'ROOM 02', ''),
    room(540, 360, 'ROOM 03', ''),
    small(170, 382, 'STAIR', 'middle'),
    dimensionH(80, 720, 68, '8 400'),
    dimensionV(748, 90, 430, '4 600'),
  ].join('');

  return {
    src: sheet({
      title: name.toUpperCase().slice(0, 26),
      floor: 'FLOOR PLAN',
      meta: meta.toUpperCase(),
      sheetNo: 'SHEET D-01',
      inner,
    }),
    alt: `${name} floor plan`,
    title: name,
    subtitle: meta,
  };
}
