/*
 * What the stages of the town generator hand each other. `raw` is raw time (params.ts); it becomes `born` only
 * when clock.ts has ranked the dwellings. Nothing here leaves the generator.
 *
 * The stages in order: ground, site, landmarks, arterials, settlement, wall contours, streets, gates, buildings,
 * then the clock, then grading, locks, blocks, wards, outskirts and names.
 */
import type { Cliff } from "@/mapwright/lib/strokes";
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
  /** Whether a spot is on a brushed cliff's face: nothing is laid there, and a road crosses only by a stair. */
  cliff(x: number, y: number): boolean;
  /** The crests nobody painted, where hills or mountains drop sharply. The brushed ones are the recipe's. */
  crags: readonly Cliff[];
  /** Hills or mountains, the land forms whose slopes shape the town. */
  hilly: boolean;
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
  /** The gate pins this ring was bent to pass through, each a vertex of a run. */
  gatePins?: { pin: string; at: Point }[];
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
  /**
   * 0 trail to 3 avenue: a road the DM drew, which is that class from the founding and no better, whatever the
   * town grows into (grading.ts). Absent for every road the generator laid.
   */
  drawnClass?: 0 | 1 | 2 | 3;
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

/** What is known before the great roads are laid. */
export interface LandContext {
  recipe: TownRecipe;
  tuning: Tuning;
  ground: Ground;
  frame: Frame;
  claims: Claims;
}

/** The traits of one quarter of the town, the same all over it. */
export interface Quarter {
  /** Multiplies block size, 0.75 to 1.6. */
  grain: number;
  /** Multiplies plot size, 0.8 to 1.5. */
  plot: number;
  /** Multiplies the gap between houses, 0.7 to 1.6. */
  gap: number;
  /** Share of the ground left open, 0 to 0.25. */
  open: number;
  /** Multiplies how far streets bend, 0.6 to 1.8. */
  bend: number;
}

/** A small centre out along a great road, which settles before the ground round it. */
export interface Nucleus {
  x: number;
  y: number;
  /** Raw time it is settled. */
  raw: number;
  /** Metres it reaches. */
  radius: number;
  road: string;
}

/** A churchyard, garden or lesser market that keeps its ground open. */
export interface OpenPlace {
  x: number;
  y: number;
  /** Its ring lies inside this. */
  radius: number;
  /** One stage, its `born` in raw time. */
  square: Square;
}

/** Where the town may build and when it gets there. settlement.ts makes it, once, on a 20 m grid. */
export interface Settlement {
  /** Dry, not cleared or brushed as forest, not reserved, not too steep. Coarse: to about 10 m. */
  canBuild(x: number, y: number): boolean;
  /** Raw time the town arrives: frame.sAt in the middle; settlement.ts' NEVER_RAW where it never does. */
  raw(x: number, y: number): number;
  quarter(x: number, y: number): Quarter;
  /** The open place the point is in. */
  open(x: number, y: number): OpenPlace | null;
  nuclei: Nucleus[];
  openPlaces: OpenPlace[];
  /** Roughly how many dwellings the ground reached by `raw` can hold. Never falls as `raw` rises. */
  dwellingsBy(raw: number): number;
}

export interface Context extends LandContext {
  settlement: Settlement;
  walls: Corridor[];
}

/** A lot before the clock: `born` and the garden's `born` are raw time; `block` and `ward` are still null. */
export type RawLot = Lot;

/** A house before the clock: `born` and each part's `born` are raw time. */
export type RawBuilding = Building & { parts: BuildingPart[] };

/** A wall with its gates cut where roads cross it and where the DM pinned one. */
export interface GatedWall extends Omit<Wall, "id"> {
  gates: Gate[];
}

/** Raw time to born, once the dwellings are ranked. NEVER when no dwelling is that late. */
export type ToBorn = (raw: number) => number;
