/*
 * What the stages of the town generator hand each other. `raw` is raw time (params.ts); it becomes `born` only
 * when clock.ts has ranked the dwellings. Nothing here leaves the generator.
 *
 * The stages in order: ground, site, landmarks, wall contours, locks, arterials, streets, gates, buildings,
 * then the clock, then grading, blocks, wards, outskirts and names.
 */
import type { Course } from "@/mapwright/lib/strokes";
import type { Tuning } from "@/mapwright/lib/town/params";
import type {
  Building,
  BuildingPart,
  Gate,
  Grid,
  Landmark,
  LandmarkStage,
  Lot,
  Road,
  Square,
  TownNote,
  TownRecipe,
  Wall,
  WaterBody,
} from "@/mapwright/public/town";
import type { Point, Rect } from "@/mapwright/public/types";

/** The ground a town stands on. ground.ts makes the real one; testGround.ts a flat fake. */
export interface Ground {
  bounds: Rect;
  height(x: number, y: number): number;
  /** 0..1 woodland. */
  cover(x: number, y: number): number;
  /** 0..1: the DM brushed "nothing here". */
  clear(x: number, y: number): number;
  brushedForest(x: number, y: number): boolean;
  /** Metres to the nearest water's edge, 0 or less in water, Infinity when there is none. */
  waterGap(x: number, y: number): number;
  /** Which bank of the main river: 1 or -1, and 1 where there is no river. */
  side(x: number, y: number): 1 | -1;
  /** The widest river through the sheet, flow order, or null. */
  mainCourse: Course | null;
  water: WaterBody[];
  heightGrid: Grid;
  coverGrid: Grid;
}

/** Where the town is and how it spreads. */
export interface Frame {
  centre: Point;
  crossing: Point | null;
  /** Unit vector along the river at the crossing (east without one), and its normal toward the centre's bank. */
  tan: Point;
  nrm: Point;
  side: 1 | -1;
  /** Raw time of a point, without and with the local noise. */
  sBase(x: number, y: number): number;
  sAt(x: number, y: number): number;
}

export interface Reserve {
  x: number;
  y: number;
  r: number;
}

export interface Plaza {
  x: number;
  y: number;
  angle: number;
  halfWidth: number;
  halfDepth: number;
}

/**
 * A landmark before the clock: each stage, and each of its parts, carries raw time in `born`. clock.ts's
 * caller maps them.
 */
export type RawLandmark = Omit<Landmark, "stages"> & { stages: LandmarkStage[] };

export interface Claims {
  landmarks: RawLandmark[];
  plaza: Plaza;
  /** Ground the landmarks keep for themselves: streets and houses stay out. */
  reserves: Reserve[];
  /** Green then market, `born` in raw time. */
  square: Square;
  notes: TownNote[];
}

/** A wall ring's line, decided before anything is built. `born` is already on the population clock. */
export interface Corridor {
  ring: number;
  born: number;
  runs: Point[][];
}

export interface RawRoad {
  id: string;
  way: string;
  kind: Road["kind"];
  points: Point[];
  /** Raw time of each vertex, never falling along the road from where it was grown. */
  raw: number[];
  /** A name the site or the generator already gave it: "High", "Bridge", a road in from the land. */
  stem: string | null;
  /** Set only on a locked road: its dates are kept, not graded. */
  since?: Road["since"];
}

/** The segments of the roads, for streets and houses to keep clear of each other. spatial.ts makes it. */
export interface RoadSegment {
  road: RawRoad;
  /** The segment runs from road.points[i] to road.points[i + 1]. */
  i: number;
}

export interface SegmentIndex {
  add(road: RawRoad): void;
  /** Every segment that may come within `radius` of the point, each once, in the order added. */
  near(x: number, y: number, radius: number): RoadSegment[];
}

export interface Context {
  recipe: TownRecipe;
  tuning: Tuning;
  ground: Ground;
  frame: Frame;
  claims: Claims;
  walls: Corridor[];
  locks: LockSet;
}

/** What the recipe's locks keep: roads that go in before anything grows, and rings nothing new may enter. */
export interface LockSet {
  roads: RawRoad[];
  rings: Point[][];
  lots: Lot[];
  buildings: Building[];
}

/** A lot before the clock: `born` and the garden's `born` are raw time; `block` and `ward` are still null. */
export type RawLot = Lot;

/** A house before the clock: `born` and each part's `born` are raw time. */
export type RawBuilding = Building & { parts: BuildingPart[] };

/** Where the great roads cross the walls. */
export interface GatedWall extends Omit<Wall, "id"> {
  gates: Gate[];
}

/** Raw time to born, once the dwellings are ranked. NEVER when no dwelling is that late. */
export type ToBorn = (raw: number) => number;
