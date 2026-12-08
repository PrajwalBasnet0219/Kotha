import { describe, expect, it } from 'vitest';
import { pointOnWall, wallLength } from './geometry';
import { trimOrExtendWall } from './operations';
import type { Floor, Wall } from './types';

const curved: Wall = { id: 'wall_curved', a: { x: 0, y: 0 }, b: { x: 3000, y: 0 }, thickness: 120, curve: { x: 1500, y: 900 } };
const crossing = (id: string, a: { x: number; y: number }, b: { x: number; y: number }): Wall => ({ id, a, b, thickness: 120 });
const plan = (walls: Wall[]): Floor => ({ id: 'floor', name: 'Curve', walls, openings: [], rooms: [], furniture: [] });

describe('curved trim / extend', () => {
  it('trims either curved end to an actual crossing', () => {
    const curveMidpoint = pointOnWall(curved, wallLength(curved) / 2);
    const other = crossing('wall_cross', { x: curveMidpoint.x, y: -1000 }, { x: curveMidpoint.x, y: 1000 });
    const result = trimOrExtendWall(plan([curved, other]), curved.id, 'b', 'trim');
    expect(result).not.toBeNull();
    const next = result!.floor.walls.find((wall) => wall.id === curved.id)!;
    expect(next.b.x).toBeCloseTo(curveMidpoint.x, 1);
    expect(next.b.y).toBeCloseTo(curveMidpoint.y, 1);
    expect(wallLength(next)).toBeCloseTo(wallLength(curved) / 2, -1);
  });

  it('extends a curved end to an actual crossing without resetting to a straight wall', () => {
    const extensionPoint = (() => {
      // Q(1.5) on the original quadratic Bézier.
      return { x: 4500, y: -1350 };
    })();
    const other = crossing('wall_cross', { x: extensionPoint.x, y: -2000 }, { x: extensionPoint.x, y: -1000 });
    const result = trimOrExtendWall(plan([curved, other]), curved.id, 'b', 'extend');
    expect(result).not.toBeNull();
    const next = result!.floor.walls.find((wall) => wall.id === curved.id)!;
    expect(next.b.x).toBeCloseTo(extensionPoint.x, 1);
    expect(next.b.y).toBeCloseTo(extensionPoint.y, 1);
    expect(next.curve).toBeDefined();
    expect(wallLength(next)).toBeGreaterThan(wallLength(curved));
  });
});
