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
  it('counts balcony areas by default and when enabled', () => {
    const floor = makeFloor();
    expect(roofFootprintPoints(floor, roof()).some((point) => point.x === 4500)).toBe(true);
    expect(roofFootprintPoints(floor, roof(true)).some((point) => point.x === 4500)).toBe(true);
  });

  it('leaves balcony areas out when disabled', () => {
    const points = roofFootprintPoints(makeFloor(), roof(false));
    expect(points.some((point) => point.x === 4500)).toBe(false);
    expect(points.some((point) => point.x === 4000)).toBe(true);
  });
});
