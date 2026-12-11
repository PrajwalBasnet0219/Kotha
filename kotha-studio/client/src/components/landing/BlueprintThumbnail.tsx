import { useEffect, useMemo, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Floor, Pt } from '../../blueprint/types';
import type { BlueprintDoc } from '../../blueprint/types';
import { pointOnWall, wallLength, wallSegmentsFor } from '../../blueprint/geometry';
import { readBlueprintDocument } from '../../blueprint/useBlueprint';
import { fetchSharedPlan } from '../../lib/studioSync';

const keyFor = (projectId: string) => `kotha:blueprint:${projectId}`;

function readFloor(projectId: string, projectName = ''): Floor | null {
  try {
    if (!window.localStorage.getItem(keyFor(projectId))) return null;
    const doc = readBlueprintDocument(projectId, projectName) as BlueprintDoc;
    return doc.floors?.[0] ?? null;
  } catch {
    return null;
  }
}

function renderSvg(projectId: string, projectName = '') {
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

  return (
    <svg viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`} className="blueprint-thumbnail" aria-label={`Plan preview of ${projectName || projectId}`} preserveAspectRatio="xMidYMid meet">
      {/* rooms */}
      {floor.rooms.map((room) => (
        <polygon
          key={`r${room.id}`}
          points={room.points.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="currentColor"
          fillOpacity={0.05}
          stroke="currentColor"
          strokeOpacity={0.35}
          strokeWidth={Math.max(vbW, vbH) * 0.002}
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
          strokeWidth={Math.max(vbW, vbH) * 0.0015}
          transform={`rotate(${piece.rotation} ${piece.x} ${piece.y})`}
        />
      ))}
      {/* walls */}
      {floor.walls.flatMap((wall) =>
        wallSegmentsFor(floor, wall).map(([from, to], index) => {
          const a = pointOnWall(wall, from);
          const b = pointOnWall(wall, to);
          return (
            <line
              key={`w${wall.id}-${index}`}
              x1={a.x} y1={a.y} x2={b.x} y2={b.y}
              stroke="currentColor" strokeWidth={Math.max(vbW, vbH) * 0.003} strokeLinecap="square"
            />
          );
        }),
      )}
      {/* openings */}
      {floor.openings.map((opening) => {
        const wall = floor.walls.find((w) => w.id === opening.wallId);
        if (!wall) return null;
        const len = wallLength(wall);
        if (!len) return null;
        const center = pointOnWall(wall, opening.offset);
        return <circle key={`o${opening.id}`} cx={center.x} cy={center.y} r={Math.max(vbW, vbH) * 0.006} fill="currentColor" fillOpacity={0.5} />;
      })}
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

/** Standalone SVG data URL for canvas/WebGL consumers such as Showcase. */
export function blueprintThumbnailSrc(projectId: string, projectName = ''): string | null {
  const svg = renderSvg(projectId, projectName);
  if (!svg) return null;
  const markup = renderToStaticMarkup(svg).replaceAll('currentColor', '#1a1917');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

/** Pull the saved sheet, then render its first-floor blueprint preview. */
export async function fetchBlueprintThumbnailSrc(projectId: string, projectName = ''): Promise<string | null> {
  await fetchSharedPlan(projectId).catch(() => undefined);
  return blueprintThumbnailSrc(projectId, projectName);
}

async function fetchBlueprintDocumentSnapshot(projectId: string, projectName = ''): Promise<string | null> {
  await fetchSharedPlan(projectId).catch(() => undefined);
  try {
    if (!window.localStorage.getItem(keyFor(projectId))) return null;
    return JSON.stringify(readBlueprintDocument(projectId, projectName), null, 2);
  } catch {
    return null;
  }
}

/** Real saved-document JSON preview for output panels. */
export function BlueprintSnapshot({ projectId, projectName = '' }: { projectId: string; projectName?: string }) {
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let alive = true;
    setChecked(false);
    void fetchBlueprintDocumentSnapshot(projectId, projectName).then((value) => {
      if (!alive) return;
      setSnapshot(value);
      setChecked(true);
    });
    return () => {
      alive = false;
    };
  }, [projectId, projectName]);

  if (!checked) return <span className="plotroom__empty mono">Loading…</span>;
  if (!snapshot) return <span className="plotroom__empty mono">No sheet</span>;
  return <pre className="plotroom__code-block mono">{snapshot}</pre>;
}
