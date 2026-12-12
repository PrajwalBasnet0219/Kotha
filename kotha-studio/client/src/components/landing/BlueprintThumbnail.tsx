import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Floor, Pt } from '../../blueprint/types';
import type { BlueprintDoc } from '../../blueprint/types';
import {
  openingSpan,
  pointOnWall,
  polygonArea,
  polygonCentroid,
  wallSegmentsFor,
} from '../../blueprint/geometry';
import { readBlueprintDocument } from '../../blueprint/useBlueprint';
import type { Theme } from '../../lib/theme';
import { fetchSharedPlan } from '../../lib/studioSync';

const keyFor = (projectId: string) => `kotha:blueprint:${projectId}`;

type PlanPreview = {
  vbX: number;
  vbY: number;
  vbW: number;
  vbH: number;
  content: ReactNode;
};

function readFloor(projectId: string, projectName = ''): Floor | null {
  try {
    if (!window.localStorage.getItem(keyFor(projectId))) return null;
    const doc = readBlueprintDocument(projectId, projectName) as BlueprintDoc;
    return doc.floors?.[0] ?? null;
  } catch {
    return null;
  }
}

/** The real saved first-floor geometry, already scaled to its bounding box. */
function buildPlan(projectId: string, projectName = ''): PlanPreview | null {
  const floor = readFloor(projectId, projectName);
  if (!floor) return null;

  const pts: Pt[] = [];
  for (const wall of floor.walls) {
    pts.push(wall.a, wall.b);
    if (wall.curve) pts.push(wall.curve);
  }
  for (const room of floor.rooms) { pts.push(...room.points); }
  for (const piece of floor.furniture) {
    pts.push({ x: piece.x - piece.w / 2, y: piece.y - piece.d / 2 }, { x: piece.x + piece.w / 2, y: piece.y + piece.d / 2 });
  }
  if (pts.length === 0) return null;

  const xs = pts.map((p) => p.x); const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs); const maxX = Math.max(...xs);
  const minY = Math.min(...ys); const maxY = Math.max(...ys);
  const pad = Math.max(maxX - minX, maxY - minY, 1000) * 0.08 + 200;
  const vbX = minX - pad; const vbY = minY - pad;
  const vbW = (maxX - minX) + pad * 2 || 1000; const vbH = (maxY - minY) + pad * 2 || 1000;

  const unit = Math.max(vbW, vbH);
  const wallStroke = unit * 0.003;
  const thin = unit * 0.0012;
  const dimFont = unit * 0.02;
  const roomFont = unit * 0.016;
  const dimY = maxY + pad * 0.5;
  const dimX = minX - pad * 0.5;
  const tick = unit * 0.008;

  const content = (
    <>
      {/* rooms */}
      {floor.rooms.map((room) => (
        <polygon
          key={`r${room.id}`}
          points={room.points.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="currentColor"
          fillOpacity={0.05}
          stroke="currentColor"
          strokeOpacity={0.35}
          strokeWidth={unit * 0.002}
        />
      ))}

      {/* furniture */}
      {floor.furniture.map((piece) => (
        <rect
          key={`f${piece.id}`}
          x={piece.x - piece.w / 2}
          y={piece.y - piece.d / 2}
          width={piece.w}
          height={piece.d}
          fill="currentColor"
          fillOpacity={0.18}
          stroke="currentColor"
          strokeOpacity={0.4}
          strokeWidth={unit * 0.0015}
          transform={`rotate(${piece.rotation} ${piece.x} ${piece.y})`}
        />
      ))}

      {/* walls with real gaps at every opening */}
      {floor.walls.flatMap((wall) =>
        wallSegmentsFor(floor, wall).map(([from, to], index) => {
          const a = pointOnWall(wall, from);
          const b = pointOnWall(wall, to);
          return (
            <line
              key={`w${wall.id}-${index}`}
              x1={a.x} y1={a.y} x2={b.x} y2={b.y}
              stroke="currentColor"
              strokeWidth={wallStroke}
              strokeLinecap="square"
            />
          );
        }),
      )}

      {/* openings: door swings and window frames drawn from the real cuts */}
      {floor.openings.map((opening) => {
        const span = openingSpan(floor, opening);
        if (!span) return null;
        const { start, end, wall } = span;
        const len = Math.hypot(end.x - start.x, end.y - start.y) || opening.width;
        if (!len) return null;
        const ux = (end.x - start.x) / len;
        const uy = (end.y - start.y) / len;
        const nx = -uy;
        const ny = ux;
        const thickness = Math.max(60, wall.thickness ?? 120);
        const half = thickness / 2;

        if (opening.kind === 'window') {
          const a = { x: start.x + nx * half, y: start.y + ny * half };
          const b = { x: end.x + nx * half, y: end.y + ny * half };
          const c = { x: end.x - nx * half, y: end.y - ny * half };
          const d = { x: start.x - nx * half, y: start.y - ny * half };
          return (
            <g key={`o${opening.id}`}>
              <polygon
                points={`${a.x},${a.y} ${b.x},${b.y} ${c.x},${c.y} ${d.x},${d.y}`}
                fill="currentColor"
                fillOpacity={0.08}
                stroke="currentColor"
                strokeOpacity={0.6}
                strokeWidth={thin}
              />
              <line
                x1={start.x}
                y1={start.y}
                x2={end.x}
                y2={end.y}
                stroke="currentColor"
                strokeOpacity={0.5}
                strokeWidth={thin}
                strokeDasharray={`${thin * 4} ${thin * 4}`}
              />
            </g>
          );
        }

        const swing = opening.swing ?? 1;
        const leaf = {
          x: start.x + nx * swing * len,
          y: start.y + ny * swing * len,
        };
        const cross = (leaf.x - start.x) * (end.y - start.y) - (leaf.y - start.y) * (end.x - start.x);
        const sweep = cross > 0 ? 1 : 0;
        return (
          <g key={`o${opening.id}`} stroke="currentColor" fill="none">
            <line
              x1={start.x}
              y1={start.y}
              x2={leaf.x}
              y2={leaf.y}
              strokeOpacity={0.65}
              strokeWidth={wallStroke * 0.55}
              strokeLinecap="square"
            />
            <path
              d={`M ${leaf.x} ${leaf.y} A ${len} ${len} 0 0 ${sweep} ${end.x} ${end.y}`}
              strokeOpacity={0.45}
              strokeWidth={thin}
              strokeDasharray={`${thin * 5} ${thin * 4}`}
            />
            <line
              x1={start.x}
              y1={start.y}
              x2={end.x}
              y2={end.y}
              strokeOpacity={0.28}
              strokeWidth={thin}
            />
          </g>
        );
      })}

      {/* room names and real areas, sized to stay readable in a small card */}
      {floor.rooms.map((room) => {
        const area = Math.abs(polygonArea(room.points));
        if (area < 2_000_000) return null;
        const centre = polygonCentroid(room.points);
        const name = room.name?.trim() || 'Room';
        return (
          <g key={`label-${room.id}`} fill="currentColor" textAnchor="middle">
            <text
              x={centre.x}
              y={centre.y - roomFont * 0.15}
              fontFamily="IBM Plex Mono, monospace"
              fontSize={roomFont}
              letterSpacing={unit * 0.0012}
              opacity={0.58}
            >
              {name.toUpperCase()}
            </text>
            <text
              x={centre.x}
              y={centre.y + roomFont * 0.95}
              fontFamily="IBM Plex Mono, monospace"
              fontSize={roomFont * 0.8}
              letterSpacing={unit * 0.001}
              opacity={0.42}
            >
              {`${(area / 1_000_000).toFixed(2)} m²`}
            </text>
          </g>
        );
      })}

      {/* real overall dimensions in millimetres */}
      <g stroke="currentColor" strokeOpacity={0.42} strokeWidth={thin} fill="none">
        <line x1={minX} y1={maxY} x2={minX} y2={dimY} />
        <line x1={maxX} y1={maxY} x2={maxX} y2={dimY} />
        <line x1={minX} y1={dimY} x2={maxX} y2={dimY} />
        <line x1={minX} y1={dimY - tick} x2={minX} y2={dimY + tick} />
        <line x1={maxX} y1={dimY - tick} x2={maxX} y2={dimY + tick} />

        <line x1={minX} y1={minY} x2={dimX} y2={minY} />
        <line x1={minX} y1={maxY} x2={dimX} y2={maxY} />
        <line x1={dimX} y1={minY} x2={dimX} y2={maxY} />
        <line x1={dimX - tick} y1={minY} x2={dimX + tick} y2={minY} />
        <line x1={dimX - tick} y1={maxY} x2={dimX + tick} y2={maxY} />
      </g>
      <g fill="currentColor" fillOpacity={0.55} fontFamily="IBM Plex Mono, monospace">
        <text
          x={(minX + maxX) / 2}
          y={dimY + dimFont * 0.92}
          textAnchor="middle"
          fontSize={dimFont}
          letterSpacing={unit * 0.0012}
        >
          {`${Math.round(maxX - minX).toLocaleString()} mm`}
        </text>
        <text
          x={dimX - dimFont * 0.55}
          y={(minY + maxY) / 2}
          textAnchor="middle"
          fontSize={dimFont}
          letterSpacing={unit * 0.0012}
          transform={`rotate(-90 ${dimX - dimFont * 0.55} ${(minY + maxY) / 2})`}
        >
          {`${Math.round(maxY - minY).toLocaleString()} mm`}
        </text>
      </g>
    </>
  );

  return { vbX, vbY, vbW, vbH, content };
}

function renderSvg(projectId: string, projectName = '') {
  const plan = buildPlan(projectId, projectName);
  if (!plan) return null;

  // A data URL needs its own namespace and intrinsic size. Without them an
  // <img> cannot decode the drawing, and the DecayCard shader has no texture
  // to sample. The paper fill makes the sheet read as a drawing instead of
  // transparent pixels being treated as black by the shader.
  const intrinsicWidth = 1200;
  const intrinsicHeight = Math.max(1, Math.round(intrinsicWidth / (plan.vbW / plan.vbH)));

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${plan.vbX} ${plan.vbY} ${plan.vbW} ${plan.vbH}`}
      width={intrinsicWidth}
      height={intrinsicHeight}
      className="blueprint-thumbnail"
      aria-label={`Plan preview of ${projectName || projectId}`}
      preserveAspectRatio="xMidYMid meet"
    >
      <rect x={plan.vbX} y={plan.vbY} width={plan.vbW} height={plan.vbH} fill="var(--paper)" />
      {plan.content}
    </svg>
  );
}

/** Real sheet preview for market + library cards: renders the actual saved
 * blueprint (rooms, walls, furniture, openings), live-updates, view-only. */
export function BlueprintThumbnail({ projectId, projectName = '' }: { projectId: string; projectName?: string }) {
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    const bump = () => { if (alive) setRevision((n) => n + 1); };
    window.addEventListener('kotha:blueprint-changed', bump);
    window.addEventListener('kotha:remote-blueprint-changed', bump);
    window.addEventListener('kotha:db-changed', bump);
    window.addEventListener('storage', bump);
    void fetchSharedPlan(projectId).then(bump).catch(() => undefined);
    bump();
    return () => {
      alive = false;
      window.removeEventListener('kotha:blueprint-changed', bump);
      window.removeEventListener('kotha:remote-blueprint-changed', bump);
      window.removeEventListener('kotha:db-changed', bump);
      window.removeEventListener('storage', bump);
    };
  }, [projectId]);

  const svg = useMemo(() => renderSvg(projectId, projectName), [projectId, projectName, revision]);
  if (!svg) return <span className="blueprint-thumbnail blueprint-thumbnail--empty mono" aria-hidden="true">No sheet</span>;
  return svg;
}

/**
 * Standalone SVG data URL for canvas/WebGL consumers such as Showcase. The
 * plan is centred inside a sheet with the target card ratio so the DecayCard
 * shader receives the whole drawing instead of cover-cropping it.
 */
export function blueprintThumbnailSrc(
  projectId: string,
  projectName = '',
  aspect = 10 / 7,
  theme: Theme = 'light',
): string | null {
  const plan = buildPlan(projectId, projectName);
  if (!plan) return null;

  const paper = theme === 'dark' ? '#141412' : '#f1efe9';
  const ink = theme === 'dark' ? '#e9e6dd' : '#1a1917';
  const width = 1400;
  const height = Math.max(1, Math.round(width / aspect));
  // Keep the whole drawing (dimensions included) inside the card's
  // decorative 8.33% inset frame instead of running underneath it.
  const gutterX = Math.round(width * 0.115);
  const gutterY = Math.round(height * 0.115);
  const innerWidth = Math.max(1, width - gutterX * 2);
  const innerHeight = Math.max(1, height - gutterY * 2);

  const sheet = (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
    >
      <rect x={0} y={0} width={width} height={height} fill={paper} />
      <svg
        x={gutterX}
        y={gutterY}
        width={innerWidth}
        height={innerHeight}
        viewBox={`${plan.vbX} ${plan.vbY} ${plan.vbW} ${plan.vbH}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {plan.content}
      </svg>
    </svg>
  );

  const markup = renderToStaticMarkup(sheet).replaceAll('currentColor', ink);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

/** Pull the saved sheet, then render its first-floor blueprint preview. */
export async function fetchBlueprintThumbnailSrc(
  projectId: string,
  projectName = '',
  aspect = 10 / 7,
  theme: Theme = 'light',
): Promise<string | null> {
  await fetchSharedPlan(projectId).catch(() => undefined);
  return blueprintThumbnailSrc(projectId, projectName, aspect, theme);
}
