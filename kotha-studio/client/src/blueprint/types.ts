export type Pt = { x: number; y: number };

export type Wall = {
  id: string;
  a: Pt;
  b: Pt;
  thickness: number;
  /** curve stuff */
  curve?: Pt;
};

export type OpeningKind = 'door' | 'window';

/** opening style stuff */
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
  /** offset stuff */
  offset: number;
  /** Clear width, in millimetres. */
  width: number;
  height: number;
  /** sill stuff */
  sill: number;
  /** swing stuff */
  swing: 1 | -1;
  /** style stuff */
  style?: OpeningStyle;
  /** panels stuff */
  panels?: number;
};

export type RoofType = 'flat' | 'shed' | 'gable' | 'hip' | 'custom';

/** roof stuff */
export type Roof = {
  type: RoofType;
  /** pitch stuff */
  pitch: number;
  /** overhang stuff */
  overhang: number;
  /** ridge stuff */
  ridge?: number;
  /** lift stuff */
  lift?: number;
  /** include balcony stuff */
  includeBalcony?: boolean;
};

export type RoomKind = 'room' | 'stair' | 'balcony';

export type Room = {
  id: string;
  name: string;
  kind: RoomKind;
  points: Pt[];
  /** wall color stuff */
  wallColor?: string;
  floorColor?: string;
  /** hatch stuff */
  hatch?: boolean;
};

/** note stuff */
export type Note = {
  id: string;
  x: number;
  y: number;
  text: string;
};

/** sketch stuff */
export type Sketch = {
  id: string;
  points: Pt[];
};

/** human stuff */
export type Human = {
  id: string;
  /** centre figure plan stuff */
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
  /** optional elevation above stuff */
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
  /** wall color stuff */
  wallColor?: string;
  floorColor?: string;
  /** roof stuff */
  roof?: Roof;
  walls: Wall[];
  openings: Opening[];
  rooms: Room[];
  furniture: FurnitureItem[];
  notes?: Note[];
  /** sketches stuff */
  sketches?: Sketch[];
  /** humans stuff */
  humans?: Human[];
};

export type BlueprintDoc = {
  version: 1;
  projectId: string;
  name: string;
  wallHeight: number;
  /** ghost opacity stuff */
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
