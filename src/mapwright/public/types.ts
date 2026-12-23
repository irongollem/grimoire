/*
 * The stored and shared shapes of Mapwright (#1456). Coordinates are metres from the recipe's own origin
 * (the centre of the sheet), x east, y south, for a town and a land alike; only the magnitude differs.
 */

/** A uint32. */
export type Seed = number;

/**
 * Everything generated carries the time it came to be, so a slider only chooses how much of the history is
 * drawn. `born` is on the sheet's own growth axis, 0 at the founding and 1 fully grown: each generator says
 * what population or in-world year a moment of it is. Terrain is not dated: coast, rivers and mountains never
 * move.
 */
export interface Dated {
  born: number;
}

/** A tuple, structurally the GridPoint of src/lib/map, so its ring and vertex maths works on a stroke. */
export type Point = [x: number, y: number];

/** Metres; x0 < x1 and y0 < y1. */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A sheet, or a child place's window on it: a centre and a width in the root recipe's coordinates. */
export interface View {
  cx: number;
  cy: number;
  width: number;
}

export const TOWN_STROKES = ["water", "river", "high", "forest", "clear", "cliff"] as const;
export const LAND_STROKES = ["sea", "land", "range", "forest", "desert", "ice"] as const;
export type TownStrokeKind = (typeof TOWN_STROKES)[number];
export type LandStrokeKind = (typeof LAND_STROKES)[number];
export type StrokeKind = TownStrokeKind | LandStrokeKind;
/**
 * What the DM paints on a town that is ink only (#1456 M3b): a quarter burned or flooded. Never terrain: a scar is
 * not in the recipe's strokes, so the generator, the grown town's key and every job's recipe cannot see one.
 */
export const TOWN_SCARS = ["burned", "flooded"] as const;
export type ScarKind = (typeof TOWN_SCARS)[number];
/** Anything the brush can paint. */
export type PaintKind = StrokeKind | ScarKind;

/** One shape painted with the brush. A later stroke outranks an earlier one. */
export interface Stroke<K extends PaintKind = StrokeKind> {
  id: string;
  kind: K;
  /**
   * The pen-down paths: one, plus one for each time the shape was extended. An area kind covers their union
   * (they are not joined up; a path of one point is a dab). For "river" paths whose ends meet
   * (within the radius) run on as one channel, one ending on another's side flows into it, and paths that do not
   * touch are channels of their own. For "cliff" each is a cliff of its own (not joined), and the high ground lies to the left of
   * the direction drawn, y pointing south.
   */
  paths: Point[][];
  /** Brush radius in metres. For "river": the half-width at the mouth. For "cliff": how far the high ground runs back. */
  radius: number;
}

/** A painted harm, a shape like any stroke, kept beside the town and never in it. */
export type Scar = Stroke<ScarKind>;

/**
 * A house a pin holds in place (a "house" pin, "Make this a place", #1456): all it takes to stand the same
 * building again in a town grown from another seed. Metres, like everything stored. parts[0] is the house and any
 * after it wings; the lot is the land it stands on and the side that fronts the street.
 */
export interface PinnedHouse {
  parts: { ring: Point[]; ridge: [Point, Point]; role: string }[];
  lot: { ring: Point[]; frontage: [Point, Point]; /** The croft behind the house, when it had one. */ garden?: Point[] };
  use: "house" | "farm";
  zone: "core" | "mid" | "outer" | "farm";
  /** 0..1, the roof wash. */
  shade: number;
  /** When it came to be on the born clock. Absent: it stands from the founding, whatever the population. */
  born?: number;
}

/** A DM's pin. What a kind does is the generator's table, not stored here. */
export interface Pin<K extends string = string> {
  id: string;
  kind: K;
  x: number;
  y: number;
  /** The child place this pin stands for, when it has one. */
  locationId?: string;
  /** Only on a town's "house" pin (and always there): the house the pin is on, held through every reroll and slider. */
  house?: PinnedHouse;
  /**
   * Only on a landmark's pin: the way it faces, as the model gave it (`Landmark.angle`). A landmark pinned where it
   * stands then stands as it did; without one the angle is drawn from the pin's id, which holds across rerolls but
   * is not the angle it had.
   */
  angle?: number;
}

/** The part of a recipe the kernel reads. The town and land recipes extend it with their sliders. */
export interface RecipeCore<K extends StrokeKind = StrokeKind, P extends string = string> {
  seed: Seed;
  strokes: Stroke<K>[];
  pins: Pin<P>[];
}

export const DRAWN_ROAD_CLASSES = ["trail", "lane", "street", "avenue"] as const;
export const DRAWN_WALL_KINDS = ["palisade", "stone"] as const;
export type DrawnRoadClass = (typeof DRAWN_ROAD_CLASSES)[number];
export type DrawnWallKind = (typeof DRAWN_WALL_KINDS)[number];

/** A road the DM drew: laid as given, from the first population on. */
export interface DrawnRoad {
  id: string;
  class: DrawnRoadClass;
  points: Point[];
}

/** A wall the DM drew, in place of the generated ring where it runs. An open one is a stretch of wall. */
export interface DrawnWall {
  id: string;
  kind: DrawnWallKind;
  closed: boolean;
  points: Point[];
}

/** A bridge the DM drew: the two ends, which lie on either bank. */
export interface DrawnBridge {
  id: string;
  from: Point;
  to: Point;
}

/** A district the DM drew: a closed ring that bounds a ward, and the name it goes by. */
export interface DrawnDistrict {
  id: string;
  name: string;
  ring: Point[];
}

/** What the DM drew by hand on a rolled map. Absent from a recipe when nothing was drawn. */
export interface Drawn {
  roads: DrawnRoad[];
  walls: DrawnWall[];
  bridges: DrawnBridge[];
  districts: DrawnDistrict[];
}
