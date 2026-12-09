import type { Floor, Pt, Roof } from './types';

/**
 * Footprint samples used to bound the roof. Balcony rooms are ordinary
 * outdoors rooms unless the roof explicitly says `includeBalcony`; setting
 * `includeBalcony: false` leaves them out of the roof footprint.
 */
export function roofFootprintPoints(floor: Floor, roof: Roof): Pt[] {
  const includeBalcony = roof.includeBalcony ?? true;
  const points: Pt[] = [];
  floor.walls.forEach((wall) => {
    points.push(wall.a, wall.b);
    if (wall.curve) points.push(wall.curve);
  });
  floor.rooms.forEach((room) => {
    if (!includeBalcony && room.kind === 'balcony') return;
    points.push(...room.points);
  });
  return points;
}
