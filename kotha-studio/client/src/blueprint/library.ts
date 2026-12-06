import type { BlueprintDoc } from './types';

export type SheetSummary = {
  floors: number;
  rooms: number;
  walls: number;
  openings: number;
  furniture: number;
  humans: number;
  savedAt: string;
};

export function sheetKey(projectId: string): string {
  return `kotha:blueprint:${projectId}`;
}

/** Reads a saved sheet from this browser, if the editor has written one. */
export function sheetSummary(projectId: string): SheetSummary | null {
  try {
    const raw = window.localStorage.getItem(sheetKey(projectId));
    if (!raw) return null;
    const doc = JSON.parse(raw) as BlueprintDoc;
    if (!Array.isArray(doc.floors)) return null;
    const totals = doc.floors.reduce(
      (sum, floor) => ({
        rooms: sum.rooms + (floor.rooms?.length ?? 0),
        walls: sum.walls + (floor.walls?.length ?? 0),
        openings: sum.openings + (floor.openings?.length ?? 0),
        furniture: sum.furniture + (floor.furniture?.length ?? 0),
        humans: sum.humans + (floor.humans?.length ?? 0),
      }),
      { rooms: 0, walls: 0, openings: 0, furniture: 0, humans: 0 },
    );
    return { floors: doc.floors.length, savedAt: doc.updatedAt, ...totals };
  } catch {
    return null;
  }
}
