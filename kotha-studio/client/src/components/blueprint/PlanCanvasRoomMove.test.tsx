// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Floor, Pt, Room, Wall } from '../../blueprint/types';

vi.mock('../../lib/motion', () => ({ gsap: {}, reducedMotion: () => true }));

import { PlanCanvas } from './PlanCanvas';

beforeAll(() => {
  class ResizeObserverMock { observe() {} unobserve() {} disconnect() {} }
  globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
  Object.defineProperty(HTMLDivElement.prototype, 'clientWidth', { configurable: true, value: 1000 });
  Object.defineProperty(HTMLDivElement.prototype, 'clientHeight', { configurable: true, value: 800 });
  Object.defineProperty(SVGElement.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
  Object.defineProperty(SVGElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ left: 0, top: 0, width: 1000, height: 800, right: 1000, bottom: 800, x: 0, y: 0, toJSON: () => undefined }),
  });
});

const wall = (id: string, a: Pt, b: Pt, curve?: Pt): Wall => ({ id, a, b, thickness: 120, ...(curve ? { curve } : {}) });
const room = (id: string, points: Pt[]): Room => ({ id, name: id, kind: 'room', points });

const room1Points = [{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: 2000 }, { x: 0, y: 2000 }];
const shared = wall('wall_shared', { x: 2000, y: 0 }, { x: 2000, y: 2000 });
const sharedReverse = wall('wall_shared_reverse', { x: 2000, y: 2000 }, { x: 2000, y: 0 });
const original = {
  shared: structuredClone(shared),
  sharedReverse: structuredClone(sharedReverse),
};

const initialFloor = (): Floor => ({
  id: 'floor', name: 'Floor',
  walls: [
    wall('wall_room1_curved', { x: 0, y: 0 }, { x: 0, y: 2000 }, { x: -300, y: 1000 }),
    shared,
    sharedReverse,
    wall('wall_room2_owned', { x: 4000, y: 0 }, { x: 4000, y: 2000 }),
    wall('wall_neighbour_inside_room1', { x: 500, y: 500 }, { x: 1000, y: 500 }, { x: 750, y: 700 }),
  ],
  rooms: [
    room('room_1', room1Points),
    room('room_2', [{ x: 2000, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 2000 }, { x: 2000, y: 2000 }]),
    room('room_3', [{ x: 4000, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 2000 }, { x: 4000, y: 2000 }]),
  ],
  furniture: [], openings: [], notes: [], sketches: [], humans: [],
});

describe('room movement ownership', () => {
  it('moves room1 + exclusive curved walls + floor boundary, never shared + neighbouring + room2/room3', () => {
    const floor = initialFloor();
    const frozen = structuredClone(floor);
    let result: Floor | null = null;
    const { container } = render(
      <PlanCanvas
        floor={floor}
        tool="select"
        selected={{ kind: 'room', id: 'room_1' }}
        layers={{ grid: false, walls: true, openings: true, furniture: false, rooms: true, dimensions: false, clearances: false }}
        activeProduct={null}
        onSelect={() => undefined}
        onHighlight={() => undefined}
        onChange={(updater) => { result = updater(floor); }}
        onStatus={() => undefined}
      />,
    );
    const svg = container.querySelector('svg')!;
    Object.defineProperty(svg, 'clientWidth', { configurable: true, value: 1000 });
    const roomPolygon = [...svg.querySelectorAll('polygon')][0];
    fireEvent(roomPolygon, new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100 }));
    fireEvent(svg, new MouseEvent('pointermove', { bubbles: true, clientX: 300, clientY: 260 }));
    fireEvent(svg, new MouseEvent('pointerup', { bubbles: true, clientX: 300, clientY: 260 }));

    expect(result).not.toBeNull();
    const moved = result!;
    const room1 = moved.rooms.find((entry) => entry.id === 'room_1')!;
    const dx = room1.points[0].x - room1Points[0].x;
    const dy = room1.points[0].y - room1Points[0].y;
    expect(Math.abs(dx) + Math.abs(dy)).toBeGreaterThan(1);

    const owned = moved.walls.find((entry) => entry.id === 'wall_room1_curved')!;
    const originalOwned = frozen.walls.find((entry) => entry.id === 'wall_room1_curved')!;
    expect(owned.a).toEqual({ x: originalOwned.a.x + dx, y: originalOwned.a.y + dy });
    expect(owned.b).toEqual({ x: originalOwned.b.x + dx, y: originalOwned.b.y + dy });
    expect(owned.curve).toEqual({ x: originalOwned.curve!.x + dx, y: originalOwned.curve!.y + dy });

    expect(moved.walls.find((entry) => entry.id === shared.id)).toEqual(original.shared);
    expect(moved.walls.find((entry) => entry.id === sharedReverse.id)).toEqual(original.sharedReverse);
    expect(moved.walls.find((entry) => entry.id === 'wall_room2_owned')).toEqual(frozen.walls.find((entry) => entry.id === 'wall_room2_owned'));
    expect(moved.walls.find((entry) => entry.id === 'wall_neighbour_inside_room1')).toEqual(frozen.walls.find((entry) => entry.id === 'wall_neighbour_inside_room1'));
    expect(moved.rooms.filter((entry) => entry.id !== 'room_1')).toEqual(frozen.rooms.filter((entry) => entry.id !== 'room_1'));
  });
});
