import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Product } from '../../lib/store';
import {
  DEFAULT_WALL_THICKNESS,
  GRID,
  MIN_WALL,
  dist,
  estimate,
  isCurvedWall,
  openingSpan,
  pointInPolygon,
  pointOnWall,
  polygonArea,
  polygonCentroid,
  projectOnWall,
  snap,
  snapPt,
  validateFurniture,
  validateOpening,
  wallAngle,
  wallAngleAt,
  wallControlPoint,
  wallLength,
  wallSegmentsFor,
  visibleWalls,
} from '../../blueprint/geometry';
import type { Floor, FurnitureItem, Human, Note, Opening, Pt, Room, Tool, Wall } from '../../blueprint/types';
import { uid } from '../../lib/store';
import { readDesignDefaults } from '../../blueprint/designDefaults';
import { useTheme } from '../../lib/theme';
import { reducedMotion } from '../../lib/motion';
import Crosshair from '../reactbits/Crosshair';

export type Selection =
  | { kind: 'wall'; id: string }
  | { kind: 'room'; id: string }
  | { kind: 'opening'; id: string }
  | { kind: 'furniture'; id: string }
  | { kind: 'note'; id: string }
  | { kind: 'human'; id: string }
  | null;

export type RemoteCursor = {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  floorId?: string;
  tool?: string;
};

type LayerState = {
  grid: boolean;
  walls: boolean;
  openings: boolean;
  furniture: boolean;
  rooms: boolean;
  dimensions: boolean;
  clearances: boolean;
};

type PlanCanvasProps = {
  floor: Floor;
  /** underlays stuff */
  underlays?: Floor[];
  tool: Tool;
  selected: Selection;
  layers: LayerState;
  activeProduct: Product | null;
  /** highlight stuff */
  highlight?: string[];
  /** error ids stuff */
  errorIds?: string[];
  /** hide annotations stuff */
  hideAnnotations?: boolean;
  onSelect: (selection: Selection) => void;
  onHighlight: (ids: string[]) => void;
  onChange: (updater: (floor: Floor) => Floor) => void;
  onStatus: (message: string, tone?: 'ok' | 'error' | 'info') => void;
  onRequestTool?: (tool: Tool) => void;
  /** place block stuff */
  onPlaceBlock?: (point: Pt) => void;
  /** drop product stuff */
  onDropProduct?: (point: Pt, productId: string) => void;
  /** fit signal stuff */
  fitSignal?: number;
  /** cursors stuff */
  cursors?: RemoteCursor[];
  onCursorMove?: (point: Pt) => void;
};

type WallPreview = { a: Pt; b: Pt; curve?: Pt };

type Drag =
  | { kind: 'furniture'; id: string; start: Pt; origin: { x: number; y: number }; preview: FurnitureItem; moved: boolean }
  | { kind: 'opening'; id: string; wallId: string; startOffset: number; preview: number; moved: boolean }
  | { kind: 'wall'; id: string; start: Pt; preview: WallPreview; moved: boolean }
  | { kind: 'curve'; id: string; preview: Pt; moved: boolean }
  | { kind: 'room'; id: string; start: Pt; preview: Pt[]; startPoints: Pt[]; moved: boolean }
  | { kind: 'note'; id: string; start: Pt; origin: Pt; preview: Pt; moved: boolean }
  | { kind: 'human'; id: string; start: Pt; origin: Pt; preview: Pt; moved: boolean }
  | { kind: 'marquee'; start: Pt; current: Pt; moved: boolean }
  | { kind: 'pan'; startClient: Pt; startCenter: Pt };

const zip = 'kotha-' + Math.random().toString(36).slice(2, 8);

/** Distances in plan millimetres. */
function distanceToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

function nearestWall(floor: Floor, p: Pt): { wall: Wall; offset: number; distance: number } | null {
  let best: { wall: Wall; offset: number; distance: number } | null = null;
  for (const wall of floor.walls) {
    const hit = projectOnWall(wall, p);
    if (!best || hit.distance < best.distance) best = { wall, ...hit };
  }
  if (!best || best.distance > 420) return null;
  return best;
}

function roomForPoint(floor: Floor, p: Pt): Room | null {
  return floor.rooms.find((room) => pointInPolygon(p, room.points)) ?? null;
}

/** snap hit stuff */
type SnapHit = { point: Pt; kind: 'end' | 'mid' | 'int' | 'perp' };

function segmentCross(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const denominator = r.x * s.y - r.y * s.x;
  if (Math.abs(denominator) < 1e-9) return null;
  const q = { x: c.x - a.x, y: c.y - a.y };
  const t = (q.x * s.y - q.y * s.x) / denominator;
  const u = (q.x * r.y - q.y * r.x) / denominator;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: a.x + r.x * t, y: a.y + r.y * t };
}

function nearestSnap(floor: Floor, p: Pt, tolerance = 320): SnapHit | null {
  let best: { point: Pt; kind: SnapHit['kind']; distance: number } | null = null;
  const consider = (point: Pt, kind: SnapHit['kind'], bias: number) => {
    const distance = dist(p, point) + bias;
    if (distance <= tolerance && (!best || distance < best.distance)) {
      best = { point, kind, distance };
    }
  };
  for (const wall of floor.walls) {
    consider(wall.a, 'end', 0);
    consider(wall.b, 'end', 0);
    consider({ x: (wall.a.x + wall.b.x) / 2, y: (wall.a.y + wall.b.y) / 2 }, 'mid', 40);
  }
  for (let i = 0; i < floor.walls.length; i++) {
    for (let j = i + 1; j < floor.walls.length; j++) {
      const crossing = segmentCross(
        floor.walls[i].a,
        floor.walls[i].b,
        floor.walls[j].a,
        floor.walls[j].b,
      );
      if (crossing) consider(crossing, 'int', 8);
    }
  }
  for (const wall of floor.walls) {
    const hit = projectOnWall(wall, p);
    if (hit.offset < 0 || hit.offset > wallLength(wall)) continue;
    consider(pointOnWall(wall, hit.offset), 'perp', 70);
  }
  return best ? { point: (best as { point: Pt }).point, kind: (best as { kind: SnapHit['kind'] }).kind } : null;
}

function snapEndpoint(floor: Floor, p: Pt, tolerance = 320): Pt {
  return nearestSnap(floor, p, tolerance)?.point ?? p;
}

const samePoint = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1;

function sameWall(a: Wall, b: Wall): boolean {
  const forward = samePoint(a.a, b.a) && samePoint(a.b, b.b);
  const reverse = samePoint(a.a, b.b) && samePoint(a.b, b.a);
  if (!forward && !reverse) return false;
  const curvedA = isCurvedWall(a);
  if (curvedA !== isCurvedWall(b)) return false;
  return !curvedA || samePoint(wallControlPoint(a), wallControlPoint(b));
}

function translateWall(wall: Wall, dx: number, dy: number): Wall {
  const moved = (point: Pt): Pt => ({ x: point.x + dx, y: point.y + dy });
  return { ...wall, a: moved(wall.a), b: moved(wall.b), ...(wall.curve ? { curve: moved(wall.curve) } : {}) };
}

function pointOnRoomBoundary(room: Room, point: Pt): boolean {
  if (room.points.some((origin) => samePoint(origin, point))) return true;
  return room.points.some((a, index) => distanceToSegment(point, a, room.points[(index + 1) % room.points.length]) < 1);
}

function wallOnRoomBoundary(room: Room, wall: Wall): boolean {
  return pointOnRoomBoundary(room, wall.a) && pointOnRoomBoundary(room, wall.b);
}

/** exclusive room wall stuff */
function exclusiveRoomWallIds(floor: Floor, roomId: string): Set<string> {
  const room = floor.rooms.find((entry) => entry.id === roomId);
  const ids = new Set<string>();
  if (!room || room.points.length < 3) return ids;
  const otherRooms = floor.rooms.filter((entry) => entry.id !== roomId);
  for (const wall of floor.walls) {
    if (!wallOnRoomBoundary(room, wall)) continue;
    if (otherRooms.some((other) => wallOnRoomBoundary(other, wall))) continue;
    if (floor.walls.some((other) => other.id !== wall.id && sameWall(other, wall))) continue;
    ids.add(wall.id);
  }
  return ids;
}

function segmentsForWall(floor: Floor, wall: Wall): Array<[Pt, Pt]> {
  return wallSegmentsFor(floor, wall).map(([from, to]) => [
    pointOnWall(wall, from),
    pointOnWall(wall, to),
  ]);
}

function outwardNormal(wall: Wall, floor: Floor): Pt {
  const angle = wallAngle(wall);
  const normal = { x: -Math.sin(angle), y: Math.cos(angle) };
  const mid = pointOnWall(wall, wallLength(wall) / 2);
  const room = floor.rooms.find((entry) => pointInPolygon(mid, entry.points));
  if (room) {
    const c = polygonCentroid(room.points);
    if ((c.x - mid.x) * normal.x + (c.y - mid.y) * normal.y > 0) {
      return { x: -normal.x, y: -normal.y };
    }
  }
  return normal;
}

/** furniture symbol stuff */
function FurnitureSymbol({
  item,
  invalid,
  selected,
  highlighted,
}: {
  item: FurnitureItem;
  invalid: boolean;
  selected: boolean;
  highlighted: boolean;
}) {
  const w = item.w;
  const d = item.d;
  const ink = invalid ? '#b3261e' : 'var(--ink)';
  const soft = 'var(--ink-38, #999)';
  const base = {
    fill: 'var(--paper, #fff)',
    fillOpacity: 0.94,
    stroke: ink,
    strokeWidth: selected || highlighted ? 26 : 16,
  };
  const category = item.category.toLowerCase();
  const halfW = w / 2;
  const halfD = d / 2;

  let shape: React.ReactNode;
  if (category.includes('seating')) {
    const back = Math.max(60, d * 0.2);
    const arm = Math.max(50, w * 0.12);
    shape = (
      <>
        <rect x={-halfW} y={-halfD} width={w} height={d} rx={Math.min(70, d * 0.12)} {...base} />
        <rect x={-halfW} y={-halfD} width={w} height={back} rx={30} fill="var(--ink)" fillOpacity={0.14} stroke="none" />
        <rect x={-halfW} y={-halfD} width={arm} height={d} rx={26} fill="var(--ink)" fillOpacity={0.08} stroke="none" />
        <rect x={halfW - arm} y={-halfD} width={arm} height={d} rx={26} fill="var(--ink)" fillOpacity={0.08} stroke="none" />
        <line x1={-halfW + arm} y1={-halfD + back} x2={halfW - arm} y2={-halfD + back} stroke={soft} strokeWidth={10} />
        <line x1={0} y1={-halfD + back} x2={0} y2={halfD} stroke={soft} strokeWidth={8} />
      </>
    );
  } else if (category.includes('table')) {
    const leg = Math.min(70, w * 0.06);
    shape = (
      <>
        <rect x={-halfW} y={-halfD} width={w} height={d} rx={Math.min(50, d * 0.1)} {...base} />
        <rect x={-halfW + 60} y={-halfD + 60} width={w - 120} height={d - 120} rx={20} fill="none" stroke={soft} strokeWidth={8} />
        {[
          [-halfW + leg, -halfD + leg],
          [halfW - leg, -halfD + leg],
          [-halfW + leg, halfD - leg],
          [halfW - leg, halfD - leg],
        ].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={leg * 0.5} fill="var(--ink)" fillOpacity={0.22} />
        ))}
      </>
    );
  } else if (category.includes('storage')) {
    shape = (
      <>
        <rect x={-halfW} y={-halfD} width={w} height={d} rx={30} {...base} />
        <line x1={0} y1={-halfD} x2={0} y2={halfD} stroke={soft} strokeWidth={10} />
        <line x1={-halfW + 50} y1={0} x2={-50} y2={0} stroke={soft} strokeWidth={8} strokeDasharray="40 30" />
        <line x1={50} y1={0} x2={halfW - 50} y2={0} stroke={soft} strokeWidth={8} strokeDasharray="40 30" />
      </>
    );
  } else if (category.includes('light')) {
    const r = Math.min(halfW, halfD);
    shape = (
      <>
        <circle cx={0} cy={0} r={r} {...base} />
        <circle cx={0} cy={0} r={r * 0.45} fill="none" stroke={soft} strokeWidth={8} />
        <line x1={-r * 1.35} y1={0} x2={r * 1.35} y2={0} stroke={soft} strokeWidth={7} />
        <line x1={0} y1={-r * 1.35} x2={0} y2={r * 1.35} stroke={soft} strokeWidth={7} />
      </>
    );
  } else if (category.includes('plant')) {
    const r = Math.min(halfW, halfD);
    shape = (
      <>
        <circle cx={0} cy={0} r={r} {...base} />
        <path d={`M 0 ${r * 0.65} C ${-r * 0.8} ${r * 0.1}, ${-r * 0.3} ${-r * 0.75}, 0 ${-r * 0.9}`} fill="none" stroke={soft} strokeWidth={10} strokeLinecap="round" />
        <path d={`M 0 ${r * 0.65} C ${r * 0.8} ${r * 0.1}, ${r * 0.35} ${-r * 0.7}, 0 ${-r * 0.9}`} fill="none" stroke={soft} strokeWidth={10} strokeLinecap="round" />
        <path d={`M 0 ${r * 0.6} V ${-r * 0.35}`} stroke={soft} strokeWidth={8} strokeLinecap="round" />
      </>
    );
  } else if (category.includes('textile')) {
    shape = (
      <>
        <rect x={-halfW} y={-halfD} width={w} height={d} rx={Math.min(30, d * 0.08)} {...base} />
        {[-0.25, 0, 0.25].map((t) => (
          <path
            key={t}
            d={`M ${-halfW + 50} ${halfD * t} q ${w / 8} ${-d * 0.08} ${w / 4} 0 t ${w / 4} 0 t ${w / 4} 0 t ${w / 4} 0`}
            fill="none"
            stroke={soft}
            strokeWidth={8}
          />
        ))}
      </>
    );
  } else {
    shape = (
      <>
        <rect x={-halfW} y={-halfD} width={w} height={d} rx={40} {...base} />
        <line x1={-halfW} y1={-halfD} x2={halfW} y2={halfD} stroke={soft} strokeWidth={8} />
        <line x1={halfW} y1={-halfD} x2={-halfW} y2={halfD} stroke={soft} strokeWidth={8} />
      </>
    );
  }

  return <>{shape}</>;
}

/** stair symbol stuff */
function StairSymbol({ points }: { points: Pt[] }) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const horizontal = x1 - x0 >= y1 - y0;
  const length = horizontal ? x1 - x0 : y1 - y0;
  const treads = Math.max(3, Math.min(16, Math.round(length / 280)));
  const lines = Array.from({ length: treads - 1 }, (_, i) => {
    const t = (i + 1) / treads;
    return horizontal ? (
      <line key={i} x1={x0 + length * t} y1={y0} x2={x0 + length * t} y2={y1} stroke="var(--ink)" strokeWidth={10} opacity={0.4} />
    ) : (
      <line key={i} x1={x0} y1={y0 + length * t} x2={x1} y2={y0 + length * t} stroke="var(--ink)" strokeWidth={10} opacity={0.4} />
    );
  });
  const arrow = horizontal
    ? { x1: x0 + length * 0.16, y1: (y0 + y1) / 2, x2: x0 + length * 0.84, y2: (y0 + y1) / 2 }
    : { x1: (x0 + x1) / 2, y1: y1 - length * 0.16, x2: (x0 + x1) / 2, y2: y0 + length * 0.16 };
  const angle = Math.atan2(arrow.y2 - arrow.y1, arrow.x2 - arrow.x1);
  const head = 320;
  return (
    <g style={{ pointerEvents: 'none' }}>
      {lines}
      <line x1={arrow.x1} y1={arrow.y1} x2={arrow.x2} y2={arrow.y2} stroke="var(--ink)" strokeWidth={16} opacity={0.6} />
      <polygon
        points={`${arrow.x2},${arrow.y2} ${arrow.x2 - head * Math.cos(angle - 0.4)},${arrow.y2 - head * Math.sin(angle - 0.4)} ${arrow.x2 - head * Math.cos(angle + 0.4)},${arrow.y2 - head * Math.sin(angle + 0.4)}`}
        fill="var(--ink)"
        opacity={0.6}
      />
      <text
        x={(arrow.x1 + arrow.x2) / 2}
        y={(arrow.y1 + arrow.y2) / 2 - 160}
        textAnchor="middle"
        fontSize={360}
        fontWeight={600}
        fill="var(--ink)"
        opacity={0.55}
      >
        UP
      </text>
    </g>
  );
}

export function PlanCanvas({
  floor,
  underlays = [],
  tool,
  selected,
  layers,
  activeProduct,
  highlight = [],
  errorIds = [],
  hideAnnotations = false,
  onSelect,
  onHighlight,
  onChange,
  onStatus,
  onRequestTool,
  onPlaceBlock,
  onDropProduct,
  fitSignal = 0,
  cursors = [],
  onCursorMove,
}: PlanCanvasProps) {
  const theme = useTheme();
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 620 });
  const [center, setCenter] = useState<Pt>({ x: 2100, y: 1800 });
  const [zoom, setZoom] = useState(0.12);
  const [draft, setDraft] = useState<Pt[]>([]);
  const [hover, setHover] = useState<Pt | null>(null);
  /** object pointer outlined stuff */
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [rectStart, setRectStart] = useState<Pt | null>(null);
  // click vs drag stuff
  const rectAnchor = useRef<{ x: number; y: number } | null>(null);

  // fresh tool stuff
  useEffect(() => {
    setDraft([]);
    setRectStart(null);
    rectAnchor.current = null;
  }, [tool]);
  const [measureStart, setMeasureStart] = useState<Pt | null>(null);
  const [measureEnd, setMeasureEnd] = useState<Pt | null>(null);
  const [sketchDraft, setSketchDraft] = useState<Pt[]>([]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const space = useRef(false);
  const didFit = useRef(false);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver(() => {
      setSize({ w: wrap.clientWidth, h: wrap.clientHeight });
    });
    observer.observe(wrap);
    setSize({ w: wrap.clientWidth, h: wrap.clientHeight });
    return () => observer.disconnect();
  }, []);

  const viewW = size.w / zoom;
  const viewH = size.h / zoom;
  const view = { x: center.x - viewW / 2, y: center.y - viewH / 2, w: viewW, h: viewH };

  const fit = useCallback(() => {
    const points: Pt[] = [];
    floor.walls.forEach((wall) => {
      points.push(wall.a, wall.b);
      if (wall.curve) points.push(wall.curve);
    });
    floor.rooms.forEach((room) => points.push(...room.points));
    if (points.length === 0) {
      setCenter({ x: 2100, y: 1800 });
      setZoom(0.12);
      return;
    }
    const minX = Math.min(...points.map((p) => p.x));
    const maxX = Math.max(...points.map((p) => p.x));
    const minY = Math.min(...points.map((p) => p.y));
    const maxY = Math.max(...points.map((p) => p.y));
    const w = Math.max(1200, maxX - minX);
    const h = Math.max(1200, maxY - minY);
    const z = Math.min((size.w - 120) / (w * 1.35), (size.h - 120) / (h * 1.35));
    setCenter({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 });
    setZoom(Math.max(0.02, Math.min(1.2, z)));
  }, [floor.rooms, floor.walls, size.h, size.w]);

  useEffect(() => {
    if (didFit.current || size.w < 50) return;
    didFit.current = true;
    fit();
  }, [fit, size.w]);

  const lastFit = useRef(0);
  useEffect(() => {
    if (fitSignal === lastFit.current) return;
    lastFit.current = fitSignal;
    if (fitSignal > 0) fit();
  }, [fit, fitSignal]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'Space') space.current = event.type === 'keydown';
      if (event.type !== 'keydown') return;
      const target = event.target as HTMLElement | null;
      if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
      const panStep = size.w / zoom * 0.12;
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [-panStep, 0],
        ArrowRight: [panStep, 0],
        ArrowUp: [0, -panStep],
        ArrowDown: [0, panStep],
      };
      const move = moves[event.key];
      if (move) {
        event.preventDefault();
        setCenter((current) => ({ x: current.x + move[0], y: current.y + move[1] }));
        return;
      }
      if (event.key === 'Home') {
        event.preventDefault();
        fit();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    };
  }, [fit, size.w, zoom]);

  // wheel zoom listener
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const handler = (event: WheelEvent) => {
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      const scale = rect.width / (svg.clientWidth || rect.width || 1);
      const px = event.clientX - rect.left - rect.width / 2;
      const py = event.clientY - rect.top - rect.height / 2;
      const before = { x: center.x + px / (zoom * scale), y: center.y + py / (zoom * scale) };
      const factor = Math.exp(-event.deltaY * 0.0014);
      const nextZoom = Math.max(0.01, Math.min(2.5, zoom * factor));
      setZoom(nextZoom);
      setCenter({ x: before.x - px / (nextZoom * scale), y: before.y - py / (nextZoom * scale) });
    };
    svg.addEventListener('wheel', handler, { passive: false });
    return () => svg.removeEventListener('wheel', handler);
  }, [center, zoom]);

  const toWorld = useCallback(
    (event: { clientX: number; clientY: number }): Pt => {
      const svg = svgRef.current;
      if (!svg) return { x: 0, y: 0 };
      const rect = svg.getBoundingClientRect();
      const scale = rect.width / (svg.clientWidth || rect.width || 1);
      return {
        x: center.x + (event.clientX - rect.left - rect.width / 2) / (zoom * scale),
        y: center.y + (event.clientY - rect.top - rect.height / 2) / (zoom * scale),
      };
    },
    [center, zoom],
  );

  const snapWithAngle = (last: Pt, raw: Pt): Pt => {
    const angle = Math.atan2(raw.y - last.y, raw.x - last.x);
    const snapped = Math.round(angle / (Math.PI / 12)) * (Math.PI / 12);
    const distance = Math.max(GRID, snap(dist(last, raw)));
    const point = {
      x: snap(last.x + Math.cos(snapped) * distance),
      y: snap(last.y + Math.sin(snapped) * distance),
    };
    // Snap to nearby corners.
    const endpoint = snapEndpoint(floor, point);
    return dist(endpoint, last) >= MIN_WALL ? endpoint : point;
  };

  const commitFloor = (updater: (current: Floor) => Floor) => onChange(updater);

  /** erase sketches stuff */
  const eraseSketchesAt = (p: Pt) => {
    const radius = 150;
    const hit = (floor.sketches ?? []).filter((sketch) => {
      const points = sketch.points;
      if (points.length === 0) return false;
      if (points.length === 1) return dist(p, points[0]) <= radius;
      return points.some((point, index) => index > 0 && distanceToSegment(p, points[index - 1], point) <= radius);
    });
    if (hit.length === 0) return;
    const doomed = new Set(hit.map((sketch) => sketch.id));
    commitFloor((current) => ({
      ...current,
      sketches: (current.sketches ?? []).filter((sketch) => !doomed.has(sketch.id)),
    }));
    onStatus(hit.length === 1 ? 'Sketch erased.' : `${hit.length} sketches erased.`, 'ok');
  };

  const finishWallRun = (points: Pt[]) => {
    if (points.length < 2) {
      setDraft([]);
      return;
    }
    const clean = points.filter((p, i) => i === 0 || dist(p, points[i - 1]) >= MIN_WALL);
    if (clean.length < 2) {
      onStatus(`Walls need at least ${MIN_WALL} mm between points.`, 'error');
      setDraft([]);
      return;
    }
    const closed = clean.length >= 4 && dist(clean[0], clean[clean.length - 1]) < 400;
    const loop = closed ? clean.slice(0, -1) : clean;
    const walls: Wall[] = [];
    for (let i = 0; i < loop.length - 1; i++) {
      walls.push({ id: uid('wall'), a: loop[i], b: loop[i + 1], thickness: DEFAULT_WALL_THICKNESS });
    }
    if (closed) {
      walls.push({ id: uid('wall'), a: loop[loop.length - 1], b: loop[0], thickness: DEFAULT_WALL_THICKNESS });
    }
    commitFloor((current) => {
      // shared wall drawn once
      const added = walls.filter((wall) => !current.walls.some((existing) => sameWall(existing, wall)));
      const knownRooms = closed
        ? current.rooms.some(
            (room) =>
              room.points.length === loop.length &&
              room.points.every((point, index) => samePoint(point, loop[index])),
          )
        : false;
      return {
        ...current,
        walls: [...current.walls, ...added],
        rooms: closed && !knownRooms
          ? [...current.rooms, { id: uid('room'), name: `Room ${current.rooms.length + 1}`, kind: 'room', points: loop }]
          : current.rooms,
      };
    });
    onStatus(closed ? `Closed room added — ${loop.length} walls.` : `${walls.length} wall run${walls.length === 1 ? '' : 's'} added.`, 'ok');
    setDraft([]);
  };

  const finishRect = (a: Pt, b: Pt) => {
    const x1 = Math.min(a.x, b.x);
    const x2 = Math.max(a.x, b.x);
    const y1 = Math.min(a.y, b.y);
    const y2 = Math.max(a.y, b.y);
    if (x2 - x1 < MIN_WALL || y2 - y1 < MIN_WALL) {
      onStatus(`A room needs at least ${MIN_WALL} mm on both sides.`, 'error');
      return;
    }
    const points: Pt[] = [
      { x: x1, y: y1 },
      { x: x2, y: y1 },
      { x: x2, y: y2 },
      { x: x1, y: y2 },
    ];
    const walls: Wall[] = points.map((p, i) => ({
      id: uid('wall'),
      a: p,
      b: points[(i + 1) % points.length],
      thickness: DEFAULT_WALL_THICKNESS,
    }));
    const name = tool === 'balcony' ? `Balcony ${floor.rooms.filter((room) => room.kind === 'balcony').length + 1}` : `Room ${floor.rooms.filter((room) => room.kind === 'room').length + 1}`;
    const kind = tool === 'stair' ? 'stair' : tool === 'balcony' ? 'balcony' : 'room';
    commitFloor((current) => {
      const added = kind === 'balcony'
        ? []
        : walls.filter((wall) => !current.walls.some((existing) => sameWall(existing, wall)));
      return {
        ...current,
        walls: [...current.walls, ...added],
        rooms: [...current.rooms, { id: uid('room'), name, kind, points }],
      };
    });
    onStatus(
      kind === 'balcony'
        ? `Balcony added — ${((x2 - x1) * (y2 - y1) / 1_000_000).toFixed(2)} m² outdoors. Add a door on the wall behind it.`
        : `${kind === 'stair' ? 'Stair void' : 'Room'} added — ${((x2 - x1) * (y2 - y1) / 1_000_000).toFixed(2)} m².`,
      'ok',
    );
  };

  const placeOpening = (p: Pt, kind: 'door' | 'window') => {
    const hit = nearestWall(floor, p);
    if (!hit) {
      onStatus('Click directly on a wall to place an opening.', 'error');
      return;
    }
    const width = kind === 'door' ? 900 : 1200;
    const offset = snap(hit.offset, 50);
    const check = validateOpening(floor, hit.wall.id, offset, width);
    if (!check.ok) {
      onStatus(check.reason, 'error');
      return;
    }
    const opening: Opening = {
      id: uid('opening'),
      wallId: hit.wall.id,
      kind,
      offset,
      width,
      height: kind === 'door' ? 2100 : 1350,
      sill: kind === 'door' ? 0 : 900,
      swing: 1,
      style: kind === 'door' ? 'single' : 'casement',
      panels: kind === 'door' ? 1 : 2,
    };
    commitFloor((current) => ({ ...current, openings: [...current.openings, opening] }));
    onSelect({ kind: 'opening', id: opening.id });
    onStatus(`${kind === 'door' ? 'Door' : 'Window'} placed — ${width} mm wide.`, 'ok');
  };

  const placeFurniture = (p: Pt) => {    if (!activeProduct) {
      onStatus('Choose a piece from the catalogue first.', 'info');
      return;
    }
    const item: FurnitureItem = {
      id: uid('piece'),
      productId: activeProduct.id,
      name: activeProduct.name,
      category: activeProduct.category,
      x: p.x,
      y: p.y,
      w: activeProduct.w,
      d: activeProduct.d,
      h: activeProduct.h,
      rotation: 0,
    };
    const check = validateFurniture(floor, item);
    if (!check.ok) {
      onStatus(check.reason, 'error');
      return;
    }
    commitFloor((current) => ({ ...current, furniture: [...current.furniture, item] }));
    onSelect({ kind: 'furniture', id: item.id });
    onStatus(`${item.name} placed inside ${roomForPoint(floor, p)?.name ?? 'the room'}.`, 'ok');
  };

  const placeNote = (p: Pt) => {
    const text = window.prompt('Annotation text');
    if (!text || !text.trim()) {
      onStatus('Annotation cancelled.', 'info');
      return;
    }
    const note: Note = { id: uid('note'), x: p.x, y: p.y, text: text.trim() };
    commitFloor((current) => ({ ...current, notes: [...(current.notes ?? []), note] }));
    onSelect({ kind: 'note', id: note.id });
    onStatus('Annotation added — drag it, or edit it in the panel.', 'ok');
  };

  const placeHuman = (p: Pt) => {
    const human: Human = {
      id: uid('human'),
      x: p.x,
      y: p.y,
      height: readDesignDefaults().humanHeight,
      rotation: 0,
    };
    commitFloor((current) => ({ ...current, humans: [...(current.humans ?? []), human] }));
    onSelect({ kind: 'human', id: human.id });
    onStatus('Scale figure placed — drag it, or set the height in the panel.', 'ok');
  };

  const onBackgroundPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    const wantsPan =
      event.button === 1 ||
      space.current ||
      tool === 'pan' ||
      (event.pointerType === 'touch' && tool === 'select');
    if (wantsPan) {
      event.preventDefault();
      setDrag({ kind: 'pan', startClient: { x: event.clientX, y: event.clientY }, startCenter: center });
      (event.currentTarget as Element).setPointerCapture(event.pointerId);
      return;
    }
    const p = snapEndpoint(floor, snapPt(toWorld(event)));
    if (tool === 'sketch') {
      setSketchDraft([p]);
      (event.currentTarget as Element).setPointerCapture(event.pointerId);
      return;
    }
    if (tool === 'eraser') {
      eraseSketchesAt(toWorld(event));
      (event.currentTarget as Element).setPointerCapture(event.pointerId);
      return;
    }
    if (tool === 'wall') {
      if (draft.length === 0) {
        setDraft([p]);
        return;
      }
      if (dist(p, draft[0]) < 350 && draft.length >= 3) {
        finishWallRun([...draft, draft[0]]);
        return;
      }
      const next = snapWithAngle(draft[draft.length - 1], toWorld(event));
      if (dist(next, draft[draft.length - 1]) < MIN_WALL) {
        onStatus(`Walls need at least ${MIN_WALL} mm between points.`, 'error');
        return;
      }
      setDraft([...draft, next]);
      return;
    }
    if (tool === 'room') {
      // polygon points stuff
      if (draft.length > 0) {
        if (dist(p, draft[0]) < 350 && draft.length >= 3) {
          finishWallRun([...draft, draft[0]]);
          return;
        }
        if (dist(p, draft[draft.length - 1]) < MIN_WALL) {
          onStatus(`Walls need at least ${MIN_WALL} mm between points.`, 'error');
          return;
        }
        setDraft([...draft, p]);
        return;
      }
      setRectStart(p);
      rectAnchor.current = { x: event.clientX, y: event.clientY };
      setHover(p);
      return;
    }
    if (tool === 'stair' || tool === 'balcony') {
      setRectStart(p);
      setHover(p);
      return;
    }
    if (tool === 'measure') {
      setMeasureStart(p);
      setMeasureEnd(p);
      (event.currentTarget as Element).setPointerCapture(event.pointerId);
      return;
    }
    if (tool === 'door') return placeOpening(toWorld(event), 'door');
    if (tool === 'window') return placeOpening(toWorld(event), 'window');
    if (tool === 'furniture') return placeFurniture(snapPt(toWorld(event)));
    if (tool === 'note') return placeNote(snapPt(toWorld(event)));
    if (tool === 'human') return placeHuman(snapPt(toWorld(event)));
    if (tool === 'block') return onPlaceBlock?.(snapPt(toWorld(event)));
    // Marquee select stuff.
    onHighlight([]);
    setDrag({ kind: 'marquee', start: p, current: p, moved: false });
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const p = toWorld(event);
    setHover(p);
    onCursorMove?.(p);
    if (tool === 'eraser' && (event.buttons & 1)) {
      eraseSketchesAt(p);
      return;
    }
    if (tool === 'sketch' && sketchDraft.length) {
      const last = sketchDraft[sketchDraft.length - 1];
      if (dist(last, p) > 24) setSketchDraft([...sketchDraft, p]);
      return;
    }
    if (tool === 'measure' && measureStart) {
      setMeasureEnd(snapPt(p));
    }
    if (drag?.kind === 'pan') {
      const dx = (event.clientX - drag.startClient.x) / zoom;
      const dy = (event.clientY - drag.startClient.y) / zoom;
      setCenter({ x: drag.startCenter.x - dx, y: drag.startCenter.y - dy });
      return;
    }
    if (drag?.kind === 'furniture') {
      const snapP = snapPt(p);
      const origin = drag.origin;
      const dx = snapP.x - drag.start.x;
      const dy = snapP.y - drag.start.y;
      const next = { ...drag.preview, x: origin.x + dx, y: origin.y + dy };
      setDrag({ ...drag, preview: next, moved: drag.moved || Math.abs(dx) + Math.abs(dy) > 1 });
      return;
    }
    if (drag?.kind === 'opening') {
      const wall = floor.walls.find((w) => w.id === drag.wallId);
      if (!wall) return;
      const hit = projectOnWall(wall, p);
      const offset = snap(Math.max(0, Math.min(wallLength(wall), hit.offset)), 50);
      setDrag({ ...drag, preview: offset, moved: drag.moved || Math.abs(offset - drag.startOffset) > 1 });
      return;
    }
    if (drag?.kind === 'marquee') {
      setDrag({ ...drag, current: p, moved: drag.moved || dist(drag.start, p) > 12 / zoom });
      return;
    }
    if (drag?.kind === 'curve') {
      const snapped = snapPt(p);
      setDrag({ ...drag, preview: snapped, moved: true });
      return;
    }
    if (drag?.kind === 'wall') {
      const wall = floor.walls.find((entry) => entry.id === drag.id);
      if (!wall) return;
      const dx = snap(p.x - drag.start.x);
      const dy = snap(p.y - drag.start.y);
      setDrag({
        ...drag,
        preview: {
          a: { x: wall.a.x + dx, y: wall.a.y + dy },
          b: { x: wall.b.x + dx, y: wall.b.y + dy },
          ...(wall.curve ? { curve: { x: wall.curve.x + dx, y: wall.curve.y + dy } } : {}),
        },
        moved: drag.moved || Math.abs(dx) + Math.abs(dy) > 1,
      });
      return;
    }
    if (drag?.kind === 'room') {
      const dx = snap(p.x - drag.start.x);
      const dy = snap(p.y - drag.start.y);
      setDrag({
        ...drag,
        preview: drag.startPoints.map((point) => ({ x: point.x + dx, y: point.y + dy })),
        moved: drag.moved || Math.abs(dx) + Math.abs(dy) > 1,
      });
    }
    if (drag?.kind === 'note') {
      const snapP = snapPt(p);
      const dx = snapP.x - drag.start.x;
      const dy = snapP.y - drag.start.y;
      setDrag({
        ...drag,
        preview: { x: drag.origin.x + dx, y: drag.origin.y + dy },
        moved: drag.moved || Math.abs(dx) + Math.abs(dy) > 1,
      });
    }
    if (drag?.kind === 'human') {
      const snapP = snapPt(p);
      const dx = snapP.x - drag.start.x;
      const dy = snapP.y - drag.start.y;
      setDrag({
        ...drag,
        preview: { x: drag.origin.x + dx, y: drag.origin.y + dy },
        moved: drag.moved || Math.abs(dx) + Math.abs(dy) > 1,
      });
    }
  };

  const marqueeHits = (a: Pt, b: Pt): string[] => {
    const x1 = Math.min(a.x, b.x);
    const x2 = Math.max(a.x, b.x);
    const y1 = Math.min(a.y, b.y);
    const y2 = Math.max(a.y, b.y);
    const inside = (p: Pt) => p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2;
    const overlap = (p: Pt, q: Pt) =>
      Math.max(p.x, q.x) >= x1 && Math.min(p.x, q.x) <= x2 &&
      Math.max(p.y, q.y) >= y1 && Math.min(p.y, q.y) <= y2;

    const ids: string[] = [];
    for (const wall of floor.walls) {
      if (inside(wall.a) || inside(wall.b) || overlap(wall.a, wall.b)) ids.push(wall.id);
    }
    for (const room of floor.rooms) {
      if (room.points.some(inside) || inside(polygonCentroid(room.points))) ids.push(room.id);
    }
    for (const opening of floor.openings) {
      const span = openingSpan(floor, opening);
      if (span && inside({ x: (span.start.x + span.end.x) / 2, y: (span.start.y + span.end.y) / 2 })) {
        ids.push(opening.id);
      }
    }
    for (const item of floor.furniture) {
      if (inside({ x: item.x, y: item.y })) ids.push(item.id);
    }
    for (const note of floor.notes ?? []) {
      if (inside({ x: note.x, y: note.y })) ids.push(note.id);
    }
    for (const human of floor.humans ?? []) {
      if (inside({ x: human.x, y: human.y })) ids.push(human.id);
    }
    return ids;
  };

  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'sketch' && sketchDraft.length) {
      if (sketchDraft.length > 1) {
        commitFloor((current) => ({
          ...current,
          sketches: [
            ...(current.sketches ?? []),
            { id: uid('sketch'), points: sketchDraft.map((point) => ({ ...point })) },
          ],
        }));
        onStatus('Sketch added. It is a visual note; the walls and plan are unchanged.', 'ok');
      }
      setSketchDraft([]);
      return;
    }
    if (tool === 'measure' && measureStart) {
      const end = snapPt(toWorld(event));
      const length = dist(measureStart, end);
      onStatus(
        length > 0
          ? `Measured ${Math.round(length)} mm · ${(length / 1000).toFixed(2)} m.`
          : 'Click and drag across the sheet to measure.',
        'info',
      );
      setMeasureStart(null);
      setMeasureEnd(null);
      return;
    }
    if (drag?.kind === 'pan') {
      setDrag(null);
      return;
    }
    if (drag?.kind === 'marquee') {
      if (drag.moved) {
        const ids = marqueeHits(drag.start, drag.current);
        onHighlight(ids);
        if (ids.length === 1) {
          const id = ids[0];
          const kind = id.startsWith('wall_')
            ? 'wall'
            : id.startsWith('room_')
              ? 'room'
              : id.startsWith('opening_')
                ? 'opening'
                : id.startsWith('note_')
                  ? 'note'
                  : id.startsWith('human_')
                    ? 'human'
                    : 'furniture';
          onSelect({ kind, id } as Selection);
        } else if (ids.length > 1) {
          onStatus(`${ids.length} objects highlighted. Delete removes all of them.`, 'info');
        }
      } else {
        onSelect(null);
      }
      setDrag(null);
      return;
    }
    if (drag?.kind === 'curve') {
      if (drag.moved) {
        commitFloor((current) => ({
          ...current,
          walls: current.walls.map((wall) => (wall.id === drag.id ? { ...wall, curve: drag.preview } : wall)),
        }));
        onStatus('Wall bend updated.', 'ok');
      }
      setDrag(null);
      return;
    }
    if (drag?.kind === 'wall') {
      if (drag.moved) {
        const from = floor.walls.find((wall) => wall.id === drag.id);
        if (from) {
          const dx = drag.preview.a.x - from.a.x;
          const dy = drag.preview.a.y - from.a.y;
          const moved = (point: Pt): Pt => ({ x: point.x + dx, y: point.y + dy });
          commitFloor((current) => ({
            ...current,
            walls: current.walls.map((wall) =>
              wall.id === drag.id
                ? {
                    ...wall,
                    a: moved(wall.a),
                    b: moved(wall.b),
                    ...(wall.curve ? { curve: moved(wall.curve) } : {}),
                  }
                : wall,
            ),
          }));
          onStatus('Wall moved; shared and neighbouring walls stayed.', 'ok');
        }
      }
      setDrag(null);
      return;
    }
    if (drag?.kind === 'room') {
      if (drag.moved) {
        const roomDrag = drag;
        const dx = roomDrag.preview[0].x - roomDrag.startPoints[0].x;
        const dy = roomDrag.preview[0].y - roomDrag.startPoints[0].y;
        commitFloor((current) => {
          const movableWallIds = exclusiveRoomWallIds(current, roomDrag.id);
          return {
            ...current,
            rooms: current.rooms.map((room) =>
              room.id === roomDrag.id ? { ...room, points: roomDrag.preview } : room,
            ),
            walls: current.walls.map((wall) => (movableWallIds.has(wall.id) ? translateWall(wall, dx, dy) : wall)),
            furniture: current.furniture.map((item) =>
              pointInPolygon({ x: item.x, y: item.y }, roomDrag.startPoints)
                ? { ...item, x: item.x + dx, y: item.y + dy }
                : item,
            ),
          };
        });
        onStatus('Room moved with exclusive walls + furniture; shared + neighbouring walls stayed.', 'ok');
      }
      setDrag(null);
      return;
    }
    if (drag?.kind === 'furniture') {
      if (!drag.moved) {
        setDrag(null);
        return;
      }
      const check = validateFurniture(floor, drag.preview);
      if (check.ok) {
        const preview = drag.preview;
        commitFloor((current) => ({
          ...current,
          furniture: current.furniture.map((item) => (item.id === preview.id ? preview : item)),
        }));
        onStatus(`${preview.name} moved.`, 'ok');
      } else {
        onStatus(check.reason, 'error');
      }
      setDrag(null);
      return;
    }
    if (drag?.kind === 'opening') {
      if (!drag.moved) {
        setDrag(null);
        return;
      }
      const opening = floor.openings.find((o) => o.id === drag.id);
      if (opening) {
        const check = validateOpening(floor, drag.wallId, drag.preview, opening.width, opening.id);
        if (check.ok) {
          const offset = drag.preview;
          commitFloor((current) => ({
            ...current,
            openings: current.openings.map((o) => (o.id === opening.id ? { ...o, offset } : o)),
          }));
          onStatus('Opening moved along the wall.', 'ok');
        } else {
          onStatus(check.reason, 'error');
        }
      }
      setDrag(null);
      return;
    }
    if (drag?.kind === 'note') {
      if (drag.moved) {
        const preview = drag.preview;
        commitFloor((current) => ({
          ...current,
          notes: (current.notes ?? []).map((note) =>
            note.id === drag.id ? { ...note, x: preview.x, y: preview.y } : note,
          ),
        }));
        onStatus('Annotation moved.', 'ok');
      }
      setDrag(null);
      return;
    }
    if (drag?.kind === 'human') {
      if (drag.moved) {
        const preview = drag.preview;
        commitFloor((current) => ({
          ...current,
          humans: (current.humans ?? []).map((human) =>
            human.id === drag.id ? { ...human, x: preview.x, y: preview.y } : human,
          ),
        }));
        onStatus('Scale figure moved.', 'ok');
      }
      setDrag(null);
      return;
    }
    if (rectStart) {
      const anchor = rectAnchor.current;
      const dragged = anchor ? Math.hypot(event.clientX - anchor.x, event.clientY - anchor.y) > 6 : true;
      if (dragged) {
        finishRect(rectStart, snapPt(toWorld(event)));
        setDraft([]);
      } else if (tool === 'room') {
        // plain click starts a polygon
        setDraft([rectStart]);
      }
      rectAnchor.current = null;
      setRectStart(null);
    }
  };

  const startFurnitureDrag = (event: React.PointerEvent, item: FurnitureItem) => {
    if (tool !== 'select') return;
    event.stopPropagation();
    onSelect({ kind: 'furniture', id: item.id });
    const p = snapPt(toWorld(event));
    setDrag({
      kind: 'furniture',
      id: item.id,
      start: p,
      origin: { x: item.x, y: item.y },
      preview: item,
      moved: false,
    });
    onHighlight([]);
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const startOpeningDrag = (event: React.PointerEvent, opening: Opening) => {
    if (tool !== 'select') return;
    event.stopPropagation();
    onSelect({ kind: 'opening', id: opening.id });
    onHighlight([]);
    setDrag({
      kind: 'opening',
      id: opening.id,
      wallId: opening.wallId,
      startOffset: opening.offset,
      preview: opening.offset,
      moved: false,
    });
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const startWallDrag = (event: React.PointerEvent, wall: Wall) => {
    if (tool !== 'select') return;
    event.stopPropagation();
    onSelect({ kind: 'wall', id: wall.id });
    onHighlight([]);
    setDrag({
      kind: 'wall',
      id: wall.id,
      start: snapPt(toWorld(event)),
      preview: { a: wall.a, b: wall.b },
      moved: false,
    });
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const startCurveDrag = (event: React.PointerEvent, wall: Wall) => {
    if (tool !== 'select') return;
    event.stopPropagation();
    onSelect({ kind: 'wall', id: wall.id });
    setDrag({ kind: 'curve', id: wall.id, preview: snapPt(toWorld(event)), moved: false });
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const startRoomDrag = (event: React.PointerEvent, room: Room) => {
    if (tool !== 'select') return;
    event.stopPropagation();
    onSelect({ kind: 'room', id: room.id });
    onHighlight([]);
    setDrag({
      kind: 'room',
      id: room.id,
      start: snapPt(toWorld(event)),
      preview: room.points,
      startPoints: room.points,
      moved: false,
    });
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const startNoteDrag = (event: React.PointerEvent, note: Note) => {
    if (tool !== 'select') return;
    event.stopPropagation();
    onSelect({ kind: 'note', id: note.id });
    onHighlight([]);
    setDrag({
      kind: 'note',
      id: note.id,
      start: snapPt(toWorld(event)),
      origin: { x: note.x, y: note.y },
      preview: { x: note.x, y: note.y },
      moved: false,
    });
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const startHumanDrag = (event: React.PointerEvent, human: Human) => {
    if (tool !== 'select') return;
    event.stopPropagation();
    onSelect({ kind: 'human', id: human.id });
    onHighlight([]);
    setDrag({
      kind: 'human',
      id: human.id,
      start: snapPt(toWorld(event)),
      origin: { x: human.x, y: human.y },
      preview: { x: human.x, y: human.y },
      moved: false,
    });
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const overallBounds = ((): { minX: number; minY: number; maxX: number; maxY: number } | null => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const eat = (x: number, y: number) => {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    };
    for (const wall of floor.walls) { eat(wall.a.x, wall.a.y); eat(wall.b.x, wall.b.y); }
    for (const room of floor.rooms) for (const pt of room.points) eat(pt.x, pt.y);
    return Number.isFinite(minX) && maxX > minX && maxY > minY ? { minX, minY, maxX, maxY } : null;
  })();
  const gridStep = viewW > 30000 ? 2000 : viewW > 14000 ? 1000 : viewW > 7000 ? 500 : GRID;
  const minorStep = gridStep / 5;
  const text = Math.max(80, 11 / zoom);
  const small = Math.max(60, 8 / zoom);

  const draftPreview =
    draft.length > 0 && hover
      ? tool === 'wall'
        ? snapWithAngle(draft[draft.length - 1], hover)
        : tool === 'room'
          ? hover
          : null
      : null;

  const rectPreview =
    rectStart && hover
      ? {
          x: Math.min(rectStart.x, snapPt(hover).x),
          y: Math.min(rectStart.y, snapPt(hover).y),
          w: Math.abs(snapPt(hover).x - rectStart.x),
          h: Math.abs(snapPt(hover).y - rectStart.y),
        }
      : null;

  const est = useMemo(() => estimate(floor, 2800), [floor]);

  const hoverSnap =
    hover && (tool === 'wall' || tool === 'room' || tool === 'door' || tool === 'window')
      ? nearestSnap(floor, hover)
      : null;

  const dragCheck =
    drag?.kind === 'furniture' ? validateFurniture(floor, drag.preview, drag.id) : null;

  const roomDrag = drag?.kind === 'room' ? drag : null;
  const roomOrigin = roomDrag?.startPoints[0];
  const roomTarget = roomDrag?.preview[0];
  const roomDx = roomOrigin && roomTarget ? roomTarget.x - roomOrigin.x : 0;
  const roomDy = roomOrigin && roomTarget ? roomTarget.y - roomOrigin.y : 0;
  const roomMovableWallIds = roomDrag ? exclusiveRoomWallIds(floor, roomDrag.id) : new Set<string>();

  return (
    <div className="plan-canvas" ref={wrapRef}>
      <svg
        ref={svgRef}
        className={`plan-canvas__svg ${tool !== 'select' && tool !== 'pan' ? 'is-drawing' : ''} ${tool === 'pan' ? 'is-panning' : ''}`}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={onBackgroundPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          setHover(null);
          setHoverId(null);
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('application/x-kotha-product')) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
          }
        }}
        onDrop={(event) => {
          const productId = event.dataTransfer.getData('application/x-kotha-product');
          if (!productId) return;
          event.preventDefault();
          onDropProduct?.(snapPt(toWorld(event)), productId);
        }}
      >
        <defs>
          <pattern id={`${zip}-minor`} width={minorStep} height={minorStep} patternUnits="userSpaceOnUse">
            <path d={`M ${minorStep} 0 L 0 0 0 ${minorStep}`} fill="none" stroke="var(--hair-2, #e6e4df)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          </pattern>
          <pattern id={`${zip}-grid`} width={gridStep} height={gridStep} patternUnits="userSpaceOnUse">
            <rect width={gridStep} height={gridStep} fill={`url(#${zip}-minor)`} />
            <path d={`M ${gridStep} 0 L 0 0 0 ${gridStep}`} fill="none" stroke="var(--hair, #d7d4cc)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          </pattern>
          <pattern id={`${zip}-hatch`} width={120} height={120} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={120} stroke="var(--ink)" strokeWidth={18} opacity={0.14} />
          </pattern>
        </defs>

        {layers.grid ? (
          <rect x={view.x} y={view.y} width={view.w} height={view.h} fill={`url(#${zip}-grid)`} />
        ) : null}


        {underlays.length ? (
          <g className="plan-underlay" style={{ pointerEvents: 'none' }} aria-hidden="true">
            {underlays.map((lower, index) => {
              const fade = 0.16 - index * 0.03;
              return (
                <g key={lower.id}>
                  {lower.rooms.map((room) => (
                    <g key={room.id}>
                      <polygon
                        points={room.points.map((p) => `${p.x},${p.y}`).join(' ')}
                        fill="none"
                        stroke={room.kind === 'stair' ? 'var(--select-blue)' : 'var(--ink)'}
                        strokeWidth={room.kind === 'stair' ? 20 : 14}
                        strokeDasharray={room.kind === 'stair' ? '110 60' : '70 46'}
                        opacity={room.kind === 'stair' ? 0.55 : Math.max(0.06, fade)}
                      />
                      {room.kind === 'stair' ? (() => {
                        const c = polygonCentroid(room.points);
                        return (
                          <g style={{ pointerEvents: 'none' }}>
                            <text x={c.x} y={c.y} textAnchor="middle" fontSize={200} className="mono" fill="var(--select-blue)">
                              VOID
                            </text>
                            <text x={c.x} y={c.y + 230} textAnchor="middle" fontSize={150} className="mono" fill="var(--ink-38)">
                              STAIR OPENING · {lower.name.toUpperCase()}
                            </text>
                          </g>
                        );
                      })() : null}
                    </g>
                  ))}
                  {lower.walls.flatMap((wall) =>
                    segmentsForWall(lower, wall).map(([a, b], index) => (
                      <line
                        key={`${wall.id}-${index}`}
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke="var(--ink)"
                        strokeWidth={wall.thickness}
                        opacity={Math.max(0.04, fade * 0.55)}
                      />
                    )),
                  )}
                </g>
              );
            })}
            <text
              x={underlays[underlays.length - 1].rooms[0]?.points[0]?.x ?? 0}
              y={(underlays[underlays.length - 1].rooms[0]?.points[0]?.y ?? 0) - 260}
              fontSize={260}
              fill="var(--ink-38)"
              className="mono"
              style={{ letterSpacing: '0.08em' }}
            >
              {underlays[underlays.length - 1].name.toUpperCase()} · BELOW
            </text>
          </g>
        ) : null}

        {hoverSnap ? (
          <g style={{ pointerEvents: 'none' }} aria-hidden="true">
            <circle
              cx={hoverSnap.point.x}
              cy={hoverSnap.point.y}
              r={120}
              fill="none"
              stroke="var(--ink)"
              strokeWidth={16}
              opacity={0.85}
            />
            <rect
              x={hoverSnap.point.x - 55}
              y={hoverSnap.point.y - 55}
              width={110}
              height={110}
              fill={hoverSnap.kind === 'end' || hoverSnap.kind === 'int' ? 'var(--ink)' : 'var(--paper)'}
              stroke="var(--ink)"
              strokeWidth={14}
            />
            <text
              x={hoverSnap.point.x + 160}
              y={hoverSnap.point.y - 120}
              fontSize={190}
              className="mono"
              fill="var(--ink-55)"
            >
              {({ end: 'END', mid: 'MID', int: 'INT', perp: 'PERP' } as const)[hoverSnap.kind]}
            </text>
          </g>
        ) : null}

        {layers.rooms
          ? floor.rooms.map((room) => {
              const shownPoints =
                drag?.kind === 'room' && drag.id === room.id ? drag.preview : room.points;
              const area = Math.abs(polygonArea(shownPoints)) / 1_000_000;
              const c = polygonCentroid(shownPoints);
              const isSelected = selected?.kind === 'room' && selected.id === room.id;
              const isErrorRoom = errorIds.includes(room.id);
              const isHighlighted = highlight.includes(room.id);
              const isHovered = hoverId === room.id && tool === 'select';
              return (
                <g key={room.id}>
                  <polygon
                    className={isErrorRoom ? 'bp-error-pulse' : undefined}
                    points={shownPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                    fill={
                      room.kind === 'stair'
                        ? `url(#${zip}-hatch)`
                        : (room.floorColor ?? floor.floorColor ?? 'var(--ink)')
                    }
                    fillOpacity={
                      room.kind === 'stair'
                        ? 1
                        : room.kind === 'balcony'
                          ? isSelected ? 0.32 : 0.18
                          : isSelected ? 0.55 : isHighlighted ? 0.5 : isHovered ? 0.48 : 0.42
                    }
                    stroke={
                      isErrorRoom
                        ? '#b3261e'
                        : room.kind === 'balcony'
                          ? 'var(--ink-55)'
                          : isSelected ? 'var(--ink)' : isHighlighted || isHovered ? 'var(--select-blue)' : 'none'
                    }
                    strokeWidth={isErrorRoom ? 44 : room.kind === 'balcony' ? 18 : isHighlighted || isHovered ? 30 : 20}
                    strokeDasharray={isErrorRoom ? '70 40' : room.kind === 'balcony' ? '90 54' : isHighlighted && !isSelected ? '70 40' : undefined}
                    onPointerDown={(event) => startRoomDrag(event, room)}
                    onPointerEnter={() => setHoverId(room.id)}
                    onPointerLeave={() => setHoverId((id) => (id === room.id ? null : id))}
                    style={{ cursor: tool === 'select' ? 'grab' : 'default' }}
                  />
                  {room.hatch && room.kind !== 'stair' ? (
                    <polygon
                      points={shownPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill={`url(#${zip}-hatch)`}
                      fillOpacity={0.9}
                      stroke="none"
                      style={{ pointerEvents: 'none' }}
                    />
                  ) : null}
                  {room.kind === 'stair' ? <StairSymbol points={shownPoints} /> : null}
                  {room.kind === 'balcony' ? (() => {
                    const c = polygonCentroid(shownPoints);
                    const rail = shownPoints.map((point) => ({ x: point.x, y: point.y }));
                    return (
                      <g style={{ pointerEvents: 'none' }} aria-hidden="true">
                        {rail.map((point, index) => {
                          const next = rail[(index + 1) % rail.length];
                          const steps = Math.max(2, Math.round(dist(point, next) / 400));
                          return Array.from({ length: steps }, (_, step) => {
                            const t = step / steps;
                            const px = point.x + (next.x - point.x) * t;
                            const py = point.y + (next.y - point.y) * t;
                            return <circle key={`${index}-${step}`} cx={px} cy={py} r={26} fill="var(--ink-55)" />;
                          });
                        })}
                        <text x={c.x} y={c.y - text * 0.4} textAnchor="middle" fontSize={small * 1.1} className="mono" fill="var(--ink-55)">
                          RAIL
                        </text>
                      </g>
                    );
                  })() : null}
                  <text
                    x={c.x}
                    y={c.y - text * 0.2}
                    textAnchor="middle"
                    fontSize={text * 1.4}
                    fill="var(--ink)"
                    fontWeight={600}
                    style={{ pointerEvents: 'none' }}
                  >
                    {room.name}
                  </text>
                  <text
                    x={c.x}
                    y={c.y + text * 1.2}
                    textAnchor="middle"
                    fontSize={small * 1.3}
                    fill="var(--ink-55, #666)"
                    style={{ pointerEvents: 'none' }}
                  >
                    {area.toFixed(2)} m² · {room.kind === 'stair' ? 'stair void' : room.kind === 'balcony' ? 'balcony · outdoor' : 'floor'}
                  </text>
                </g>
              );
            })
          : null}

        {layers.clearances && tool === 'furniture'
          ? floor.openings
              .filter((o) => o.kind === 'door')
              .map((opening) => {
                const span = openingSpan(floor, opening);
                if (!span) return null;
                const { wall, start, end } = span;
                const angle = wallAngle(wall);
                const normal = { x: -Math.sin(angle), y: Math.cos(angle) };
                return [1, -1].map((side) => {
                  const centre = {
                    x: (start.x + end.x) / 2 + normal.x * 300 * side,
                    y: (start.y + end.y) / 2 + normal.y * 300 * side,
                  };
                  if (!floor.rooms.some((room) => pointInPolygon(centre, room.points))) return null;
                  return (
                  <polygon
                    key={`${opening.id}-${side}`}
                    points={[
                      `${start.x},${start.y}`,
                      `${end.x},${end.y}`,
                      `${end.x + normal.x * 600 * side},${end.y + normal.y * 600 * side}`,
                      `${start.x + normal.x * 600 * side},${start.y + normal.y * 600 * side}`,
                    ].join(' ')}
                    fill={`url(#${zip}-hatch)`}
                    opacity={0.6}
                    style={{ pointerEvents: 'none' }}
                  />
                  );
                });
              })
          : null}

        {layers.walls
          ? visibleWalls(floor).map((wall) => {
              let shown = wall;
              if (drag?.kind === 'wall' && drag.id === wall.id) shown = { ...wall, ...drag.preview };
              else if (drag?.kind === 'curve' && drag.id === wall.id) shown = { ...wall, curve: drag.preview };
              else if (roomDrag && roomMovableWallIds.has(wall.id)) shown = translateWall(wall, roomDx, roomDy);
              const isSelected = selected?.kind === 'wall' && selected.id === wall.id;
              const isError = errorIds.includes(wall.id);
              const isHighlighted = highlight.includes(wall.id) || isError;
              const isHovered = hoverId === wall.id && tool === 'select';
              return (
                <g key={wall.id}>
                  {segmentsForWall(floor, shown).map(([a, b], index) => (
                    <g key={index}>
                      {isError ? (
                        <line
                          className="bp-error-pulse"
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          stroke="#b3261e"
                          strokeWidth={wall.thickness + 90}
                          strokeLinecap="butt"
                          opacity={0.55}
                          style={{ pointerEvents: 'none' }}
                        />
                      ) : null}
                      <line
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke={isError ? '#b3261e' : isHighlighted || isHovered ? 'var(--select-blue)' : floor.wallColor ?? 'var(--ink)'}
                        strokeWidth={wall.thickness}
                        strokeLinecap="butt"
                        opacity={isSelected || isHovered ? 1 : 0.96}
                        onPointerDown={(event) => startWallDrag(event, wall)}
                        onPointerEnter={() => setHoverId(wall.id)}
                        onPointerLeave={() => setHoverId((id) => (id === wall.id ? null : id))}
                        style={{ cursor: tool === 'select' ? 'grab' : 'crosshair' }}
                      />
                      <line
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke={isHighlighted || isHovered ? 'var(--select-blue)' : 'var(--ink)'}
                        strokeWidth={8}
                        strokeLinecap="round"
                        opacity={isHighlighted ? 0.85 : isHovered ? 0.7 : isSelected ? 0.55 : 0.22}
                        strokeDasharray={isHighlighted && !isSelected ? '60 40' : undefined}
                        style={{ pointerEvents: 'none' }}
                      />
                    </g>
                  ))}
                  {isSelected ? (
                    <circle
                      cx={wallControlPoint(shown).x}
                      cy={wallControlPoint(shown).y}
                      r={110}
                      fill="var(--paper, #fff)"
                      stroke="var(--select-blue)"
                      strokeWidth={18}
                      onPointerDown={(event) => startCurveDrag(event, shown)}
                      style={{ cursor: 'grab' }}
                    />
                  ) : null}
                </g>
              );
            })
          : null}

        {layers.openings
          ? floor.openings.map((opening) => {
              const span = openingSpan(floor, opening);
              if (!span) return null;
              const { wall } = span;
              const isSelected = selected?.kind === 'opening' && selected.id === opening.id;
              const isHighlighted = highlight.includes(opening.id);
              const isHovered = hoverId === opening.id && tool === 'select';
              const previewOffset = drag?.kind === 'opening' && drag.id === opening.id ? drag.preview : opening.offset;
              const angle = wallAngleAt(wall, previewOffset);
              const normal = { x: -Math.sin(angle), y: Math.cos(angle) };
              const prevStart = pointOnWall(wall, previewOffset - opening.width / 2);
              const prevEnd = pointOnWall(wall, previewOffset + opening.width / 2);
              const hinge = opening.swing === 1 ? prevStart : prevEnd;
              const leafEnd = { x: hinge.x + normal.x * opening.width, y: hinge.y + normal.y * opening.width };
              const along = (t: number, offset = 0): Pt =>
                pointOnWall(wall, previewOffset - opening.width / 2 + opening.width * t, offset);
              const panelCount = Math.max(1, Math.round(opening.panels ?? (opening.kind === 'window' ? 2 : 1)));
              const ink = errorIds.includes(opening.id) ? '#b3261e' : isSelected ? 'var(--ink)' : isHighlighted || isHovered ? 'var(--select-blue)' : 'var(--ink-55, #666)';
              const style = opening.style ?? (opening.kind === 'door' ? 'single' : 'casement');
              return (
                <g
                  key={opening.id}
                  className={errorIds.includes(opening.id) ? 'bp-error-pulse' : undefined}
                  onPointerDown={(event) => startOpeningDrag(event, opening)}
                  onPointerEnter={() => setHoverId(opening.id)}
                  onPointerLeave={() => setHoverId((id) => (id === opening.id ? null : id))}
                  style={{ cursor: tool === 'select' ? 'grab' : 'crosshair' }}
                >
                  <line x1={prevStart.x} y1={prevStart.y} x2={prevEnd.x} y2={prevEnd.y} stroke="var(--paper, #fff)" strokeWidth={wall.thickness + 20} />
                  {opening.kind === 'window' ? (
                    <>
                      {[-1, 1].map((side) => (
                        <line
                          key={side}
                          x1={prevStart.x + normal.x * (wall.thickness / 2) * side}
                          y1={prevStart.y + normal.y * (wall.thickness / 2) * side}
                          x2={prevEnd.x + normal.x * (wall.thickness / 2) * side}
                          y2={prevEnd.y + normal.y * (wall.thickness / 2) * side}
                          stroke={ink}
                          strokeWidth={22}
                        />
                      ))}
                      {Array.from({ length: panelCount - 1 }, (_, index) => {
                        const t = (index + 1) / panelCount;
                        return (
                          <line
                            key={`mullion-${index}`}
                            x1={along(t, -wall.thickness / 2).x}
                            y1={along(t, -wall.thickness / 2).y}
                            x2={along(t, wall.thickness / 2).x}
                            y2={along(t, wall.thickness / 2).y}
                            stroke={ink}
                            strokeWidth={16}
                          />
                        );
                      })}
                      {style === 'bay' ? (
                        <polyline
                          points={[along(0, 0), along(0.5, 260), along(1, 0)].map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="none"
                          stroke={ink}
                          strokeWidth={18}
                        />
                      ) : null}
                      {style === 'arched' ? (
                        <path
                          d={`M ${along(0, 0).x} ${along(0, 0).y} Q ${along(0.5, 320).x} ${along(0.5, 320).y} ${along(1, 0).x} ${along(1, 0).y}`}
                          fill="none"
                          stroke={ink}
                          strokeWidth={14}
                          strokeDasharray="50 30"
                        />
                      ) : null}
                      <line x1={prevStart.x} y1={prevStart.y} x2={prevEnd.x} y2={prevEnd.y} stroke="var(--ink-38, #999)" strokeWidth={10} />
                    </>
                  ) : (
                    <>
                      {style === 'opening' ? null : style === 'sliding' ? (
                        <>
                          <line x1={along(0, wall.thickness * 0.18).x} y1={along(0, wall.thickness * 0.18).y} x2={along(0.56, wall.thickness * 0.18).x} y2={along(0.56, wall.thickness * 0.18).y} stroke={ink} strokeWidth={22} />
                          <line x1={along(0.44, -wall.thickness * 0.18).x} y1={along(0.44, -wall.thickness * 0.18).y} x2={along(1, -wall.thickness * 0.18).x} y2={along(1, -wall.thickness * 0.18).y} stroke={ink} strokeWidth={22} />
                          <line x1={prevStart.x} y1={prevStart.y} x2={prevEnd.x} y2={prevEnd.y} stroke={ink} strokeWidth={10} strokeDasharray="30 30" />
                        </>
                      ) : style === 'double' ? (
                        <>
                          {[0, 1].map((side) => {
                            const from = along(side, 0);
                            const to = along(side, 0);
                            const leaf = { x: to.x + normal.x * (opening.width / 2) * opening.swing, y: to.y + normal.y * (opening.width / 2) * opening.swing };
                            return <line key={side} x1={from.x} y1={from.y} x2={side === 0 ? leaf.x : leaf.x} y2={side === 0 ? leaf.y : leaf.y} stroke={ink} strokeWidth={22} />;
                          })}
                        </>
                      ) : style === 'folding' ? (
                        <>
                          {[0, 1, 2, 3].map((index) => {
                            const from = along(index / 4, 0);
                            const to = along((index + 1) / 4, index % 2 === 0 ? opening.width * 0.16 : 0);
                            return <line key={index} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={ink} strokeWidth={20} />;
                          })}
                        </>
                      ) : style === 'pocket' ? (
                        <>
                          <line x1={along(0, 0).x} y1={along(0, 0).y} x2={along(0.55, 0).x} y2={along(0.55, 0).y} stroke={ink} strokeWidth={22} />
                          <line x1={along(0.55, -wall.thickness * 0.32).x} y1={along(0.55, -wall.thickness * 0.32).y} x2={along(1.2, -wall.thickness * 0.32).x} y2={along(1.2, -wall.thickness * 0.32).y} stroke="var(--ink-38, #999)" strokeWidth={12} strokeDasharray="40 26" />
                        </>
                      ) : (
                        <line x1={hinge.x} y1={hinge.y} x2={leafEnd.x} y2={leafEnd.y} stroke={ink} strokeWidth={isHighlighted || isHovered ? 34 : 22} />
                      )}
                      <line x1={prevStart.x} y1={prevStart.y} x2={prevEnd.x} y2={prevEnd.y} stroke="var(--ink)" strokeWidth={12} opacity={0.5} strokeDasharray="30 30" />
                    </>
                  )}
                </g>
              );
            })
          : null}

        {drag?.kind === 'opening'
          ? (() => {
              const opening = floor.openings.find((o) => o.id === drag.id);
              if (!opening) return null;
              const wall = floor.walls.find((w) => w.id === drag.wallId);
              if (!wall) return null;
              const start = pointOnWall(wall, drag.preview - opening.width / 2);
              const end = pointOnWall(wall, drag.preview + opening.width / 2);
              return (
                <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke="var(--ink)" strokeWidth={wall.thickness + 30} opacity={0.2} style={{ pointerEvents: 'none' }} />
              );
            })()
          : null}

        {layers.furniture
          ? floor.furniture.map((item) => {
              const isSelected = selected?.kind === 'furniture' && selected.id === item.id;
              const isHighlighted = highlight.includes(item.id);
              const isHovered = hoverId === item.id && tool === 'select';
              const shown = drag?.kind === 'furniture' && drag.id === item.id ? drag.preview : item;
              const check = drag?.kind === 'furniture' && drag.id === item.id ? validateFurniture(floor, shown) : { ok: true };
              return (
                <g
                  key={item.id}
                  transform={`translate(${shown.x} ${shown.y}) rotate(${shown.rotation})`}
                  onPointerDown={(event) => startFurnitureDrag(event, item)}
                  onPointerEnter={() => setHoverId(item.id)}
                  onPointerLeave={() => setHoverId((id) => (id === item.id ? null : id))}
                  style={{ cursor: tool === 'select' ? 'grab' : 'default' }}
                >
                  <FurnitureSymbol
                    item={shown}
                    invalid={!check.ok}
                    selected={isSelected}
                    highlighted={isHighlighted || isHovered}
                  />
                  {isSelected || isHighlighted || isHovered ? (
                    <rect
                      x={-shown.w / 2 - 60}
                      y={-shown.d / 2 - 60}
                      width={shown.w + 120}
                      height={shown.d + 120}
                      fill="none"
                      stroke={isHighlighted || isHovered ? 'var(--select-blue)' : 'var(--ink)'}
                      strokeWidth={isSelected ? 22 : 16}
                      strokeDasharray={isHighlighted && !isSelected ? '60 40' : undefined}
                      rx={60}
                      style={{ pointerEvents: 'none' }}
                    />
                  ) : null}
                  <text x={0} y={small * 0.6} textAnchor="middle" fontSize={small} fill="var(--ink)" style={{ pointerEvents: 'none' }}>
                    {shown.name}
                  </text>
                  <text x={0} y={shown.d / 2 + small * 1.4} textAnchor="middle" fontSize={small * 0.9} fill="var(--ink-55, #666)" style={{ pointerEvents: 'none' }}>
                    {shown.w} × {shown.d}
                  </text>
                </g>
              );
            })
          : null}

        {/* scale figures stuff */}
        {(floor.humans ?? []).map((human) => {
          const isSelected = selected?.kind === 'human' && selected.id === human.id;
          const isHovered = hoverId === human.id && tool === 'select';
          const shown = drag?.kind === 'human' && drag.id === human.id ? { ...human, ...drag.preview } : human;
          const ink = isSelected ? 'var(--ink)' : isHovered ? 'var(--select-blue)' : 'var(--ink-55, #666)';
          return (
            <g
              key={human.id}
              transform={`translate(${shown.x} ${shown.y}) rotate(${human.rotation})`}
              onPointerDown={(event) => startHumanDrag(event, human)}
              onPointerEnter={() => setHoverId(human.id)}
              onPointerLeave={() => setHoverId((id) => (id === human.id ? null : id))}
              style={{ cursor: tool === 'select' ? 'grab' : 'default' }}
            >
              <ellipse rx={170} ry={115} fill="var(--paper, #fff)" fillOpacity={0.85} stroke={ink} strokeWidth={isSelected || isHovered ? 22 : 12} />
              <circle r={92} fill="var(--paper, #fff)" stroke={ink} strokeWidth={isSelected || isHovered ? 22 : 12} />
              <circle r={34} fill={ink} />
              <text y={260} textAnchor="middle" fontSize={110} fill={ink} style={{ pointerEvents: 'none' }}>
                {Math.round(human.height)}
              </text>
            </g>
          );
        })}

        {!hideAnnotations ? (floor.notes ?? []).map((note) => {
          const isSelected = selected?.kind === 'note' && selected.id === note.id;
          const isHovered = hoverId === note.id && tool === 'select';
          const shown =
            drag?.kind === 'note' && drag.id === note.id ? { ...note, ...drag.preview } : note;
          const size = text * 1.15;
          const width = Math.max(size * 2.6, note.text.length * size * 0.58 + size);
          return (
            <g
              key={note.id}
              onPointerDown={(event) => startNoteDrag(event, note)}
              onPointerEnter={() => setHoverId(note.id)}
              onPointerLeave={() => setHoverId((id) => (id === note.id ? null : id))}
              style={{ cursor: tool === 'select' ? 'grab' : 'default' }}
            >
              <rect
                x={shown.x - size * 0.5}
                y={shown.y - size * 1.15}
                width={width}
                height={size * 1.75}
                rx={size * 0.3}
                fill="var(--paper, #fff)"
                fillOpacity={0.88}
                stroke={isSelected ? 'var(--ink)' : isHovered ? 'var(--select-blue)' : 'var(--ink-38, #999)'}
                strokeWidth={isSelected || isHovered ? 20 : 10}
                strokeDasharray={isSelected ? undefined : '50 30'}
              />
              <line
                x1={shown.x - size * 1.1}
                y1={shown.y}
                x2={shown.x - size * 0.5}
                y2={shown.y}
                stroke="var(--ink)"
                strokeWidth={10}
              />
              <circle cx={shown.x - size * 1.2} cy={shown.y} r={size * 0.16} fill="var(--ink)" />
              <text
                x={shown.x + size * 0.1}
                y={shown.y + size * 0.32}
                fontSize={size}
                fill="var(--ink)"
                style={{ pointerEvents: 'none' }}
              >
                {note.text}
              </text>
            </g>
          );
        }) : null}

        {/* client sketches stuff */}
        {!hideAnnotations ? (floor.sketches ?? []).map((sketch) => (
          <polyline
            key={sketch.id}
            points={sketch.points.map((point) => `${point.x},${point.y}`).join(' ')}
            fill="none"
            stroke="var(--select-blue)"
            strokeWidth={34}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.7}
            style={{ pointerEvents: 'none' }}
          />
        )) : null}
        {sketchDraft.length > 1 ? (
          <polyline
            points={sketchDraft.map((point) => `${point.x},${point.y}`).join(' ')}
            fill="none"
            stroke="var(--select-blue)"
            strokeWidth={34}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.9}
            style={{ pointerEvents: 'none' }}
          />
        ) : null}

        {layers.dimensions && overallBounds ? (
          <g style={{ pointerEvents: 'none' }}>
            <line x1={overallBounds.minX} y1={overallBounds.minY - 950} x2={overallBounds.minX} y2={overallBounds.minY - 700} stroke="var(--ink-55, #666)" strokeWidth={10} />
            <line x1={overallBounds.maxX} y1={overallBounds.minY - 950} x2={overallBounds.maxX} y2={overallBounds.minY - 700} stroke="var(--ink-55, #666)" strokeWidth={10} />
            <line x1={overallBounds.minX} y1={overallBounds.minY - 950} x2={overallBounds.maxX} y2={overallBounds.minY - 950} stroke="var(--ink-55, #666)" strokeWidth={10} />
            <line x1={overallBounds.minX} y1={overallBounds.minY} x2={overallBounds.minX} y2={overallBounds.minY - 950} stroke="var(--ink-38, #999)" strokeWidth={7} />
            <line x1={overallBounds.maxX} y1={overallBounds.minY} x2={overallBounds.maxX} y2={overallBounds.minY - 950} stroke="var(--ink-38, #999)" strokeWidth={7} />
            <text x={(overallBounds.minX + overallBounds.maxX) / 2} y={overallBounds.minY - 950 - small * 0.6} textAnchor="middle" fontSize={small * 1.2} fill="var(--ink)">
              {Math.round(overallBounds.maxX - overallBounds.minX)} mm
            </text>
            <line x1={overallBounds.minX - 950} y1={overallBounds.minY} x2={overallBounds.minX - 700} y2={overallBounds.minY} stroke="var(--ink-55, #666)" strokeWidth={10} />
            <line x1={overallBounds.minX - 950} y1={overallBounds.maxY} x2={overallBounds.minX - 700} y2={overallBounds.maxY} stroke="var(--ink-55, #666)" strokeWidth={10} />
            <line x1={overallBounds.minX - 950} y1={overallBounds.minY} x2={overallBounds.minX - 950} y2={overallBounds.maxY} stroke="var(--ink-55, #666)" strokeWidth={10} />
            <line x1={overallBounds.minX} y1={overallBounds.minY} x2={overallBounds.minX - 950} y2={overallBounds.minY} stroke="var(--ink-38, #999)" strokeWidth={7} />
            <line x1={overallBounds.minX} y1={overallBounds.maxY} x2={overallBounds.minX - 950} y2={overallBounds.maxY} stroke="var(--ink-38, #999)" strokeWidth={7} />
            <text x={overallBounds.minX - 950 - small * 0.6} y={(overallBounds.minY + overallBounds.maxY) / 2} textAnchor="middle" fontSize={small * 1.2} fill="var(--ink)" transform={`rotate(-90 ${overallBounds.minX - 950 - small * 0.6} ${(overallBounds.minY + overallBounds.maxY) / 2})`}>
              {Math.round(overallBounds.maxY - overallBounds.minY)} mm
            </text>
          </g>
        ) : null}

        {layers.dimensions
          ? floor.walls.map((wall) => {
              const length = wallLength(wall);
              const normal = outwardNormal(wall, floor);
              const offset = 420;
              const a = { x: wall.a.x + normal.x * offset, y: wall.a.y + normal.y * offset };
              const b = { x: wall.b.x + normal.x * offset, y: wall.b.y + normal.y * offset };
              const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
              const angle = (wallAngle(wall) * 180) / Math.PI;
              const flip = angle > 90 || angle < -90;
              return (
                <g key={`dim-${wall.id}`} style={{ pointerEvents: 'none' }}>
                  <line x1={wall.a.x} y1={wall.a.y} x2={a.x} y2={a.y} stroke="var(--ink-38, #999)" strokeWidth={8} />
                  <line x1={wall.b.x} y1={wall.b.y} x2={b.x} y2={b.y} stroke="var(--ink-38, #999)" strokeWidth={8} />
                  <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--ink-55, #666)" strokeWidth={10} />
                  <text
                    x={mid.x}
                    y={mid.y - small * 0.5}
                    textAnchor="middle"
                    fontSize={small * 1.2}
                    fill="var(--ink)"
                    transform={`rotate(${flip ? angle + 180 : angle} ${mid.x} ${mid.y})`}
                  >
                    {Math.round(length)} mm
                  </text>
                </g>
              );
            })
          : null}

        {draft.length > 0 ? (
          <g style={{ pointerEvents: 'none' }}>
            <polyline
              points={[...draft, ...(draftPreview ? [draftPreview] : [])].map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke="var(--ink)"
              strokeWidth={DEFAULT_WALL_THICKNESS}
              opacity={0.25}
            />
            {draft.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r={60} fill="var(--ink)" />
            ))}
          </g>
        ) : null}

        {measureStart && measureEnd ? (
          <g style={{ pointerEvents: 'none' }}>
            <line
              x1={measureStart.x}
              y1={measureStart.y}
              x2={measureEnd.x}
              y2={measureEnd.y}
              stroke="var(--ink)"
              strokeWidth={20}
              strokeDasharray="80 50"
            />
            <circle cx={measureStart.x} cy={measureStart.y} r={60} fill="var(--ink)" />
            <circle cx={measureEnd.x} cy={measureEnd.y} r={60} fill="var(--ink)" />
            <text
              x={(measureStart.x + measureEnd.x) / 2}
              y={(measureStart.y + measureEnd.y) / 2 - text * 0.8}
              textAnchor="middle"
              fontSize={text * 1.3}
              fill="var(--ink)"
            >
              {Math.round(dist(measureStart, measureEnd))} mm
            </text>
          </g>
        ) : null}

        {rectPreview ? (
          <rect
            x={rectPreview.x}
            y={rectPreview.y}
            width={rectPreview.w}
            height={rectPreview.h}
            fill="var(--ink)"
            fillOpacity={0.05}
            stroke="var(--ink)"
            strokeWidth={20}
            strokeDasharray="60 40"
            style={{ pointerEvents: 'none' }}
          />
        ) : null}

        {/* must stay visible stuff */}
        {drag?.kind === 'marquee' && drag.moved ? (
          <rect
            x={Math.min(drag.start.x, drag.current.x)}
            y={Math.min(drag.start.y, drag.current.y)}
            width={Math.abs(drag.current.x - drag.start.x)}
            height={Math.abs(drag.current.y - drag.start.y)}
            fill="var(--select-blue)"
            fillOpacity={0.1}
            stroke="var(--select-blue)"
            strokeWidth={18}
            strokeDasharray="64 36"
            rx={40}
            style={{ pointerEvents: 'none' }}
          />
        ) : null}

        {/* live co stuff */}
        {cursors
          .filter((cursor) => !cursor.floorId || cursor.floorId === floor.id)
          .map((cursor) => {
            const label = `${cursor.name} · ${(cursor.tool ?? 'select').toUpperCase()}`;
            const width = Math.max(420, label.length * 98 + 48);
            return (
              <g
                key={cursor.id}
                transform={`translate(${cursor.x} ${cursor.y})`}
                style={{ pointerEvents: 'none' }}
                aria-hidden="true"
              >
                {cursor.tool === 'laser' ? (
                  <>
                    <circle cx="0" cy="0" r={small * 7} fill={cursor.color} opacity="0.22" />
                    <circle cx="0" cy="0" r={small * 2.4} fill={cursor.color} stroke="var(--paper)" strokeWidth={small * 0.35} />
                    <text
                      x={small * 4}
                      y={-small * 3}
                      fill={cursor.color}
                      fontSize={small * 1.1}
                      paintOrder="stroke"
                      stroke="var(--paper)"
                      strokeWidth={small * 0.12}
                    >
                      {cursor.name} · laser
                    </text>
                  </>
                ) : (
                  <>
                    <path
                      d="M0 0 L0 240 L66 186 L112 300 L160 280 L114 168 L196 168 Z"
                      fill={cursor.color}
                      stroke="var(--paper)"
                      strokeWidth={14}
                      strokeLinejoin="round"
                    />
                    <rect x={120} y={-96} width={width} height={112} rx={20} fill={cursor.color} />
                    <text x={144} y={-20} fontSize={78} fill="#fff" fontWeight={600}>
                      {label}
                    </text>
                  </>
                )}
              </g>
            );
          })}

      </svg>

      <div className="plan-canvas__hud mono">
        <span>Grid {gridStep} mm</span>
        <span>Zoom {Math.round(zoom * 1000) / 10}%</span>
        <span>X {Math.round(hover?.x ?? 0)} · Y {Math.round(hover?.y ?? 0)} mm</span>
        <span>
          {highlight.length > 1
            ? `${highlight.length} highlighted`
            : selected
              ? '1 selected'
              : tool === 'pan'
                ? 'Pan mode · drag to move the sheet'
                : 'Nothing selected'}
        </span>
        <span>{est.floorArea.toFixed(2)} m² · {est.rooms} rooms · {floor.furniture.length} pieces{est.balconies ? ` · ${est.balconies} balcony` : ''}</span>
      </div>

      {floor.rooms.length === 0 && floor.walls.length === 0 ? (
        <div className="plan-empty">
          <p className="mono plan-empty__eyebrow">Blank sheet</p>
          <h2>Start with a room, or draw the walls.</h2>
          <p>
            A room rectangle is the quickest way in. Once a room closes, its floor, walls and 3D
            preview appear automatically.
          </p>
          <div className="plan-empty__actions">
            <button type="button" className="bp-btn bp-btn--solid mono" onClick={() => onRequestTool?.('room')}>
              Room rectangle · R
            </button>
            <button type="button" className="bp-btn mono" onClick={() => onRequestTool?.('wall')}>
              Draw walls · W
            </button>
          </div>
        </div>
      ) : null}

      {dragCheck && !dragCheck.ok ? (
        <div className="plan-canvas__warning mono" role="status">
          {dragCheck.reason}
        </div>
      ) : null}

      <div className="plan-canvas__zoom">
        <button
          type="button"
          className={`plan-tool mono ${tool === 'pan' ? 'is-active' : ''}`}
          onClick={() => onRequestTool?.('pan')}
          aria-label="Pan the sheet"
          title="Pan the sheet (H)"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" /></svg>
        </button>
        <button type="button" className="plan-tool" onClick={() => setZoom((z) => Math.min(2.5, z * 1.25))} aria-label="Zoom in">
          +
        </button>
        <button type="button" className="plan-tool" onClick={() => setZoom((z) => Math.max(0.01, z / 1.25))} aria-label="Zoom out">
          −
        </button>
        <button type="button" className="plan-tool plan-tool--wide mono" onClick={fit} title="Fit the plan (Home)">
          Fit
        </button>
      </div>

      {!reducedMotion() ? (
        <Crosshair
          containerRef={wrapRef}
          color={theme === 'dark' ? '#f1f0ec' : '#1a1917'}
          thickness={1}
          gap={26}
          opacity={0.35}
          fade={0.55}
          smoothing={0.35}
          showCoordinates={false}
          targetEffect="lock"
          targetSelector="button, [data-crosshair-target]"
          clickPulse
          blendMode="normal"
        />
      ) : null}
    </div>
  );
}
