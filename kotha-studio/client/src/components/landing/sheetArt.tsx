/** Line art for the landing sheet wall and the plot room.
 *
 *  Everything is drawn on the same 640 × 400 sheet, in one pen weight, so the
 *  selected drawing reads as part of a real set rather than four icons.
 *  `currentColor` keeps every sheet correct in light and dark mode.
 */

type FrameProps = { children: React.ReactNode };

function SheetFrame({ children }: FrameProps) {
  return (
    <svg viewBox="0 0 640 400" fill="none" stroke="currentColor" aria-hidden="true">
      <g strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
        {children}
      </g>
    </svg>
  );
}

const MONO = 'IBM Plex Mono, monospace';
const SANS = 'Archivo, sans-serif';

/** Ground floor: two rooms, door swings, glazing, a full dimension string. */
export function GroundPlanArt() {
  return (
    <SheetFrame>
      {/* outer wall, drawn as two lines */}
      <rect x="112" y="70" width="416" height="250" />
      <rect x="122" y="80" width="396" height="230" />

      {/* partitions */}
      <path d="M330 80v78M330 198v112" />
      <path d="M122 228h100M262 228h256" />

      {/* door leaves and swings */}
      <g strokeDasharray="4 4" opacity="0.85">
        <path d="M330 158a40 40 0 0 1 40 40" />
        <path d="M262 228a38 38 0 0 1-38-38" />
      </g>
      <path d="M330 158h40M262 228v-38" />

      {/* glazing on the north and west walls */}
      <g opacity="0.85">
        <path d="M178 70v10M282 70v10M178 73h104M178 77h104" />
        <path d="M112 138h10M112 218h10M115 138v80M118 138v80" />
      </g>

      {/* room names and areas */}
      <g fill="currentColor" stroke="none">
        <text x="226" y="186" textAnchor="middle" fontFamily={SANS} fontSize="17" letterSpacing="4">
          LIVING
        </text>
        <text x="226" y="208" textAnchor="middle" fontFamily={MONO} fontSize="10" letterSpacing="2" opacity="0.55">
          4.20 × 3.60
        </text>
        <text x="446" y="166" textAnchor="middle" fontFamily={SANS} fontSize="14" letterSpacing="3">
          KITCHEN
        </text>
        <text x="446" y="268" textAnchor="middle" fontFamily={SANS} fontSize="14" letterSpacing="3">
          BATH
        </text>
      </g>

      {/* opening tags */}
      <g fill="currentColor" stroke="none" fontFamily={MONO} fontSize="9" letterSpacing="1.5" opacity="0.6">
        <text x="344" y="152">D1 · 900</text>
        <text x="190" y="64">W1 · 1200</text>
      </g>

      {/* dimension strings */}
      <g opacity="0.6">
        <path d="M112 350h416M112 344v12M528 344v12M226 350v-8M330 350v-8M446 350v-8" strokeDasharray="1 0" />
        <path d="M70 70v250M64 70h12M64 320h12" />
      </g>
      <g fill="currentColor" stroke="none" fontFamily={MONO} fontSize="10" letterSpacing="1.5" opacity="0.6">
        <text x="320" y="368" textAnchor="middle">
          8 400
        </text>
        <text x="52" y="195" textAnchor="middle" transform="rotate(-90 52 195)">
          4 800
        </text>
      </g>

      {/* north arrow */}
      <g opacity="0.55">
        <circle cx="576" cy="92" r="16" />
        <path d="M576 108V78M570 86l6-8 6 8" />
      </g>
      <text x="576" y="124" textAnchor="middle" fill="currentColor" stroke="none" fontFamily={MONO} fontSize="8" opacity="0.55">
        N
      </text>
    </SheetFrame>
  );
}

/** Upper floor: stair run, balcony rail and the void over the living room. */
export function UpperPlanArt() {
  return (
    <SheetFrame>
      <rect x="112" y="70" width="416" height="250" />
      <rect x="122" y="80" width="396" height="230" />

      <path d="M250 80v150M250 270v40" />
      <path d="M250 230h268" />

      {/* stair run */}
      <g opacity="0.85">
        <rect x="140" y="108" width="86" height="152" />
        {Array.from({ length: 8 }, (_, i) => (
          <path key={i} d={`M140 ${124 + i * 17}h86`} />
        ))}
        <path d="M183 252V116M177 124l6-8 6 8" />
      </g>

      {/* balcony and rail */}
      <g opacity="0.85">
        <path d="M420 250h96v58h-96" strokeDasharray="4 4" />
        <path d="M430 258v42M446 258v42M462 258v42M478 258v42M494 258v42" />
        <text x="468" y="240" textAnchor="middle" fill="currentColor" stroke="none" fontFamily={MONO} fontSize="9" letterSpacing="1.5" opacity="0.6">
          BALCONY
        </text>
      </g>

      {/* void over the floor below */}
      <g opacity="0.4">
        <rect x="286" y="112" width="112" height="88" strokeDasharray="3 3" />
        <path d="M286 200 398 112M306 200 398 128M286 172 366 112" />
      </g>

      <g fill="currentColor" stroke="none">
        <text x="196" y="96" textAnchor="middle" fontFamily={SANS} fontSize="13" letterSpacing="3">
          STAIR
        </text>
        <text x="342" y="214" textAnchor="middle" fontFamily={SANS} fontSize="14" letterSpacing="3">
          BEDROOM
        </text>
        <text x="342" y="236" textAnchor="middle" fontFamily={MONO} fontSize="10" letterSpacing="2" opacity="0.55">
          3.60 × 3.20
        </text>
        <text x="468" y="190" textAnchor="middle" fontFamily={SANS} fontSize="12" letterSpacing="3" opacity="0.7">
          VOID
        </text>
      </g>

      <g opacity="0.6">
        <path d="M112 350h416M112 344v12M528 344v12" />
      </g>
      <text x="320" y="368" textAnchor="middle" fill="currentColor" stroke="none" fontFamily={MONO} fontSize="10" letterSpacing="1.5" opacity="0.6">
        8 400
      </text>
    </SheetFrame>
  );
}

/** Roof plan: ridge, slopes, overhang and rainwater outlets. */
export function RoofPlanArt() {
  return (
    <SheetFrame>
      <rect x="112" y="70" width="416" height="250" />
      <rect x="98" y="58" width="444" height="274" strokeDasharray="4 5" opacity="0.55" />

      <path d="M112 195h416" />
      <path d="M130 195 300 92M510 195 340 92M130 195 300 298M510 195 340 298" opacity="0.5" />

      <g fill="currentColor" stroke="none" fontFamily={MONO} fontSize="9" letterSpacing="1.5" opacity="0.6">
        <text x="320" y="188" textAnchor="middle">
          RIDGE
        </text>
        <text x="320" y="390" textAnchor="middle">
          10 800 OVERHANG
        </text>
      </g>

      {/* slope arrows */}
      <g opacity="0.65">
        <path d="M320 178V118M314 126l6-8 6 8M320 212v60M314 264l6 8 6-8" />
      </g>

      {/* outlets */}
      <g opacity="0.8">
        <circle cx="112" cy="320" r="7" />
        <circle cx="528" cy="320" r="7" />
        <path d="M112 327v18M528 327v18" strokeDasharray="3 3" />
      </g>

      <g opacity="0.5">
        <path d="M98 58h-12M98 58v-12M542 58h12M542 58v-12M98 332h-12M98 332v12M542 332h12M542 332v12" />
      </g>
    </SheetFrame>
  );
}

/** Section A–A: ground, slab, walls and the pitched roof. */
export function SectionArt() {
  return (
    <SheetFrame>
      {/* ground line and hatch */}
      <path d="M64 320h512" />
      <g opacity="0.45">
        {Array.from({ length: 32 }, (_, i) => (
          <path key={i} d={`M${72 + i * 16} 320l-8 10`} />
        ))}
      </g>

      {/* slab */}
      <rect x="120" y="302" width="400" height="18" fill="currentColor" fillOpacity="0.12" />

      {/* walls */}
      <rect x="120" y="112" width="18" height="190" fill="currentColor" fillOpacity="0.08" />
      <rect x="502" y="112" width="18" height="190" fill="currentColor" fillOpacity="0.08" />

      {/* roof */}
      <path d="M108 112 320 44l212 68" />
      <path d="M120 112h400" />
      <path d="M118 112 320 52l202 60" opacity="0.45" />

      {/* floor and ceiling levels */}
      <path d="M120 302h400M120 112h400" strokeDasharray="1 5" opacity="0.45" />

      {/* window opening in the right wall */}
      <g opacity="0.8">
        <path d="M502 168h18M502 228h18M502 172h18M502 224h18M508 168v60M512 168v60" />
      </g>

      {/* height dimension */}
      <g opacity="0.6">
        <path d="M566 44v276M560 44h12M560 320h12M566 112h8M566 302h8" />
      </g>
      <text x="580" y="184" textAnchor="middle" fill="currentColor" stroke="none" fontFamily={MONO} fontSize="10" letterSpacing="1.5" opacity="0.6" transform="rotate(-90 580 184)">
        2 800
      </text>

      <g fill="currentColor" stroke="none">
        <text x="320" y="250" textAnchor="middle" fontFamily={SANS} fontSize="14" letterSpacing="4">
          LIVING
        </text>
        <text x="320" y="272" textAnchor="middle" fontFamily={MONO} fontSize="10" letterSpacing="2" opacity="0.55">
          SECTION A–A
        </text>
        <text x="138" y="102" fontFamily={MONO} fontSize="9" letterSpacing="1.5" opacity="0.5">
          +2 800
        </text>
        <text x="138" y="334" fontFamily={MONO} fontSize="9" letterSpacing="1.5" opacity="0.5">
          ±0
        </text>
      </g>
    </SheetFrame>
  );
}

/** The same plan, but with the layers the plot room can switch on and off. */
export function PlotPlanArt(props: { dimensions: boolean; rooms: boolean; openings: boolean }) {
  return (
    <SheetFrame>
      <rect x="112" y="70" width="416" height="250" />
      <rect x="122" y="80" width="396" height="230" />
      <path d="M330 80v78M330 198v112M122 228h100M262 228h256" />

      <g strokeDasharray="4 4" opacity="0.85">
        <path d="M330 158a40 40 0 0 1 40 40" />
        <path d="M262 228a38 38 0 0 1-38-38" />
      </g>
      <path d="M330 158h40M262 228v-38" />

      <g opacity="0.85">
        <path d="M178 70v10M282 70v10M178 73h104M178 77h104" />
        <path d="M112 138h10M112 218h10M115 138v80M118 138v80" />
      </g>

      {props.rooms && (
        <g fill="currentColor" stroke="none">
          <text x="226" y="186" textAnchor="middle" fontFamily={SANS} fontSize="16" letterSpacing="3">
            LIVING
          </text>
          <text x="446" y="166" textAnchor="middle" fontFamily={SANS} fontSize="12" letterSpacing="2">
            KITCHEN
          </text>
          <text x="446" y="268" textAnchor="middle" fontFamily={SANS} fontSize="12" letterSpacing="2">
            BATH
          </text>
        </g>
      )}

      {props.openings && (
        <g fill="currentColor" stroke="none" fontFamily={MONO} fontSize="9" letterSpacing="1.5" opacity="0.6">
          <text x="344" y="152">D1 · 900</text>
          <text x="190" y="64">W1 · 1200</text>
        </g>
      )}

      {props.dimensions && (
        <>
          <g opacity="0.6">
            <path d="M112 350h416M112 344v12M528 344v12M226 350v-8M330 350v-8M446 350v-8" />
            <path d="M70 70v250M64 70h12M64 320h12" />
          </g>
          <g fill="currentColor" stroke="none" fontFamily={MONO} fontSize="10" letterSpacing="1.5" opacity="0.6">
            <text x="320" y="368" textAnchor="middle">
              8 400
            </text>
            <text x="52" y="195" textAnchor="middle" transform="rotate(-90 52 195)">
              4 800
            </text>
          </g>
        </>
      )}

      <g opacity="0.55">
        <circle cx="576" cy="92" r="16" />
        <path d="M576 108V78M570 86l6-8 6 8" />
      </g>
    </SheetFrame>
  );
}
