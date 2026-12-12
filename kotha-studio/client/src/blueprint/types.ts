export type Pt = { x: number; y: number };

export type Wall = {
  id: string;
  a: Pt;
  b: Pt;
  thickness: number;
  /** Optional quadratic Bézier control point for a curved wall. */
  curve?: Pt;
};

export type OpeningKind = 'door' | 'window';

/** Leaf / frame pattern for a custom opening. */
export type OpeningStyle =
  | 'single'
  | 'double'
  | 'sliding'
  | 'folding'
  | 'pocket'
  | 'opening'
  | 'fixed'
  | 'casement'
  | 'bay'
  | 'arched';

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
  /** Custom leaf / frame pattern; older saves fall back to a single leaf. */
  style?: OpeningStyle;
  /** Window panels or door leaves. */
  panels?: number;
};

export type RoofType = 'flat' | 'shed' | 'gable' | 'hip' | 'custom';

/** Optional roof. A plan is valid without one. */
export type Roof = {
  type: RoofType;
  /** Degrees from horizontal; flat roofs ignore this. */
  pitch: number;
  /** Eaves overhang past the outer wall, in millimetres. */
  overhang: number;
  /**
   * Custom roofs: ridge position across the depth, 0-1.
   * 0.5 is centred; lower or higher makes an asymmetric gable.
   */
  ridge?: number;
  /** Custom roofs: extra eave lift in millimetres (raised kerb). */
  lift?: number;
  /**
   * Whether balcony areas are included in the roof footprint.
   * Defaults to false — the roof covers the house, not the open balcony —
   * unless a plan explicitly opts in with `includeBalcony: true`.
   */
  includeBalcony?: boolean;
};

export type RoomKind = 'room' | 'stair' | 'balcony';

export type Room = {
  id: string;
  name: string;
  kind: RoomKind;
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

/** A scale figure placed in the room. Visual reference only; not structural. */
export type Human = {
  id: string;
  /** Centre of the figure in plan millimetres. */
  x: number;
  y: number;
  /** Head-to-floor height in millimetres. */
  height: number;
  /** Degrees, clockwise in plan. */
  rotation: number;
};

export type FurnitureItem = {
  id: string;
  productId: string;
  name: string;
  category: string;
  /** Centre of the footprint. */
  x: number;
  y: number;
  /** Optional elevation above the floor, in millimetres. */
  z?: number;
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
  /** Optional roof over this floor; never required for a valid plan. */
  roof?: Roof;
  walls: Wall[];
  openings: Opening[];
  rooms: Room[];
  furniture: FurnitureItem[];
  notes?: Note[];
  /** Client sketches are visual only and are ignored by the plan exports. */
  sketches?: Sketch[];
  /** Scale figures placed for a sense of size; never structural. */
  humans?: Human[];
};

export type BlueprintDoc = {
  version: 1;
  projectId: string;
  name: string;
  wallHeight: number;
  /** Opacity for floors other than the one being viewed in 3D. */
  ghostOpacity?: number;
  updatedAt: string;
  floors: Floor[];
};

export type Tool =
  | 'select'
  | 'pan'
  | 'wall'
  | 'room'
  | 'stair'
  | 'balcony'
  | 'door'
  | 'window'
  | 'furniture'
  | 'dimension'
  | 'note'
  | 'sketch'
  | 'eraser'
  | 'human'
  | 'block'
  | 'measure';

export type Validation = { ok: true } | { ok: false; reason: string };
