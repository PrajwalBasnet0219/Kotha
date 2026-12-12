import { describe, expect, it } from 'vitest';
import type { Floor, Pt, Roof } from './types';
import { roofFootprintPoints } from './roof';

const inside: Pt[] = [
  { x: 0, y: 0 },
  { x: 4000, y: 0 },
  { x: 4000, y: 3000 },
  { x: 0, y: 3000 },
];
const balcony: Pt[] = [
  { x: 4000, y: 1000 },
  { x: 4500, y: 1000 },
  { x: 4500, y: 2000 },
  { x: 4000, y: 2000 },
];

function makeFloor(): Floor {
  return {
    id: 'floor-1',
    name: 'Ground floor',
    walls: inside.map((point, index) => ({
      id: `wall-${index}`,
      a: point,
      b: inside[(index + 1) % inside.length],
      thickness: 120,
    })),
    openings: [],
    rooms: [
      { id: 'room-1', name: 'Living room', kind: 'room', points: inside },
      { id: 'balcony-1', name: 'Balcony', kind: 'balcony', points: balcony },
    ],
    furniture: [],
  };
}

function roof(includeBalcony?: boolean): Roof {
  return { type: 'gable', pitch: 28, overhang: 450, ...(includeBalcony === undefined ? {} : { includeBalcony }) };
}

describe('roof balcony inclusion', () => {
  it('leaves balconies out by default and when disabled', () => {
    const floor = makeFloor();
    expect(roofFootprintPoints(floor, roof()).some((point) => point.x === 4500)).toBe(false);
    expect(roofFootprintPoints(floor, roof(false)).some((point) => point.x === 4500)).toBe(false);
    expect(roofFootprintPoints(floor, roof(false)).some((point) => point.x === 4000)).toBe(true);
  });

  it('counts balcony areas only when explicitly enabled', () => {
    const floor = makeFloor();
    expect(roofFootprintPoints(floor, roof(true)).some((point) => point.x === 4500)).toBe(true);
  });

  it('leaves balcony-only walls out of the footprint when disabled', () => {
    const floor = makeFloor();
    // Outer balcony walls: every point sits on the balcony edge only.
    floor.walls = [
      ...floor.walls,
      { id: 'balcony-east', a: { x: 4500, y: 1000 }, b: { x: 4500, y: 2000 }, thickness: 120 },
      { id: 'balcony-north', a: { x: 4000, y: 1000 }, b: { x: 4500, y: 1000 }, thickness: 120 },
    ];
    const excluded = roofFootprintPoints(floor, roof(false));
    expect(excluded.some((point) => point.x === 4500)).toBe(false);
    const included = roofFootprintPoints(floor, roof(true));
    expect(included.some((point) => point.x === 4500)).toBe(true);
  });

  it('keeps walls shared with an indoor room when balconies are excluded', () => {
    const floor = makeFloor();
    // The house edge at x=4000 is also the balcony's inner edge: it must stay.
    const points = roofFootprintPoints(floor, roof(false));
    expect(points.some((point) => point.x === 4000 && point.y === 0)).toBe(true);
    expect(points.some((point) => point.x === 4000 && point.y === 3000)).toBe(true);
  });
});
