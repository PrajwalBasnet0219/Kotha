import { curvedSlice, pointOnWall, wallControlPoint, wallLength } from './geometry';
import type { Floor, Opening, Pt, Wall } from './types';

type Result = { floor: Floor; length: number } | null;
type Hit = { point: Pt; t: number; u: number };
type End = 'a' | 'b';
type Mode = 'trim' | 'extend';

const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const scale = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });

function intersect(a: Pt, b: Pt, c: Pt, d: Pt): Hit | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const denominator = r.x * s.y - r.y * s.x;
  if (Math.abs(denominator) < 1e-9) return null;
  const q = { x: c.x - a.x, y: c.y - a.y };
  const t = (q.x * s.y - q.y * s.x) / denominator;
  const u = (q.x * r.y - q.y * r.x) / denominator;
  return { point: add(a, scale(r, t)), t, u };
}

function evalBezier(wall: Wall, t: number): Pt {
  const inverse = 1 - t;
  const p1 = wallControlPoint(wall);
  return {
    x: inverse * inverse * wall.a.x + 2 * inverse * t * p1.x + t * t * wall.b.x,
    y: inverse * inverse * wall.a.y + 2 * inverse * t * p1.y + t * t * wall.b.y,
  };
}

function derivativeBezier(wall: Wall, t: number): Pt {
  const inverse = 1 - t;
  const p1 = wallControlPoint(wall);
  return add(scale({ x: p1.x - wall.a.x, y: p1.y - wall.a.y }, 2 * inverse), scale({ x: wall.b.x - p1.x, y: wall.b.y - p1.y }, 2 * t));
}

function chords(other: Wall): Array<[Pt, Pt]> {
  if (other.a.x === other.b.x && other.a.y === other.b.y) return [];
  const result: Array<[Pt, Pt]> = [];
  const slices = 32;
  let previous = pointOnWall(other, 0);
  const length = wallLength(other);
  for (let index = 1; index <= slices; index += 1) {
    const current = pointOnWall(other, (length * index) / slices);
    result.push([previous, current]);
    previous = current;
  }
  return result;
}

function otherChords(floor: Floor, wall: Wall): Array<[Pt, Pt]> {
  return floor.walls.filter((other) => other.id !== wall.id).flatMap((other) => chords(other));
}

function uniqueSorted(values: number[], epsilon = 1): number[] {
  return [...values].sort((a, b) => a - b).filter((value, index, all) => index === 0 || value - all[index - 1] > epsilon);
}

function curvedTrim(floor: Floor, wall: Wall, end: End): Result {
  const length = wallLength(wall);
  const hits: number[] = [];
  const slices = 32;
  const other = otherChords(floor, wall);
  for (let index = 0; index < slices; index += 1) {
    const from = (length * index) / slices;
    const to = (length * (index + 1)) / slices;
    const a = pointOnWall(wall, from);
    const b = pointOnWall(wall, to);
    for (const [c, d] of other) {
      const hit = intersect(a, b, c, d);
      if (!hit || hit.u < -0.001 || hit.u > 1.001) continue;
      if (hit.t < -0.001 || hit.t > 1.001) continue;
      hits.push(from + (to - from) * Math.max(0, Math.min(1, hit.t)));
    }
  }
  const sorted = uniqueSorted(hits);
  let cut: number | null = null;
  if (end === 'a') {
    cut = sorted.find((value) => value > length * 0.02 && value < length * 0.98) ?? null;
  } else {
    for (let index = sorted.length - 1; index >= 0; index -= 1) {
      const value = sorted[index];
      if (value > length * 0.02 && value < length * 0.98) {
        cut = value;
        break;
      }
    }
  }
  if (cut === null) return null;

  const slice = curvedSlice(wall, end === 'a' ? cut : 0, end === 'a' ? length : cut);
  const next = { ...wall, ...slice };
  const nextLength = wallLength(next);
  const trimStart = end === 'a' ? cut : 0;
  const trimEnd = end === 'b' ? length - cut : 0;
  const openings: Opening[] = [];
  for (const opening of floor.openings) {
    if (opening.wallId !== wall.id) {
      openings.push(opening);
      continue;
    }
    const start = opening.offset - opening.width / 2;
    const endOffset = opening.offset + opening.width / 2;
    if (start < trimStart || endOffset > length - trimEnd) continue;
    openings.push({ ...opening, offset: opening.offset - trimStart });
  }

  return {
    floor: { ...floor, walls: floor.walls.map((entry) => (entry.id === wall.id ? next : entry)), openings },
    length: nextLength,
  };
}

function reparam(wall: Wall, lowerK: number, upperK: number): { a: Pt; b: Pt; curve: Pt } {
  const k = upperK - lowerK;
  const start = evalBezier(wall, lowerK);
  const end = evalBezier(wall, upperK);
  const curve = add(start, scale(derivativeBezier(wall, lowerK), k / 2));
  return { a: start, b: end, curve };
}

function curvedExtend(floor: Floor, wall: Wall, end: End): Result {
  const originalLength = wallLength(wall);
  const other = otherChords(floor, wall);
  const hits: number[] = [];
  const slices = 48;
  const scanStart = end === 'a' ? -4 : 1.02;
  const scanEnd = end === 'a' ? -0.02 : 4;
  for (let index = 0; index < slices; index += 1) {
    const from = scanStart + ((scanEnd - scanStart) * index) / slices;
    const to = scanStart + ((scanEnd - scanStart) * (index + 1)) / slices;
    const a = evalBezier(wall, from);
    const b = evalBezier(wall, to);
    for (const [c, d] of other) {
      const hit = intersect(a, b, c, d);
      if (!hit || hit.u < -0.001 || hit.u > 1.001) continue;
      if (hit.t < -0.001 || hit.t > 1.001) continue;
      hits.push(from + (to - from) * Math.max(0, Math.min(1, hit.t)));
    }
  }
  const sorted = uniqueSorted(hits, 0.001);
  const k = end === 'a' ? [...sorted].reverse().find((value) => value < -0.02) : sorted.find((value) => value > 1.02);
  if (k === undefined) return null;

  const shape = reparam(wall, end === 'a' ? k : 0, end === 'a' ? 1 : k);
  const next = { ...wall, ...shape };
  const nextLength = wallLength(next);
  const shiftStart = end === 'a' ? Math.max(0, nextLength - originalLength) : 0;
  const openings: Opening[] = [];
  for (const opening of floor.openings) {
    if (opening.wallId !== wall.id) {
      openings.push(opening);
      continue;
    }
    const offset = opening.offset + shiftStart;
    if (offset - opening.width / 2 < 0 || offset + opening.width / 2 > nextLength) continue;
    openings.push({ ...opening, offset });
  }

  return {
    floor: { ...floor, walls: floor.walls.map((entry) => (entry.id === wall.id ? next : entry)), openings },
    length: nextLength,
  };
}

export function curvedTrimOrExtendWall(floor: Floor, wall: Wall, end: End, mode: Mode): Result {
  return mode === 'trim' ? curvedTrim(floor, wall, end) : curvedExtend(floor, wall, end);
}
