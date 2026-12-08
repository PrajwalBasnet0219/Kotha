import { describe, expect, it } from 'vitest';
import {
  isCurvedWall,
  openingsForWall,
  pointOnWall,
  projectOnWall,
  wallLength,
  wallSegmentsFor,
} from './geometry';
import { planSvg } from './exporters';
import { moveSelection, splitWall, type SelectionIds } from './operations';
import type { Floor, Opening, Pt, Room, Wall } from './types';

const wall = (id: string, a: Pt, b: Pt, curve?: Pt): Wall => ({ id, a, b, thickness: 120, ...(curve ? { curve } : {}) });

const opening = (id: string, wallId: string, offset: number, width = 600): Opening => ({
  id,
  wallId,
  kind: 'door',
  offset,
  width,
  height: 2100,
  sill: 0,
  swing: 1,
});

const floor = (walls: Wall[], openings: Opening[] = [], rooms: Room[] = []): Floor => ({
  id: 'floor_test',
  name: 'Test',
  walls,
  openings,
  rooms,
  furniture: [],
  notes: [],
});

const ids = (walls: string[] = [], rooms: string[] = []): SelectionIds => ({
  walls: new Set(walls),
  rooms: new Set(rooms),
  openings: new Set(),
  furniture: new Set(),
  notes: new Set(),
});

const room = (id: string, name: string, points: Pt[]): Room => ({ id, name, kind: 'room', points });

describe('curved walls', () => {
  it('keeps straight walls straight and measures / samples quadratic Bézier bends', () => {
    const straight = wall('wall_straight', { x: 0, y: 0 }, { x: 2000, y: 0 });
    expect(isCurvedWall(straight)).toBe(false);
    expect(wallLength(straight)).toBe(2000);

    const curved = wall('wall_curved', { x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 1000, y: 800 });
    expect(isCurvedWall(curved)).toBe(true);
    expect(wallLength(curved)).toBeGreaterThan(2000);
    expect(pointOnWall(curved, 0)).toEqual(curved.a);
    expect(pointOnWall(curved, wallLength(curved))).toEqual(curved.b);
    const curveMidpoint = pointOnWall(curved, wallLength(curved) / 2);
    expect(curveMidpoint.x).toBeCloseTo(1000, 8);
    expect(curveMidpoint.y).toBeCloseTo(400, 8);

    const midpoint = pointOnWall(curved, wallLength(curved) / 2);
    const projected = projectOnWall(curved, midpoint);
    expect(projected.distance).toBeLessThan(1);
    expect(projected.offset).toBeCloseTo(wallLength(curved) / 2, -1);
  });

  it('renders curved walls as smooth facets and places + cuts openings along arc length', () => {
    const curved = wall('wall_curved', { x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 1000, y: 800 });
    const door = opening('opening_door', curved.id, wallLength(curved) / 2, 600);
    const plan = floor([curved], [door]);
    const segments = wallSegmentsFor(plan, curved);

    expect(segments.length).toBeGreaterThan(4);
    expect(openingsForWall(plan, curved)[0]).toMatchObject({ start: door.offset - 300, end: door.offset + 300 });
    expect(openingsForWall(plan, curved)[0].start).toBeCloseTo(door.offset - 300, 5);
    expect(openingsForWall(plan, curved)[0].end).toBeCloseTo(door.offset + 300, 5);

    const svg = planSvg({ version: 1, projectId: 'p', name: 'Curve', wallHeight: 2800, updatedAt: '', floors: [plan] }, plan);
    expect(svg).toContain('Curve');
    expect(svg).toContain('<line');
    expect(svg.match(/stroke-linecap="butt"/g)?.length).toBeGreaterThan(4);
  });

  it('splits curved walls on the Bézier curve and reassigns openings without changing straight splitting', () => {
    const curved = wall('wall_curved', { x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 1200, y: 900 });
    const originalLength = wallLength(curved);
    const doorOffset = originalLength * 0.75;
    const result = splitWall(floor([curved], [opening('opening_door', curved.id, doorOffset, 300)]), curved.id, 0.5);
    expect(result).not.toBeNull();
    const pieces = result!.floor.walls;
    expect(pieces).toHaveLength(2);
    const [first, second] = pieces;
    expect(first.a).toEqual(curved.a);
    expect(second.b).toEqual(curved.b);
    expect(first.b).toEqual(second.a);
    expect(first.curve).toBeDefined();
    expect(second.curve).toBeDefined();
    expect(first.b).not.toEqual({ x: curved.a.x + (curved.b.x - curved.a.x) / 2, y: 0 });
    expect(wallLength(first) + wallLength(second)).toBeCloseTo(originalLength, -1);
    expect(result!.floor.openings).toHaveLength(1);
    expect(result!.floor.openings[0].wallId).toBe(second.id);
    expect(result!.floor.openings[0].offset).toBeCloseTo(doorOffset - wallLength(first), -1);
  });

  it('translates only selected curved walls, including their Bend point', () => {
    const curved = wall('wall_curved', { x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 1000, y: 500 });
    const shared = wall('wall_shared', { x: 2000, y: 0 }, { x: 2000, y: 2000 });
    const originalShared = structuredClone(shared);
    const result = moveSelection(floor([curved, shared]), ids([curved.id]), 300, 400);
    const moved = result.walls.find((entry) => entry.id === curved.id)!;
    expect(moved.a).toEqual({ x: 300, y: 400 });
    expect(moved.b).toEqual({ x: 2300, y: 400 });
    expect(moved.curve).toEqual({ x: 1300, y: 900 });
    expect(result.walls.find((entry) => entry.id === shared.id)).toEqual(originalShared);
  });

  it('persists curve data losslessly', () => {
    const curved = wall('wall_curved', { x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 900, y: 600 });
    expect(JSON.parse(JSON.stringify(curved))).toEqual(curved);
  });
});

describe('shared walls and room isolation', () => {
  const sharedWalls = () => [
    wall('wall_room1_shared', { x: 2000, y: 0 }, { x: 2000, y: 2000 }),
    wall('wall_room2_shared', { x: 2000, y: 2000 }, { x: 2000, y: 0 }),
    wall('wall_room3_other', { x: 4000, y: 0 }, { x: 4000, y: 2000 }),
  ];

  it('cuts shared-wall doors on both sides in two + three-room plans', () => {
    const walls = sharedWalls();
    const sharedLength = wallLength(walls[0]);
    const door = opening('opening_shared', walls[0].id, sharedLength / 2, 800);
    for (const roomCount of [2, 3]) {
      const rooms = [
        room('room_1', 'Room 1', [{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: 2000 }, { x: 0, y: 2000 }]),
        room('room_2', 'Room 2', [{ x: 2000, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 2000 }, { x: 2000, y: 2000 }]),
        room('room_3', 'Room 3', [{ x: 4000, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 2000 }, { x: 4000, y: 2000 }]),
      ].slice(0, roomCount);
      const plan = floor(walls.slice(0, roomCount === 2 ? 2 : 3), [door], rooms);
      expect(openingsForWall(plan, walls[0]).some((cut) => cut.opening.id === door.id)).toBe(true);
      expect(openingsForWall(plan, walls[1]).some((cut) => cut.opening.id === door.id)).toBe(true);
      expect(wallSegmentsFor(plan, walls[0]).length).toBeGreaterThan(1);
      expect(wallSegmentsFor(plan, walls[1]).length).toBeGreaterThan(1);
    }
  });

  it('moving room1 never moves room2, room3, shared walls, or neighbouring walls', () => {
    const walls = sharedWalls();
    const rooms = [
      room('room_1', 'Room 1', [{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: 2000 }, { x: 0, y: 2000 }]),
      room('room_2', 'Room 2', [{ x: 2000, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 2000 }, { x: 2000, y: 2000 }]),
      room('room_3', 'Room 3', [{ x: 4000, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 2000 }, { x: 4000, y: 2000 }]),
    ];
    const original = structuredClone({ walls, rooms });
    const result = moveSelection(floor(walls, [], rooms), ids([], ['room_1']), 500, 700);
    const room1 = result.rooms.find((entry) => entry.id === 'room_1')!;
    expect(room1.points[0]).toEqual({ x: 500, y: 700 });
    expect(result.rooms.filter((entry) => entry.id !== 'room_1')).toEqual(original.rooms.filter((entry) => entry.id !== 'room_1'));
    expect(result.walls).toEqual(original.walls);
  });
});
