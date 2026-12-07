import { uid } from '../lib/store';
import { wallAngle, wallLength } from './geometry';
import type { Floor, Note, Opening, Pt, Room, Wall } from './types';

export type SelectionIds = {
  walls: Set<string>;
  rooms: Set<string>;
  openings: Set<string>;
  furniture: Set<string>;
  notes: Set<string>;
};

/** Split a flat list of object ids (as produced by the marquee) by prefix. */
export function splitSelection(ids: string[]): SelectionIds {
  const out: SelectionIds = {
    walls: new Set(),
    rooms: new Set(),
    openings: new Set(),
    furniture: new Set(),
    notes: new Set(),
  };
  for (const id of ids) {
    if (id.startsWith('wall_')) out.walls.add(id);
    else if (id.startsWith('room_')) out.rooms.add(id);
    else if (id.startsWith('opening_')) out.openings.add(id);
    else if (id.startsWith('piece_')) out.furniture.add(id);
    else if (id.startsWith('note_')) out.notes.add(id);
  }
  return out;
}

export function selectedIds(selection: SelectionIds): string[] {
  return [
    ...selection.walls,
    ...selection.rooms,
    ...selection.openings,
    ...selection.furniture,
    ...selection.notes,
  ];
}

function selectionPoints(floor: Floor, ids: SelectionIds): Pt[] {
  const points: Pt[] = [];
  floor.walls.filter((w) => ids.walls.has(w.id)).forEach((w) => points.push(w.a, w.b));
  floor.rooms.filter((r) => ids.rooms.has(r.id)).forEach((r) => points.push(...r.points));
  floor.furniture.filter((f) => ids.furniture.has(f.id)).forEach((f) => points.push({ x: f.x, y: f.y }));
  floor.notes
    ?.filter((n) => ids.notes.has(n.id))
    .forEach((n) => points.push({ x: n.x, y: n.y }));
  return points;
}

export function selectionCentre(floor: Floor, ids: SelectionIds): Pt | null {
  const points = selectionPoints(floor, ids);
  if (!points.length) return null;
  const minX = Math.min(...points.map((p) => p.x));
  const maxX = Math.max(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const maxY = Math.max(...points.map((p) => p.y));
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

export function moveSelection(floor: Floor, ids: SelectionIds, dx: number, dy: number): Floor {
  const move = (p: Pt): Pt => ({ x: p.x + dx, y: p.y + dy });
  return {
    ...floor,
    walls: floor.walls.map((w) => (ids.walls.has(w.id) ? { ...w, a: move(w.a), b: move(w.b) } : w)),
    rooms: floor.rooms.map((r) => (ids.rooms.has(r.id) ? { ...r, points: r.points.map(move) } : r)),
    furniture: floor.furniture.map((f) =>
      ids.furniture.has(f.id) ? { ...f, x: f.x + dx, y: f.y + dy } : f,
    ),
    notes: (floor.notes ?? []).map((n) =>
      ids.notes.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n,
    ),
  };
}

export type CopyResult = { floor: Floor; ids: string[] };

export function copySelection(floor: Floor, ids: SelectionIds, dx = 0, dy = 0): CopyResult {
  const move = (p: Pt): Pt => ({ x: p.x + dx, y: p.y + dy });
  const wallMap = new Map<string, string>();
  const newIds: string[] = [];

  const walls: Wall[] = floor.walls
    .filter((w) => ids.walls.has(w.id))
    .map((w) => {
      const id = uid('wall');
      wallMap.set(w.id, id);
      newIds.push(id);
      return { ...w, id, a: move(w.a), b: move(w.b) };
    });

  const rooms: Room[] = floor.rooms
    .filter((r) => ids.rooms.has(r.id))
    .map((r) => {
      const id = uid('room');
      newIds.push(id);
      return { ...r, id, points: r.points.map(move) };
    });

  const openings: Opening[] = floor.openings
    .filter((o) => wallMap.has(o.wallId) || ids.openings.has(o.id))
    .filter((o) => wallMap.has(o.wallId))
    .map((o) => {
      const id = uid('opening');
      newIds.push(id);
      return { ...o, id, wallId: wallMap.get(o.wallId) ?? o.wallId };
    });

  const furniture = floor.furniture
    .filter((f) => ids.furniture.has(f.id))
    .map((f) => {
      const id = uid('piece');
      newIds.push(id);
      return { ...f, id, x: f.x + dx, y: f.y + dy };
    });

  const notes = (floor.notes ?? [])
    .filter((n) => ids.notes.has(n.id))
    .map((n) => {
      const id = uid('note');
      newIds.push(id);
      return { ...n, id, x: n.x + dx, y: n.y + dy };
    });

  return {
    floor: {
      ...floor,
      walls: [...floor.walls, ...walls],
      rooms: [...floor.rooms, ...rooms],
      openings: [...floor.openings, ...openings],
      furniture: [...floor.furniture, ...furniture],
      notes: [...(floor.notes ?? []), ...notes],
    },
    ids: newIds,
  };
}

export function rotateSelection(floor: Floor, ids: SelectionIds, degrees: number): Floor {
  const centre = selectionCentre(floor, ids);
  if (!centre) return floor;
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rotate = (p: Pt): Pt => ({
    x: centre.x + (p.x - centre.x) * cos - (p.y - centre.y) * sin,
    y: centre.y + (p.x - centre.x) * sin + (p.y - centre.y) * cos,
  });
  return {
    ...floor,
    walls: floor.walls.map((w) => (ids.walls.has(w.id) ? { ...w, a: rotate(w.a), b: rotate(w.b) } : w)),
    rooms: floor.rooms.map((r) => (ids.rooms.has(r.id) ? { ...r, points: r.points.map(rotate) } : r)),
    furniture: floor.furniture.map((f) =>
      ids.furniture.has(f.id)
        ? { ...f, ...rotate({ x: f.x, y: f.y }), rotation: (f.rotation + degrees + 360) % 360 }
        : f,
    ),
    notes: (floor.notes ?? []).map((n) => (ids.notes.has(n.id) ? { ...n, ...rotate(n) } : n)),
  };
}

export function mirrorSelection(floor: Floor, ids: SelectionIds, axis: 'h' | 'v'): Floor {
  const centre = selectionCentre(floor, ids);
  if (!centre) return floor;
  const mirror = (p: Pt): Pt =>
    axis === 'v' ? { x: centre.x * 2 - p.x, y: p.y } : { x: p.x, y: centre.y * 2 - p.y };
  return {
    ...floor,
    walls: floor.walls.map((w) => (ids.walls.has(w.id) ? { ...w, a: mirror(w.a), b: mirror(w.b) } : w)),
    rooms: floor.rooms.map((r) => (ids.rooms.has(r.id) ? { ...r, points: r.points.map(mirror) } : r)),
    furniture: floor.furniture.map((f) =>
      ids.furniture.has(f.id)
        ? {
            ...f,
            ...mirror({ x: f.x, y: f.y }),
            rotation:
              axis === 'v' ? (180 - f.rotation + 360) % 360 : (360 - f.rotation) % 360,
          }
        : f,
    ),
    notes: (floor.notes ?? []).map((n) => (ids.notes.has(n.id) ? { ...n, ...mirror(n) } : n)),
  };
}

/** Duplicate selected walls as parallel runs, `distance` mm to the left normal. */
export function offsetSelection(floor: Floor, ids: SelectionIds, distance: number): Floor {
  const walls = floor.walls
    .filter((w) => ids.walls.has(w.id))
    .map((w) => {
      const angle = wallAngle(w);
      const nx = -Math.sin(angle) * distance;
      const ny = Math.cos(angle) * distance;
      return {
        ...w,
        id: uid('wall'),
        a: { x: w.a.x + nx, y: w.a.y + ny },
        b: { x: w.b.x + nx, y: w.b.y + ny },
      };
    });
  return { ...floor, walls: [...floor.walls, ...walls] };
}

function lineIntersection(a: Pt, b: Pt, c: Pt, d: Pt): { point: Pt; t: number; u: number } | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const denominator = r.x * s.y - r.y * s.x;
  if (Math.abs(denominator) < 1e-9) return null;
  const q = { x: c.x - a.x, y: c.y - a.y };
  const t = (q.x * s.y - q.y * s.x) / denominator;
  const u = (q.x * r.y - q.y * r.x) / denominator;
  return { point: { x: a.x + r.x * t, y: a.y + r.y * t }, t, u };
}

/**
 * Trim or extend one end of a wall to the nearest crossing wall.
 * `trim` shortens the wall to the first intersection inside its run;
 * `extend` pushes the end out to the first intersection beyond it.
 */
export function trimOrExtendWall(
  floor: Floor,
  wallId: string,
  end: 'a' | 'b',
  mode: 'trim' | 'extend',
): { floor: Floor; length: number } | null {
  const wall = floor.walls.find((w) => w.id === wallId);
  if (!wall) return null;

  let best: { point: Pt; score: number } | null = null;
  for (const other of floor.walls) {
    if (other.id === wall.id) continue;
    const hit = lineIntersection(wall.a, wall.b, other.a, other.b);
    if (!hit) continue;
    // The other wall must actually contain the crossing point.
    if (hit.u < -0.001 || hit.u > 1.001) continue;
    if (mode === 'trim') {
      if (hit.t <= 0.02 || hit.t >= 0.98) continue;
      const score = end === 'b' ? 1 - hit.t : hit.t;
      if (!best || score < best.score) best = { point: hit.point, score };
    } else {
      if (end === 'b' && hit.t <= 1.02) continue;
      if (end === 'a' && hit.t >= -0.02) continue;
      const score = end === 'b' ? hit.t : -hit.t;
      if (!best || score < best.score) best = { point: hit.point, score };
    }
  }
  if (!best) return null;

  const next: Wall = { ...wall, [end]: best.point } as Wall;
  const length = wallLength(next);
  const dropped = floor.openings.filter((opening) => {
    if (opening.wallId !== wall.id) return false;
    return opening.offset - opening.width / 2 < 0 || opening.offset + opening.width / 2 > length;
  });
  return {
    floor: {
      ...floor,
      walls: floor.walls.map((w) => (w.id === wall.id ? next : w)),
      openings: floor.openings.filter((o) => !dropped.some((entry) => entry.id === o.id)),
    },
    length,
  };
}

export function toggleHatch(floor: Floor, ids: SelectionIds): Floor {
  return {
    ...floor,
    rooms: floor.rooms.map((room) => (ids.rooms.has(room.id) ? { ...room, hatch: !room.hatch } : room)),
  };
}

export function addNote(floor: Floor, point: Pt, text: string): { floor: Floor; id: string } {
  const note: Note = { id: uid('note'), x: point.x, y: point.y, text: text.trim() || 'Note' };
  return { floor: { ...floor, notes: [...(floor.notes ?? []), note] }, id: note.id };
}

export function setNoteText(floor: Floor, id: string, text: string): Floor {
  return {
    ...floor,
    notes: (floor.notes ?? []).map((note) => (note.id === id ? { ...note, text } : note)),
  };
}

export type Block = {
  id: string;
  name: string;
  createdAt: string;
  /** Bounding box minimum, so blocks can be re-inserted at a clicked point. */
  origin: Pt;
  walls: Wall[];
  rooms: Room[];
  openings: Opening[];
  furniture: Floor['furniture'];
  notes: Note[];
};

const BLOCK_KEY = 'kotha:blocks:v1';

export function readBlocks(): Block[] {
  try {
    const raw = window.localStorage.getItem(BLOCK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Block[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeBlocks(blocks: Block[]): void {
  try {
    window.localStorage.setItem(BLOCK_KEY, JSON.stringify(blocks));
  } catch {
    /* local storage can be full or blocked; the in-memory action still works */
  }
}

export function saveBlock(floor: Floor, ids: SelectionIds, name: string): Block | null {
  const points = selectionPoints(floor, ids);
  if (!points.length) return null;
  const origin = {
    x: Math.min(...points.map((p) => p.x)),
    y: Math.min(...points.map((p) => p.y)),
  };
  const relative = (p: Pt): Pt => ({ x: p.x - origin.x, y: p.y - origin.y });
  const block: Block = {
    id: uid('block'),
    name: name.trim() || `Block ${readBlocks().length + 1}`,
    createdAt: new Date().toISOString(),
    origin,
    walls: floor.walls
      .filter((w) => ids.walls.has(w.id))
      .map((w) => ({ ...w, a: relative(w.a), b: relative(w.b) })),
    rooms: floor.rooms
      .filter((r) => ids.rooms.has(r.id))
      .map((r) => ({ ...r, points: r.points.map(relative) })),
    openings: floor.openings.filter((o) => ids.walls.has(o.wallId)),
    furniture: floor.furniture
      .filter((f) => ids.furniture.has(f.id))
      .map((f) => ({ ...f, x: f.x - origin.x, y: f.y - origin.y })),
    notes: (floor.notes ?? [])
      .filter((n) => ids.notes.has(n.id))
      .map((n) => ({ ...n, x: n.x - origin.x, y: n.y - origin.y })),
  };
  writeBlocks([block, ...readBlocks()].slice(0, 40));
  return block;
}

export function deleteBlock(id: string): void {
  writeBlocks(readBlocks().filter((block) => block.id !== id));
}

export function insertBlock(floor: Floor, block: Block, at: Pt): CopyResult {
  const dx = at.x - block.origin.x;
  const dy = at.y - block.origin.y;
  const move = (p: Pt): Pt => ({ x: p.x + dx, y: p.y + dy });
  const wallMap = new Map<string, string>();
  const newIds: string[] = [];

  const walls = block.walls.map((w) => {
    const id = uid('wall');
    wallMap.set(w.id, id);
    newIds.push(id);
    return { ...w, id, a: move(w.a), b: move(w.b) };
  });
  const rooms = block.rooms.map((r) => {
    const id = uid('room');
    newIds.push(id);
    return { ...r, id, points: r.points.map(move) };
  });
  const openings = block.openings
    .filter((o) => wallMap.has(o.wallId))
    .map((o) => {
      const id = uid('opening');
      newIds.push(id);
      return { ...o, id, wallId: wallMap.get(o.wallId) as string };
    });
  const furniture = block.furniture.map((f) => {
    const id = uid('piece');
    newIds.push(id);
    return { ...f, id, x: f.x + dx, y: f.y + dy };
  });
  const notes = block.notes.map((n) => {
    const id = uid('note');
    newIds.push(id);
    return { ...n, id, x: n.x + dx, y: n.y + dy };
  });

  return {
    floor: {
      ...floor,
      walls: [...floor.walls, ...walls],
      rooms: [...floor.rooms, ...rooms],
      openings: [...floor.openings, ...openings],
      furniture: [...floor.furniture, ...furniture],
      notes: [...(floor.notes ?? []), ...notes],
    },
    ids: newIds,
  };
}

/** Scale the selection about its own centre. Wall thickness is unchanged. */
export function scaleSelection(floor: Floor, ids: SelectionIds, factor: number): Floor {
  const centre = selectionCentre(floor, ids);
  if (!centre || !Number.isFinite(factor) || factor <= 0) return floor;
  const scale = (p: Pt): Pt => ({
    x: centre.x + (p.x - centre.x) * factor,
    y: centre.y + (p.y - centre.y) * factor,
  });
  return {
    ...floor,
    walls: floor.walls.map((w) => (ids.walls.has(w.id) ? { ...w, a: scale(w.a), b: scale(w.b) } : w)),
    rooms: floor.rooms.map((r) => (ids.rooms.has(r.id) ? { ...r, points: r.points.map(scale) } : r)),
    furniture: floor.furniture.map((f) =>
      ids.furniture.has(f.id)
        ? {
            ...f,
            ...scale({ x: f.x, y: f.y }),
            w: f.w * factor,
            d: f.d * factor,
            h: f.h * factor,
          }
        : f,
    ),
    notes: (floor.notes ?? []).map((n) => (ids.notes.has(n.id) ? { ...n, ...scale(n) } : n)),
  };
}

/** Rectangular array: repeat the selection across rows and columns. */
export function arraySelection(
  floor: Floor,
  ids: SelectionIds,
  rows: number,
  cols: number,
  dx: number,
  dy: number,
): { floor: Floor; ids: string[] } {
  let current = floor;
  const created: string[] = [];
  const limit = Math.max(1, Math.min(20, rows)) * Math.max(1, Math.min(20, cols));
  for (let row = 0; row < Math.max(1, Math.min(20, rows)); row++) {
    for (let col = 0; col < Math.max(1, Math.min(20, cols)); col++) {
      if (row === 0 && col === 0) continue;
      const result = copySelection(current, ids, col * dx, row * dy);
      current = result.floor;
      created.push(...result.ids);
      if (created.length > limit * 8) break;
    }
  }
  return { floor: current, ids: created };
}

/** Split a wall at a fraction of its length; openings are reassigned. */
export function splitWall(floor: Floor, wallId: string, at = 0.5): { floor: Floor; ids: string[] } | null {
  const wall = floor.walls.find((w) => w.id === wallId);
  if (!wall) return null;
  const length = wallLength(wall);
  if (length < 600) return null;
  const t = Math.max(0.15, Math.min(0.85, at));
  const point = {
    x: wall.a.x + (wall.b.x - wall.a.x) * t,
    y: wall.a.y + (wall.b.y - wall.a.y) * t,
  };
  const firstLength = length * t;
  const firstId = uid('wall');
  const secondId = uid('wall');
  const first = { ...wall, id: firstId, b: point };
  const second = { ...wall, id: secondId, a: point };

  const openings = floor.openings.flatMap((opening) => {
    if (opening.wallId !== wallId) return [opening];
    const start = opening.offset - opening.width / 2;
    const end = opening.offset + opening.width / 2;
    if (end <= firstLength) return [opening];
    if (start >= firstLength) {
      return [{ ...opening, wallId: secondId, offset: opening.offset - firstLength }];
    }
    // An opening straddling the cut cannot be assigned to one wall.
    return [];
  });

  return {
    floor: {
      ...floor,
      walls: floor.walls.flatMap((w) => (w.id === wallId ? [first, second] : [w])),
      openings,
    },
    ids: [firstId, secondId],
  };
}

function sameDirection(a: Wall, b: Wall): boolean {
  const angleA = wallAngle(a);
  const angleB = wallAngle(b);
  const diff = Math.abs(Math.atan2(Math.sin(angleA - angleB), Math.cos(angleA - angleB)));
  if (Math.min(diff, Math.PI - diff) > 0.02) return false;
  const ab = { x: b.a.x - a.a.x, y: b.a.y - a.a.y };
  const length = wallLength(a) || 1;
  const cross = ((b.b.x - b.a.x) * (b.a.y - a.a.y) - (b.b.y - b.a.y) * (b.a.x - a.a.x));
  return Math.abs(cross) < length * 0.05 && Number.isFinite(ab.x);
}

const near = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2;

const meetsOther = (floor: Floor, wall: Wall, point: Pt) =>
  floor.walls.some((other) => other.id !== wall.id && (near(other.a, point) || near(other.b, point)));

/**
 * Detach the selected walls from their neighbours. Only ends that actually meet
 * another wall are marked free; they stop moving with, and stop being drawn as
 * joined to, the walls at that corner.
 */
export function unjoinWalls(floor: Floor, ids: SelectionIds): { floor: Floor; ends: number } {
  let ends = 0;
  const walls = floor.walls.map((wall) => {
    if (!ids.walls.has(wall.id)) return wall;
    const next = { ...wall };
    if (!wall.freeA && meetsOther(floor, wall, wall.a)) {
      next.freeA = true;
      ends++;
    }
    if (!wall.freeB && meetsOther(floor, wall, wall.b)) {
      next.freeB = true;
      ends++;
    }
    return next;
  });
  return { floor: { ...floor, walls }, ends };
}

/** Put detached ends of the selected walls back into their corners. */
export function rejoinWalls(floor: Floor, ids: SelectionIds): { floor: Floor; ends: number } {
  let ends = 0;
  const walls = floor.walls.map((wall) => {
    if (!ids.walls.has(wall.id) || (!wall.freeA && !wall.freeB)) return wall;
    ends += (wall.freeA ? 1 : 0) + (wall.freeB ? 1 : 0);
    const { freeA: _a, freeB: _b, ...rest } = wall;
    return rest as Wall;
  });
  return { floor: { ...floor, walls }, ends };
}

/** Join collinear selected walls that meet end-to-end into single runs. */
export function joinWalls(floor: Floor, ids: SelectionIds): { floor: Floor; joins: number } {
  let walls = [...floor.walls];
  let openings = [...floor.openings];
  let joins = 0;

  for (let i = 0; i < walls.length; i++) {
    for (let j = 0; j < walls.length; j++) {
      if (i === j) continue;
      const a = walls[i];
      const b = walls[j];
      if (!ids.walls.has(a.id) || !ids.walls.has(b.id)) continue;
      if (!sameDirection(a, b)) continue;
      let head = a;
      let tail = b;
      let shift = wallLength(a);
      if (near(a.a, b.b)) {
        head = b;
        tail = a;
        shift = wallLength(b);
      } else if (!near(a.b, b.a)) {
        continue;
      }
      const merged: Wall = {
        ...head,
        id: uid('wall'),
        b: { ...tail.b },
        thickness: Math.max(head.thickness, tail.thickness),
      };
      openings = openings.map((opening) =>
        opening.wallId === tail.id ? { ...opening, wallId: merged.id, offset: opening.offset + shift } : opening,
      );
      walls = walls.filter((wall) => wall.id !== a.id && wall.id !== b.id);
      walls.push(merged);
      joins++;
      i = -1;
      break;
    }
  }
  return { floor: { ...floor, walls, openings }, joins };
}

/** Remove duplicate walls, orphan openings and identical room labels. */
export function overkill(floor: Floor): { floor: Floor; removed: number } {
  const seenWalls = new Set<string>();
  const walls = floor.walls.filter((wall) => {
    const key = [wall.a.x, wall.a.y, wall.b.x, wall.b.y]
      .map((n) => Math.round(n))
      .sort()
      .join(':');
    if (seenWalls.has(key)) return false;
    seenWalls.add(key);
    return true;
  });
  const wallIds = new Set(walls.map((wall) => wall.id));
  const openings = floor.openings.filter((opening) => wallIds.has(opening.wallId));
  const seenRooms = new Set<string>();
  const rooms = floor.rooms.filter((room) => {
    const key = room.points.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).sort().join('|');
    if (seenRooms.has(key)) return false;
    seenRooms.add(key);
    return true;
  });
  const removed = floor.walls.length - walls.length + (floor.openings.length - openings.length) + (floor.rooms.length - rooms.length);
  return { floor: { ...floor, walls, openings, rooms }, removed };
}
