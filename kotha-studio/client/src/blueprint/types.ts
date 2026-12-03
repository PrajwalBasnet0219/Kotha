export type Pt = { x: number; y: number };

export type Wall = {
  id: string;
  a: Pt;
  b: Pt;
  thickness: number;
};

export type OpeningKind = 'door' | 'window';

export type Opening = {
  id: string;
  wallId: string;
  kind: OpeningKind;
  /** Centre distance from the wall start, in millimetres. */
  offset: number;
  /** Clear width, in millimetres. */
  width: number;
  height: number;
  /** Window sill height; doors use 0. */
  sill: number;
  /** Door leaf opens to +1 or -1 of the wall normal. */
  swing: 1 | -1;
};

export type Room = {
  id: string;
  name: string;
  kind: 'room' | 'stair';
  points: Pt[];
  /** Optional per-room finishes; fall back to the floor's colours when absent. */
  wallColor?: string;
  floorColor?: string;
  /** Diagonal drafting hatch drawn over the room fill. */
  hatch?: boolean;
};

/** Free annotation pinned to a point on the sheet. */
export type Note = {
  id: string;
  x: number;
  y: number;
  text: string;
};

/** A client's freehand sketch. It is a visual note, never a structural wall. */
export type Sketch = {
  id: string;
  points: Pt[];
};

export type FurnitureItem = {
  id: string;
  productId: string;
  name: string;
  category: string;
  /** Centre of the footprint. */
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  /** Degrees, clockwise in plan. */
  rotation: number;
};

export type Floor = {
  id: string;
  name: string;
  /** Finish colours are chosen per floor and shared by its walls and rooms. */
  wallColor?: string;
  floorColor?: string;
  walls: Wall[];
  openings: Opening[];
  rooms: Room[];
  furniture: FurnitureItem[];
  notes?: Note[];
  /** Client sketches are visual only and are ignored by the plan exports. */
  sketches?: Sketch[];
};

export type BlueprintDoc = {
  version: 1;
  projectId: string;
  name: string;
  wallHeight: number;
  updatedAt: string;
  floors: Floor[];
};

export type Tool =
  | 'select'
  | 'wall'
  | 'room'
  | 'stair'
  | 'door'
  | 'window'
  | 'furniture'
  | 'dimension'
  | 'note'
  | 'sketch'
  | 'block'
  | 'measure';

export type Validation = { ok: true } | { ok: false; reason: string };
