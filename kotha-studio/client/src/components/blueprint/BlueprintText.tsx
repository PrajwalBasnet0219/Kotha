import { useId } from 'react';

type Props = {
  text?: string;
  /** Any CSS colour; defaults to the theme ink so it stays monochrome. */
  color?: string;
  background?: string;
  grid?: boolean;
  animate?: boolean;
  className?: string;
};

/**
 * A blueprint drafting text plate: hatched capitals, crosshairs and dimension
 * lines. The defaults read from the theme, so it is black-on-white in light
 * mode and white-on-black in dark mode.
 */
export default function BlueprintText({
  text = 'KOTHA',
  color = 'var(--ink)',
  background = 'var(--paper)',
  grid = true,
  animate = true,
  className,
}: Props) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, '');
  const uid = `bp${raw}`;
  const n = Math.max(1, text.length);
  const fs = 250;
  const W = n * 96;
  const x0 = 130;
  const base = 320;
  const top = base - fs * 0.7;
  const vw = W + 260;
  const vh = 460;
  const xr = x0 + W;

  const hatchA = `${uid}-ha`;
  const hatchB = `${uid}-hb`;
  const rough = `${uid}-rough`;
  const clip = `${uid}-clip`;
  const drawClass = `${uid}-draw`;
  const revealClass = `${uid}-reveal`;

  const sw = 1.6;
  const draw = (delay: number) => ({
    className: animate ? drawClass : undefined,
    style: animate ? { animationDelay: `${delay}s` } : undefined,
    pathLength: 1,
  });

  const HDim = ({ xa, xb, y, delay }: { xa: number; xb: number; y: number; delay: number }) => (
    <g stroke={color} strokeWidth={sw} fill="none" strokeLinecap="round">
      <line x1={xa} y1={y} x2={xb} y2={y} {...draw(delay)} />
      <line x1={xa} y1={y - 9} x2={xa} y2={y + 9} {...draw(delay)} />
      <line x1={xb} y1={y - 9} x2={xb} y2={y + 9} {...draw(delay)} />
    </g>
  );

  const Cross = ({ cx, cy }: { cx: number; cy: number }) => (
    <g stroke={color} strokeWidth={1.2} strokeDasharray="5 4" opacity={0.85}>
      <line x1={cx - 26} y1={cy} x2={cx + 26} y2={cy} />
      <line x1={cx} y1={cy - 26} x2={cx} y2={cy + 26} />
    </g>
  );

  const css = `
    @keyframes ${uid}-d { to { stroke-dashoffset: 0; } }
    @keyframes ${uid}-r { from { transform: scaleX(0); } to { transform: scaleX(1); } }
    .${drawClass} { stroke-dasharray: 1; stroke-dashoffset: 1; animation: ${uid}-d 1.3s ease-out forwards; }
    .${revealClass} { transform-box: fill-box; transform-origin: left center; animation: ${uid}-r 1.7s cubic-bezier(.4,0,.2,1) both; }
    @media (prefers-reduced-motion: reduce) {
      .${drawClass} { animation: none; stroke-dashoffset: 0; }
      .${revealClass} { animation: none; }
    }
  `;

  const textProps = {
    x: x0,
    y: base,
    fontSize: fs,
    fontFamily: "'Bebas Neue', 'Anton', 'Oswald', Impact, 'Arial Narrow', sans-serif",
    textLength: W,
    lengthAdjust: 'spacingAndGlyphs' as const,
  };

  return (
    <div
      className={className}
      style={{
        background,
        backgroundImage: grid
          ? 'linear-gradient(color-mix(in srgb, var(--ink) 8%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--ink) 8%, transparent) 1px, transparent 1px)'
          : undefined,
        backgroundSize: '34px 34px',
        width: '100%',
        lineHeight: 0,
      }}
    >
      <svg
        viewBox={`0 0 ${vw} ${vh}`}
        width="100%"
        role="img"
        aria-label={text}
        style={{ display: 'block' }}
      >
        <style>{css}</style>
        <defs>
          <pattern id={hatchA} patternUnits="userSpaceOnUse" width="8" height="8" patternTransform="rotate(62)">
            <line x1="0" y1="0" x2="0" y2="8" stroke={color} strokeWidth="3.4" />
          </pattern>
          <pattern id={hatchB} patternUnits="userSpaceOnUse" width="13" height="13" patternTransform="rotate(-18)">
            <line x1="0" y1="0" x2="0" y2="13" stroke={color} strokeWidth="1.6" opacity="0.75" />
          </pattern>
          <filter id={rough} x="-5%" y="-5%" width="110%" height="110%">
            <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="3" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="4" xChannelSelector="R" yChannelSelector="G" />
          </filter>
          <clipPath id={clip}>
            <rect className={animate ? revealClass : undefined} x={0} y={0} width={vw} height={vh} />
          </clipPath>
        </defs>

        <g clipPath={`url(#${clip})`}>
          <g filter={`url(#${rough})`}>
            <text {...textProps} fill={color} opacity={0.16}>{text}</text>
            <text {...textProps} fill={`url(#${hatchA})`}>{text}</text>
            <text {...textProps} fill={`url(#${hatchB})`}>{text}</text>
            <text {...textProps} fill="none" stroke={color} strokeWidth={1.3} opacity={0.9}>{text}</text>
          </g>
        </g>

        <Cross cx={x0 - 40} cy={top - 14} />
        <Cross cx={x0 - 40} cy={base + 14} />
        <Cross cx={xr + 40} cy={top - 14} />
        <Cross cx={xr + 40} cy={base + 14} />

        <HDim xa={x0 + W * 0.1} xb={x0 + W * 0.34} y={top - 34} delay={0.4} />
        <HDim xa={x0 + W * 0.56} xb={x0 + W * 0.74} y={top - 34} delay={0.7} />
        <HDim xa={x0 + W * 0.42} xb={x0 + W * 0.54} y={base + 40} delay={1.0} />
        <HDim xa={x0 + W * 0.7} xb={x0 + W * 0.92} y={base + 46} delay={1.2} />

        <g stroke={color} strokeWidth={sw} fill={color} strokeLinecap="round">
          <line x1={xr + 52} y1={top} x2={xr + 52} y2={base} {...draw(0.9)} fill="none" />
          <polygon points={`${xr + 52},${top} ${xr + 46},${top + 14} ${xr + 58},${top + 14}`} stroke="none" />
          <polygon points={`${xr + 52},${base} ${xr + 46},${base - 14} ${xr + 58},${base - 14}`} stroke="none" />
        </g>

        <g stroke={color} strokeWidth={1.3} fill="none" strokeDasharray="4 3" opacity={0.9}>
          <circle cx={x0 + W * 0.27} cy={base - 24} r={17} />
          <circle cx={x0 + W * 0.27} cy={base - 24} r={5} fill={color} stroke="none" />
        </g>

        <g stroke={color} strokeWidth={1.5} fill="none" opacity={0.95}>
          <path d={`M ${x0 + W * 0.505} ${base - 38} A 38 38 0 0 1 ${x0 + W * 0.505 + 38} ${base}`} />
          <line x1={x0 + W * 0.505} y1={base} x2={x0 + W * 0.505 + 56} y2={base} strokeDasharray="4 3" />
          <line x1={x0 + W * 0.505} y1={base - 38} x2={x0 + W * 0.505} y2={base} strokeDasharray="4 3" />
        </g>
      </svg>
    </div>
  );
}
