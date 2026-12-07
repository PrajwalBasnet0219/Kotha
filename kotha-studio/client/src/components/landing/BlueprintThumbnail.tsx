import { useEffect, useMemo, useState } from 'react';
import type { Floor, Pt } from '../../blueprint/types';
import type { BlueprintDoc } from '../../blueprint/types';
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
  for (const wall of floor.walls) { pts.push(wall.a, wall.b); }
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
      {floor.walls.map((wall) => (
        <line
          key={`w${wall.id}`}
          x1={wall.a.x} y1={wall.a.y} x2={wall.b.x} y2={wall.b.y}
          stroke="currentColor" strokeWidth={Math.max(vbW, vbH) * 0.003} strokeLinecap="square"
        />
      ))}
      {/* openings */}
      {floor.openings.map((opening) => {
        const wall = floor.walls.find((w) => w.id === opening.wallId);
        if (!wall) return null;
        const len = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
        if (!len) return null;
        const t = (opening.offset + (opening.width ?? 0) / 2) / len;
        const x = wall.a.x + (wall.b.x - wall.a.x) * t;
        const y = wall.a.y + (wall.b.y - wall.a.y) * t;
        return <circle key={`o${opening.id}`} cx={x} cy={y} r={Math.max(vbW, vbH) * 0.006} fill="currentColor" fillOpacity={0.5} />;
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
