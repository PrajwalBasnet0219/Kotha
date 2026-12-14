import type { Floor, Pt, Roof } from './types';

/**
 * Balconies stay out of the roof by default: it covers the house, not the open
 * balcony. Balcony-only walls go too; walls shared with indoor rooms stay.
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
