import type {
  BlueprintDoc,
  Floor,
  FurnitureItem,
  Opening,
  Pt,
  Room,
  Validation,
  Wall,
} from './types';

export const GRID = 100;
export const MIN_WALL = 300;
export const OPENING_CLEARANCE = 100;
export const DOOR_CLEARANCE = 600;
export const DEFAULT_WALL_THICKNESS = 120;

/** Finish defaults. The editor lets a floor override either colour. */
export const DEFAULT_WALL_COLOR = '#e8e4da';
export const DEFAULT_FLOOR_COLOR = '#d9d4c9';

export const WALL_SWATCHES = ['#e8e4da', '#d9d4c9', '#b9b2a3', '#8a8172', '#6f685c', '#2f2f2b'];
export const FLOOR_SWATCHES = ['#d9d4c9', '#cfc7b7', '#c4b8a3', '#b1a68f', '#9c8f78', '#e6e2d8'];

export const snap = (value: number, step = GRID) => Math.round(value / step) * step;
export const snapPt = (p: Pt): Pt => ({ x: snap(p.x), y: snap(p.y) });

export const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
export const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

const midpoint = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const straightDistance = (wall: Wall) => dist(wall.a, wall.b);

/** Figma-style Bend handle: quadratic Bézier control; absent / centred means straight. */
export function wallControlPoint(wall: Wall): Pt {
  return wall.curve ?? midpoint(wall.a, wall.b);
}

export function isCurvedWall(wall: Wall): boolean {
  return dist(wallControlPoint(wall), midpoint(wall.a, wall.b)) > 1;
}

function quadraticPoint(wall: Wall, t: number): Pt {
  const inverse = 1 - t;
  const control = wallControlPoint(wall);
  return {
    x: inverse * inverse * wall.a.x + 2 * inverse * t * control.x + t * t * wall.b.x,
    y: inverse * inverse * wall.a.y + 2 * inverse * t * control.y + t * t * wall.b.y,
  };
}

function tangentAt(wall: Wall, t: number): Pt {
  const inverse = 1 - t;
  const control = wallControlPoint(wall);
  const x = 2 * inverse * (control.x - wall.a.x) + 2 * t * (wall.b.x - control.x);
  const y = 2 * inverse * (control.y - wall.a.y) + 2 * t * (wall.b.y - control.y);
  const length = Math.hypot(x, y);
  if (length < 1e-6) {
    const dx = wall.b.x - wall.a.x;
    const dy = wall.b.y - wall.a.y;
    const fallback = Math.hypot(dx, dy) || 1;
    return { x: dx / fallback, y: dy / fallback };
  }
  return { x: x / length, y: y / length };
}

type CurveSample = { point: Pt; length: number; t: number };

function curveSamples(wall: Wall, count = 32): CurveSample[] {
  const samples: CurveSample[] = [];
  let length = 0;
  let previous = quadraticPoint(wall, 0);
  samples.push({ point: previous, length, t: 0 });
  for (let index = 1; index <= count; index += 1) {
    const t = index / count;
    const point = quadraticPoint(wall, t);
    length += dist(previous, point);
    samples.push({ point, length, t });
    previous = point;
  }
  return samples;
}

function mixPoint(a: Pt, b: Pt, k: number): Pt {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

function splitBezier(a: Pt, b: Pt, c: Pt, t: number): { left: [Pt, Pt, Pt]; right: [Pt, Pt, Pt] } {
  const ab = mixPoint(a, b, t);
  const bc = mixPoint(b, c, t);
  const middle = mixPoint(ab, bc, t);
  return { left: [a, ab, middle], right: [middle, bc, c] };
}

export function curveParameterAtOffset(wall: Wall, offset: number): number {
  const samples = curveSamples(wall);
  const total = samples[samples.length - 1].length || 1;
  const target = Math.max(0, Math.min(total, offset));
  for (let index = 1; index < samples.length; index += 1) {
    const current = samples[index];
    if (target > current.length && index < samples.length - 1) continue;
    const previous = samples[index - 1];
    const span = current.length - previous.length || 1;
    const fraction = Math.max(0, Math.min(1, (target - previous.length) / span));
    return previous.t + (current.t - previous.t) * fraction;
  }
  return 1;
}

export function curvedSlice(wall: Wall, startOffset: number, endOffset: number): { a: Pt; b: Pt; curve: Pt } {
  const total = wallLength(wall);
  const from = curveParameterAtOffset(wall, Math.max(0, Math.min(total, startOffset)));
  const to = curveParameterAtOffset(wall, Math.max(0, Math.min(total, endOffset)));
  const p0 = wall.a;
  const p1 = wallControlPoint(wall);
  const p2 = wall.b;
  if (from <= 1e-6 && to >= 1 - 1e-6) return { a: p0, b: p2, curve: p1 };

  let slice: [Pt, Pt, Pt] = [p0, p1, p2];
  if (from > 1e-6) slice = splitBezier(p0, p1, p2, from).right;
  if (to < 1 - 1e-6) {
    const remaining = to - from;
    const relative = from > 1e-6 ? remaining / (1 - from) : to;
    slice = splitBezier(...slice, relative).left;
  }
  return { a: slice[0], b: slice[2], curve: slice[1] };
}

function sampleAtOffset(wall: Wall, offset: number): { point: Pt; tangent: Pt } {
  const t = curveParameterAtOffset(wall, offset);
  return { point: quadraticPoint(wall, t), tangent: tangentAt(wall, t) };
}

export function wallLength(wall: Wall): number {
  if (!isCurvedWall(wall)) return straightDistance(wall);
  const samples = curveSamples(wall);
  return samples[samples.length - 1].length;
}

/** Tangent angle in plan radians; `offset` defaults to wall midpoint. */
export function wallAngleAt(wall: Wall, offset = wallLength(wall) / 2): number {
  if (!isCurvedWall(wall)) return Math.atan2(wall.b.y - wall.a.y, wall.b.x - wall.a.x);
  const tangent = sampleAtOffset(wall, offset).tangent;
  return Math.atan2(tangent.y, tangent.x);
}

export const wallAngle = (wall: Wall) => wallAngleAt(wall);

export function pointOnWall(wall: Wall, offset: number, normal = 0): Pt {
  if (!isCurvedWall(wall)) {
    const length = straightDistance(wall);
    if (length === 0) return wall.a;
    const dir = { x: (wall.b.x - wall.a.x) / length, y: (wall.b.y - wall.a.y) / length };
    const n = { x: -dir.y, y: dir.x };
    return {
      x: wall.a.x + dir.x * offset + n.x * normal,
      y: wall.a.y + dir.y * offset + n.y * normal,
    };
  }
  const { point, tangent } = sampleAtOffset(wall, offset);
  const n = { x: -tangent.y, y: tangent.x };
  return { x: point.x + n.x * normal, y: point.y + n.y * normal };
}

export function projectOnWall(wall: Wall, p: Pt): { offset: number; distance: number } {
  if (!isCurvedWall(wall)) {
    const length = straightDistance(wall);
    if (length === 0) return { offset: 0, distance: dist(p, wall.a) };
    const dir = { x: (wall.b.x - wall.a.x) / length, y: (wall.b.y - wall.a.y) / length };
    const t = (p.x - wall.a.x) * dir.x + (p.y - wall.a.y) * dir.y;
    const clamped = Math.max(0, Math.min(length, t));
    const foot = { x: wall.a.x + dir.x * clamped, y: wall.a.y + dir.y * clamped };
    return { offset: clamped, distance: dist(p, foot) };
  }

  const length = wallLength(wall);
  const distanceAt = (offset: number): number => dist(p, pointOnWall(wall, offset));
  let bestOffset = 0;
  let bestDistance = Infinity;
  const slices = 48;
  for (let index = 0; index <= slices; index += 1) {
    const offset = (length * index) / slices;
    const distance = distanceAt(offset);
    if (distance < bestDistance) {
      bestOffset = offset;
      bestDistance = distance;
    }
  }

  const span = length / slices;
  let lower = Math.max(0, bestOffset - span);
  let upper = Math.min(length, bestOffset + span);
  for (let iteration = 0; iteration < 28; iteration += 1) {
    const first = lower + (upper - lower) / 3;
    const second = upper - (upper - lower) / 3;
    if (distanceAt(first) < distanceAt(second)) upper = second;
    else lower = first;
  }
  const offset = (lower + upper) / 2;
  return { offset, distance: distanceAt(offset) };
}

export function polygonArea(points: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

export function polygonPerimeter(points: Pt[]): number {
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    total += dist(points[i], points[(i + 1) % points.length]);
  }
  return total;
}

export function polygonCentroid(points: Pt[]): Pt {
  const area = polygonArea(points);
  if (Math.abs(area) < 1e-6) {
    return {
      x: points.reduce((s, p) => s + p.x, 0) / points.length,
      y: points.reduce((s, p) => s + p.y, 0) / points.length,
    };
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const cross = a.x * b.y - b.x * a.y;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  return { x: cx / (6 * area), y: cy / (6 * area) };
}

export function pointInPolygon(point: Pt, polygon: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Footprint corners of a rotated furniture item, in plan millimetres. */
export function footprintCorners(item: Pick<FurnitureItem, 'x' | 'y' | 'w' | 'd' | 'rotation'>): Pt[] {
  const rad = (item.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = item.w / 2;
  const hd = item.d / 2;
  return [
    { x: -hw, y: -hd },
    { x: hw, y: -hd },
    { x: hw, y: hd },
    { x: -hw, y: hd },
  ].map((p) => ({
    x: item.x + p.x * cos - p.y * sin,
    y: item.y + p.x * sin + p.y * cos,
  }));
}

function axesOf(points: Pt[]): Pt[] {
  const axes: Pt[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const edge = sub(b, a);
    const len = Math.hypot(edge.x, edge.y) || 1;
    axes.push({ x: -edge.y / len, y: edge.x / len });
  }
  return axes;
}

function project(points: Pt[], axis: Pt): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    const value = p.x * axis.x + p.y * axis.y;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return [min, max];
}

/** Separating-axis test for two convex polygons. */
export function polygonsOverlap(a: Pt[], b: Pt[]): boolean {
  for (const axis of [...axesOf(a), ...axesOf(b)]) {
    const [aMin, aMax] = project(a, axis);
    const [bMin, bMax] = project(b, axis);
    if (aMax < bMin || bMax < aMin) return false;
  }
  return true;
}

export function segmentsIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const orient = (p: Pt, q: Pt, r: Pt) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

/** A footprint is inside when its corners and edge midpoints all sit inside. */
export function footprintInsideRoom(item: FurnitureItem, room: Room): boolean {
  const corners = footprintCorners(item);
  const samples = [...corners];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    samples.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }
  return samples.every((p) => pointInPolygon(p, room.points));
}

export function openingSpan(floor: Floor, opening: Opening) {
  const wall = floor.walls.find((w) => w.id === opening.wallId);
  if (!wall) return null;
  const start = pointOnWall(wall, opening.offset - opening.width / 2);
  const end = pointOnWall(wall, opening.offset + opening.width / 2);
  return { wall, start, end };
}

/**
 * Every opening that cuts this wall, including openings recorded against a
 * coincident neighbour wall. Two rooms that share a boundary each keep their
 * own wall run, so a door placed on one run must also break the other one —
 * otherwise the doorway is covered by the neighbour's solid wall.
 */
export type OpeningCut = { opening: Opening; start: number; end: number };

export function openingsForWall(floor: Floor, wall: Wall): OpeningCut[] {
  const length = wallLength(wall);
  if (length === 0) return [];
  const dir = { x: (wall.b.x - wall.a.x) / length, y: (wall.b.y - wall.a.y) / length };
  const cuts: OpeningCut[] = [];

  for (const opening of floor.openings) {
    if (opening.wallId === wall.id) {
      cuts.push({
        opening,
        start: Math.max(0, opening.offset - opening.width / 2),
        end: Math.min(length, opening.offset + opening.width / 2),
      });
      continue;
    }

    const host = floor.walls.find((entry) => entry.id === opening.wallId);
    if (!host) continue;
    const hostLength = wallLength(host);
    if (hostLength === 0) continue;
    const hostDir = { x: (host.b.x - host.a.x) / hostLength, y: (host.b.y - host.a.y) / hostLength };

    // Parallel (either direction) and lying on the same line.
    const cross = Math.abs(dir.x * hostDir.y - dir.y * hostDir.x);
    if (cross > 0.03) continue;
    const lateral = Math.abs((host.a.x - wall.a.x) * -dir.y + (host.a.y - wall.a.y) * dir.x);
    if (lateral > Math.max(45, wall.thickness * 0.9)) continue;

    const centre = pointOnWall(host, opening.offset);
    const centreT = (centre.x - wall.a.x) * dir.x + (centre.y - wall.a.y) * dir.y;
    const start = Math.max(0, centreT - opening.width / 2);
    const end = Math.min(length, centreT + opening.width / 2);
    if (end - start > 1) cuts.push({ opening, start, end });
  }

  return cuts.sort((a, b) => a.start - b.start);
}

/** Solid stretches of a wall after every shared opening is removed. */
export function wallSegmentsFor(floor: Floor, wall: Wall): Array<[number, number]> {
  const length = wallLength(wall);
  if (length === 0) return [];
  const cuts = openingsForWall(floor, wall);
  const segments: Array<[number, number]> = [];
  let cursor = 0;
  for (const cut of cuts) {
    if (cut.start > cursor + 1) segments.push([cursor, cut.start]);
    cursor = Math.max(cursor, cut.end);
  }
  if (cursor < length - 1) segments.push([cursor, length]);
  if (!segments.length) segments.push([0, length]);
  if (!isCurvedWall(wall)) return segments;

  // Facet a curved arc smoothly; openings still cut arc-length intervals.
  const subdivided: Array<[number, number]> = [];
  for (const [from, to] of segments) {
    const pieces = Math.max(1, Math.ceil((to - from) / 300));
    for (let index = 0; index < pieces; index += 1) {
      subdivided.push([from + ((to - from) * index) / pieces, from + ((to - from) * (index + 1)) / pieces]);
    }
  }
  return subdivided;
}

/** True when `cover` lies on the same line as `wall` and spans all of it. */
function coversWall(cover: Wall, wall: Wall): boolean {
  const coverLength = wallLength(cover);
  const length = wallLength(wall);
  if (coverLength < length - 1) return false;
  if (Math.abs(cover.thickness - wall.thickness) > 2) return false;
  const dir = { x: (wall.b.x - wall.a.x) / (length || 1), y: (wall.b.y - wall.a.y) / (length || 1) };
  const coverDir = {
    x: (cover.b.x - cover.a.x) / (coverLength || 1),
    y: (cover.b.y - cover.a.y) / (coverLength || 1),
  };
  if (Math.abs(dir.x * coverDir.y - dir.y * coverDir.x) > 0.02) return false;
  const lateral = Math.abs((cover.a.x - wall.a.x) * -dir.y + (cover.a.y - wall.a.y) * dir.x);
  if (lateral > 30) return false;
  const project = (p: Pt) => (p.x - wall.a.x) * dir.x + (p.y - wall.a.y) * dir.y;
  const c0 = project(cover.a);
  const c1 = project(cover.b);
  const lo = Math.min(c0, c1);
  const hi = Math.max(c0, c1);
  return lo <= 1 && hi >= length - 1;
}

/**
 * Draw one wall per shared boundary. Rooms keep their own wall runs, so an
 * attached room leaves a redundant copy of the shared run; hiding the covered
 * copy stops z-fighting in 3D and double ink in the plan.
 */
export function visibleWalls(floor: Floor): Wall[] {
  return floor.walls.filter((wall, index) => {
    for (let i = 0; i < floor.walls.length; i += 1) {
      if (i === index) continue;
      const other = floor.walls[i];
      if (!coversWall(other, wall)) continue;
      const otherLength = wallLength(other);
      const length = wallLength(wall);
      // Equal-length duplicates: keep the first in document order.
      if (otherLength > length + 1) return false;
      if (otherLength <= length + 1 && i < index) return false;
    }
    return true;
  });
}

/** Unique wall runs, used by the material estimate so shared walls count once. */
export function uniqueWalls(floor: Floor): Wall[] {
  const seen = new Set<string>();
  const out: Wall[] = [];
  for (const wall of floor.walls) {
    const a = `${Math.round(wall.a.x)}:${Math.round(wall.a.y)}`;
    const b = `${Math.round(wall.b.x)}:${Math.round(wall.b.y)}`;
    const curveKey = wall.curve ? `${Math.round(wall.curve.x)}:${Math.round(wall.curve.y)}` : '';
    const key = `${[a, b].sort().join('|')}|${curveKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(wall);
  }
  return out;
}

/** True when every vertex of `inner` sits inside `outer`. */
export function polygonInsidePolygon(inner: Pt[], outer: Pt[]): boolean {
  return inner.length >= 3 && inner.every((point) => pointInPolygon(point, outer));
}

/** Stair polygons on a floor. The floor above must cut a void over each one. */
export function stairVoids(floor: Floor): Pt[][] {
  return floor.rooms.filter((room) => room.kind === 'stair').map((room) => room.points);
}

export function validateOpening(
  floor: Floor,
  wallId: string,
  offset: number,
  width: number,
  ignoreId?: string,
): Validation {
  const wall = floor.walls.find((w) => w.id === wallId);
  if (!wall) return { ok: false, reason: 'That wall no longer exists.' };
  const length = wallLength(wall);
  if (length < MIN_WALL) return { ok: false, reason: 'The wall is too short to host an opening.' };
  if (width <= 0) return { ok: false, reason: 'The opening needs a width.' };
  if (offset - width / 2 < OPENING_CLEARANCE) {
    return { ok: false, reason: `Keep at least ${OPENING_CLEARANCE} mm between the opening and the wall end.` };
  }
  if (offset + width / 2 > length - OPENING_CLEARANCE) {
    return { ok: false, reason: `Keep at least ${OPENING_CLEARANCE} mm between the opening and the wall end.` };
  }
  const others = floor.openings.filter((o) => o.wallId === wallId && o.id !== ignoreId);
  for (const other of others) {
    const minimum = (width + other.width) / 2 + OPENING_CLEARANCE;
    if (Math.abs(other.offset - offset) < minimum) {
      return { ok: false, reason: 'This opening would overlap another opening on the same wall.' };
    }
  }
  return { ok: true };
}

function doorZones(floor: Floor, ignoreId?: string): Array<{ id: string; polygon: Pt[] }> {
  const zones: Array<{ id: string; polygon: Pt[] }> = [];
  for (const opening of floor.openings) {
    if (opening.kind !== 'door' || opening.id === ignoreId) continue;
    const span = openingSpan(floor, opening);
    if (!span) continue;
    const { wall, start, end } = span;
    const length = wallLength(wall) || 1;
    const dir = { x: (wall.b.x - wall.a.x) / length, y: (wall.b.y - wall.a.y) / length };
    const normal = { x: -dir.y, y: dir.x };
    for (const side of [1, -1] as const) {
      // Only the side that actually opens into a room needs clearance.
      const centre = {
        x: (start.x + end.x) / 2 + normal.x * (DOOR_CLEARANCE / 2) * side,
        y: (start.y + end.y) / 2 + normal.y * (DOOR_CLEARANCE / 2) * side,
      };
      if (!floor.rooms.some((room) => pointInPolygon(centre, room.points))) continue;
      zones.push({
        id: opening.id,
        polygon: [
          start,
          end,
          { x: end.x + normal.x * DOOR_CLEARANCE * side, y: end.y + normal.y * DOOR_CLEARANCE * side },
          { x: start.x + normal.x * DOOR_CLEARANCE * side, y: start.y + normal.y * DOOR_CLEARANCE * side },
        ],
      });
    }
  }
  return zones;
}

export function validateFurniture(
  floor: Floor,
  item: FurnitureItem,
  ignoreId?: string,
): Validation {
  if (floor.rooms.length === 0) {
    return { ok: false, reason: 'Draw a closed room before placing furniture.' };
  }
  const homes = floor.rooms.filter(
    (room) => room.kind !== 'stair' && footprintInsideRoom(item, room),
  );
  if (homes.length === 0) {
    return {
      ok: false,
      reason: 'Outside every room. A piece must sit fully inside one closed room.',
    };
  }
  const corners = footprintCorners(item);
  const neighbours = floor.furniture.filter((other) => other.id !== ignoreId);
  for (const other of neighbours) {
    if (polygonsOverlap(corners, footprintCorners(other))) {
      return { ok: false, reason: `Overlaps ${other.name}. Clear space before placing.` };
    }
  }
  for (const zone of doorZones(floor, item.id)) {
    if (polygonsOverlap(corners, zone.polygon)) {
      return { ok: false, reason: `Blocks a door. Keep ${DOOR_CLEARANCE} mm clear in front of every door.` };
    }
  }
  return { ok: true };
}

export type Estimate = {
  floorArea: number;
  /** Balcony area, counted outdoors and never added to indoor floor area. */
  balconyArea: number;
  wallLength: number;
  wallVolume: number;
  wallArea: number;
  openingArea: number;
  doors: number;
  windows: number;
  rooms: number;
  balconies: number;
  pieces: number;
  cementBags: number;
  sand: number;
  aggregate: number;
  steel: number;
  bricks: number;
  paint: number;
  primer: number;
  plywoodSheets: number;
  electrical: number;
  plumbing: number;
};

export function estimate(floor: Floor, wallHeight: number): Estimate {
  const walls = uniqueWalls(floor);
  const indoorRooms = floor.rooms.filter((room) => room.kind === 'room');
  const balconyRooms = floor.rooms.filter((room) => room.kind === 'balcony');
  const floorAreaMm2 = indoorRooms.reduce((sum, room) => sum + Math.abs(polygonArea(room.points)), 0);
  const balconyAreaMm2 = balconyRooms.reduce((sum, room) => sum + Math.abs(polygonArea(room.points)), 0);
  const wallLengthMm = walls.reduce((sum, wall) => sum + wallLength(wall), 0);
  const wallVolumeMm3 = walls.reduce(
    (sum, wall) => sum + wallLength(wall) * wall.thickness * wallHeight,
    0,
  );
  const openingAreaMm2 = floor.openings.reduce(
    (sum, opening) => sum + opening.width * opening.height,
    0,
  );
  const grossWallAreaMm2 = wallLengthMm * wallHeight;
  const netWallAreaMm2 = Math.max(0, grossWallAreaMm2 - openingAreaMm2);

  const floorArea = floorAreaMm2 / 1_000_000;
  const balconyArea = balconyAreaMm2 / 1_000_000;
  const wallVolume = wallVolumeMm3 / 1_000_000_000;
  const wallArea = grossWallAreaMm2 / 1_000_000;
  const openingArea = openingAreaMm2 / 1_000_000;
  const slabVolume = floorArea * 0.125;
  const brickwork = wallVolume;

  const doors = floor.openings.filter((o) => o.kind === 'door').length;
  const windows = floor.openings.filter((o) => o.kind === 'window').length;
  const wetRooms = indoorRooms.filter((r) => /kitchen|bath|toilet|wash/i.test(r.name)).length;

  return {
    floorArea,
    balconyArea,
    wallLength: wallLengthMm / 1000,
    wallVolume,
    wallArea,
    openingArea,
    doors,
    windows,
    rooms: indoorRooms.length,
    balconies: balconyRooms.length,
    pieces: floor.furniture.length,
    cementBags: Math.ceil(brickwork * 1.4 + slabVolume * 6),
    sand: +(brickwork * 0.25 + slabVolume * 0.45).toFixed(2),
    aggregate: +(slabVolume * 0.85).toFixed(2),
    steel: Math.round(slabVolume * 80 + brickwork * 25),
    bricks: Math.ceil(brickwork * 500),
    paint: Math.ceil((netWallAreaMm2 / 1_000_000) * 0.25),
    primer: Math.ceil((netWallAreaMm2 / 1_000_000) * 0.1),
    plywoodSheets: Math.ceil((floorArea + balconyArea) / 2.88),
    electrical: indoorRooms.length * 4 + 2,
    plumbing: wetRooms * 3 + 2,
  };
}

export function totalEstimate(doc: BlueprintDoc): Estimate {
  return doc.floors.reduce<Estimate>(
    (sum, floor) => {
      const e = estimate(floor, doc.wallHeight);
      return {
        floorArea: sum.floorArea + e.floorArea,
        balconyArea: sum.balconyArea + e.balconyArea,
        wallLength: sum.wallLength + e.wallLength,
        wallVolume: sum.wallVolume + e.wallVolume,
        wallArea: sum.wallArea + e.wallArea,
        openingArea: sum.openingArea + e.openingArea,
        doors: sum.doors + e.doors,
        windows: sum.windows + e.windows,
        rooms: sum.rooms + e.rooms,
        balconies: sum.balconies + e.balconies,
        pieces: sum.pieces + e.pieces,
        cementBags: sum.cementBags + e.cementBags,
        sand: +(sum.sand + e.sand).toFixed(2),
        aggregate: +(sum.aggregate + e.aggregate).toFixed(2),
        steel: sum.steel + e.steel,
        bricks: sum.bricks + e.bricks,
        paint: sum.paint + e.paint,
        primer: sum.primer + e.primer,
        plywoodSheets: sum.plywoodSheets + e.plywoodSheets,
        electrical: sum.electrical + e.electrical,
        plumbing: sum.plumbing + e.plumbing,
      };
    },
    {
      floorArea: 0, balconyArea: 0, wallLength: 0, wallVolume: 0, wallArea: 0, openingArea: 0,
      doors: 0, windows: 0, rooms: 0, balconies: 0, pieces: 0, cementBags: 0, sand: 0,
      aggregate: 0, steel: 0, bricks: 0, paint: 0, primer: 0,
      plywoodSheets: 0, electrical: 0, plumbing: 0,
    },
  );
}

export const mm = (value: number) => `${Math.round(value)} mm`;
export const m2 = (value: number) => `${value.toFixed(2)} m²`;
