import type { Floor, Pt, Roof } from './types';

/**
 * Footprint samples used to bound the roof.
 *
 * Balconies are excluded by default (`includeBalcony` defaults to false):
 * a roof should cover the house, not the open balcony. Excluding only the
 * balcony *room* points is not enough — the walls drawn around a balcony
 * also bound the roof, so walls that belong solely to a balcony (every
 * sampled point on a balcony edge, and not on any indoor room edge) are
 * left out too. Walls shared with an indoor room stay, because they are
 * the house edge the roof must still cover.
 */
export function roofFootprintPoints(floor: Floor, roof: Roof): Pt[] {
  const includeBalcony = roof.includeBalcony ?? false;
  const balconies = floor.rooms.filter((room) => room.kind === 'balcony');
  const indoorRooms = floor.rooms.filter((room) => room.kind !== 'balcony');

  const onBoundary = (point: Pt, rooms: Floor['rooms']): boolean =>
    rooms.some((room) => {
      const pts = room.points;
      for (let i = 0; i < pts.length; i++) {
        if (distanceToSegment(point, pts[i], pts[(i + 1) % pts.length]) <= 1.5) return true;
      }
      return false;
    });

  const points: Pt[] = [];
  floor.walls.forEach((wall) => {
    const samples = wall.curve ? [wall.a, wall.curve, wall.b] : [wall.a, wall.b];
    if (
      !includeBalcony &&
      balconies.length > 0 &&
      samples.every((point) => onBoundary(point, balconies)) &&
      !samples.every((point) => onBoundary(point, indoorRooms))
    ) {
      return;
    }
    points.push(...samples);
  });
  floor.rooms.forEach((room) => {
    if (!includeBalcony && room.kind === 'balcony') return;
    points.push(...room.points);
  });
  return points;
}

function distanceToSegment(point: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (!lengthSq) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}
