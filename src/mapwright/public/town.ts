/*
 * The town recipe and the town model (#1456, story 3). The recipe is what a place stores; the model is derived
 * from it and never stored. The model holds the whole history of the town: a population only chooses the
 * moment `t` that is drawn (`born <= t < gone`). Metres from the sheet's centre, x east, y south, so one
 * model unit is one metre.
 */
import type { Dated, Drawn, Point, Rect, RecipeCore, TownStrokeKind } from "@/mapwright/public/types";

export const ROAD_CLASSES = ["trail", "lane", "street", "avenue"] as const;
export type RoadClass = (typeof ROAD_CLASSES)[number];
/** Metres, indexed like ROAD_CLASSES. */
export const ROAD_WIDTHS = [1.3, 4.2, 5.6, 8.2] as const;

export const TOWN_BANDS = ["hamlet", "village", "town", "city"] as const;
export type TownBand = (typeof TOWN_BANDS)[number];

/** A `born` or `gone` of NEVER never happens (JSON has no Infinity). `born` passes 1 only for a city past 20,000. */
export const NEVER = 2;

/** Indexed by a tree's sixth number. */
export const TREE_KINDS = ["wood", "lone", "orchard"] as const;
export type TreeKind = (typeof TREE_KINDS)[number];

export const TOWN_PIN_KINDS = [
  "market",
  "temple",
  "keep",
  "hall",
  "guildhall",
  "mill",
  "docks",
  "well",
  "gate",
  "place",
  /** A house the DM made a place of: the pin carries the building (`Pin.house`), which stands wherever the seed puts the town. */
  "house",
  /** Where a battle map was cut (story 17). It holds nothing and moves nothing: only the Atlas finds the place by it. */
  "cut",
] as const;
export type TownPinKind = (typeof TOWN_PIN_KINDS)[number];

/** What a town takes over from the land it stands on (decision 12), in the town's own metres. */
export interface TownSite {
  /** Flow order. An empty list means no river; absent means the seed proposes one. */
  /** `via` is a point the course passes through, by the town. */
  rivers?: { enter: Point; via?: Point; leave: Point; width: number; name?: string }[];
  /** Roads in from the land, as a bearing from the centre: radians, 0 is east, y south. */
  roads?: { bearing: number; name?: string }[];
  /** The shoreline; the sea is on the left of the direction of travel. */
  coast?: { points: Point[] };
  name?: string;
}

/** A frozen block: everything inside its ring, so it holds whatever the sliders and the seed do. */
export interface TownLock {
  id: string;
  ring: Point[];
  roads: {
    id: string;
    way: string;
    kind: Road["kind"];
    points: Point[];
    since: Road["since"];
    /** By segment: when the street was drawn and named in the town it was taken from. */
    drawn: HeldDates[];
  }[];
  lots: Lot[];
  buildings: Building[];
  landmarks: Landmark[];
  squares: Square[];
  /** As outskirts.trees: six numbers a tree. */
  trees: number[];
  /**
   * The full text history of every label whose subject the lock holds, by Label.id (the key recipe.names uses):
   * its landmarks and squares, and every street way with a stretch in the ring. Applied over generated text and
   * under the DM's own names, so a lock holds names too.
   */
  names: Record<string, { born: number; text: string }[]>;
  /** The pieces of wall inside or cut by the ring, clipped at it, with the gates and towers inside. */
  walls: { ring: number; kind: Wall["kind"]; born: number; runs: Point[][]; gates: Gate[]; towers: Point[] }[];
}

/**
 * The lie of the land a town is put on. Every field is optional and an absent `land` is today's ground exactly.
 * The DM's brush and pins outrank all of it, and `site.coast` outranks `sea`.
 */
export interface TownLand {
  /** Absent is lowland. */
  form?: "lowland" | "hills" | "mountains";
  /** 0..1, how much water lies on the land. */
  wet?: number;
  /** A sea on one side of the sheet. */
  sea?: {
    /** Radians from the sheet's centre toward the sea, 0 east, y south. Absent: the seed picks. */
    bearing?: number;
    /** Metres from the centre to the shore. Absent is 700; the least is 150. */
    distance?: number;
    /** The water is a lake and not the sea: a small one lies whole on the sheet, a great one runs off it. */
    lake?: "small" | "great";
  };
}

/** What the generator reads. Hand and paint are not here, so they cannot reach the model. */
export interface TownRecipe extends RecipeCore<TownStrokeKind, TownPinKind> {
  /** Chooses the moment shown. `generateTown` never reads it. */
  population: number;
  /** 0 crooked to 1 ruled; null is the default, which straightens as the town grows outward. */
  order: number | null;
  /** 0..1, 0.5 is neutral, like the two below. */
  sprawl: number;
  fortification: number;
  greenery: number;
  locks: TownLock[];
  /** The DM's own roads, walls, bridges and districts; absent when none were drawn. */
  drawn?: Drawn;
  site?: TownSite;
  land?: TownLand;
  /** The DM's own names, by label id. */
  names?: Record<string, string>;
}

/** When a locked segment of road is drawn, and when its street has a name, as the town the lock came from had it. */
export interface HeldDates {
  from: number;
  named: number;
}

export interface Road {
  id: string;
  /** Roads of one name share a way id. */
  way: string;
  kind: "arterial" | "street" | "spur" | "bridge";
  points: Point[];
  /** since[c][i]: when vertex i became at least class c. Non-decreasing in c. NEVER is not ever. */
  since: [trail: number[], lane: number[], street: number[], avenue: number[]];
  /**
   * By segment (vertex i to i + 1), and only where a lock holds the segment and its dates differ from what the
   * town round it would give: what a lock was drawn with is kept, never dated again from this town's houses
   * and neighbours. Absent or null is the town's own reckoning (served.ts).
   */
  drawn?: (HeldDates | null)[];
  /**
   * By segment: when the first lot whose street this is, and whose frontage is nearest this segment, was born
   * (NEVER for none). A street is drawn where houses front it (served.ts); read here, not from the lots, which
   * the renderer culls to the sheet. Absent is none.
   */
  fronted?: number[];
  /**
   * The way to a "place" pin (decision 7: roads route to pins). The pin is what it serves, as a landmark is what a
   * landmark's spur serves, so it is drawn from the founding, as a trail at least, whatever stands beside it
   * (served.ts, `markFronted`). Absent for every other road.
   */
  pinned?: true;
}

export interface Block extends Dated {
  id: string;
  ring: Point[];
  /** When a later street split it and its children took over; NEVER for a block that lasts. */
  gone: number;
  parent: string | null;
  ward: string | null;
  locked: boolean;
}

export interface Lot extends Dated {
  id: string;
  ring: Point[];
  frontage: [Point, Point];
  road: string;
  block: string | null;
  ward: string | null;
  garden: { ring: Point[]; born: number } | null;
}

export interface BuildingPart extends Dated {
  ring: Point[];
  ridge: [Point, Point];
  /** "house" or "wing" on a house; a landmark plan names its own parts. */
  role: string;
}

export interface Building extends Dated {
  id: string;
  lot: string;
  use: "house" | "farm";
  zone: "core" | "mid" | "outer" | "farm";
  /** parts[0] is the house; wings follow. */
  parts: BuildingPart[];
  /** 0..1, keyed by position, for the roof wash. */
  shade: number;
  /** The id of the pin that holds this house in place ("Make this a place"); absent for every house the generator grew. */
  pinned?: string;
}

export type LandmarkKind = "temple" | "keep" | "hall" | "guildhall" | "mill" | "docks" | "well";

export interface LandmarkStage extends Dated {
  /** "shrine", "temple", "motte", "keep" and so on. A later stage replaces the earlier one. */
  form: string;
  parts: BuildingPart[];
  enclosure?: { ring: Point[]; kind: "palisade" | "curtain"; towers: Point[] };
  /** Radius of a hachured motte. */
  mound?: number;
}

export interface Landmark {
  id: string;
  kind: LandmarkKind;
  at: Point;
  angle: number;
  radius: number;
  pin: string | null;
  stages: LandmarkStage[];
}

export interface Square {
  id: string;
  stages: (Dated & { kind: "green" | "market"; ring: Point[] })[];
}

export interface Bridge {
  id: string;
  road: string;
  a: Point;
  b: Point;
  stages: (Dated & { kind: "ford" | "bridge" })[];
}

export interface Gate {
  at: Point;
  /** The wall's direction at the gate, radians. */
  angle: number;
  road: string;
  pin: string | null;
}

export interface Wall extends Dated {
  id: string;
  /** 0 is innermost. There are as many rings as the town's growth earned. */
  ring: number;
  /** A palisade (timber and a ditch) below town size; stone, with towers and gatehouses, from there. */
  kind: "palisade" | "stone";
  runs: Point[][];
  gates: Gate[];
  towers: Point[];
  /** The id of the DM's drawn wall this is (drawnWalls.ts); absent for a wall the generator raised. */
  drawnId?: string;
  /** For a drawn stretch that stands in a ring the generator raised: that ring's number (it takes its date, and its gates seed its suburbs). */
  follows?: number;
}

export type WardKind = "market" | "temple" | "castle" | "docks" | "crafts" | "slums" | "residential" | "suburb";

export interface Ward extends Dated {
  id: string;
  kind: WardKind;
  seed: Point;
}

export interface WaterBody {
  id: string;
  kind: "river" | "lake" | "sea" | "pond";
  source: "seed" | "site" | "brush";
  /** A river's centreline, source to mouth, with a half-width at each point. */
  course: { points: Point[]; halfWidth: number[] } | null;
  /** Shore lines; closed ones repeat their first point. */
  banks: Point[][];
  /** What to fill: closed rings (first point repeated), clipped to the sheet. */
  area: Point[][];
}

export interface Field extends Dated {
  ring: Point[];
  strips: Point[][];
  shade: number;
  gone: number;
}

export interface Hedge extends Dated {
  points: Point[];
  gone: number;
}

/** Row-major, cols * rows; node (c, r) is at (x0 + c * step, y0 + r * step). */
export interface Grid {
  x0: number;
  y0: number;
  step: number;
  cols: number;
  rows: number;
  values: number[];
}

export interface Label {
  id: string;
  kind: "town" | "water" | "street" | "landmark" | "district" | "square";
  /** The last entry with born <= t is the text. */
  texts: (Dated & { text: string })[];
  at: Point | null;
  along: Point[] | null;
  /** The higher one survives a collision. */
  priority: number;
  /** The id of the way, landmark, water, ward or square named (a wall for the town inside it); "town" for the town. */
  ref: string;
  /** District labels only: the two ends the capitals are spaced along. */
  span: [Point, Point] | null;
}

export interface TownNote {
  kind:
    | "pin-unreachable"
    | "pin-in-water"
    | "road-dropped"
    /** A drawn road kept only in part: water cut it and no drawn bridge carried it on; ref is the drawn road's way. */
    | "road-clipped"
    | "gate-unmet"
    | "lock-in-water"
    | "bridge-dropped"
    /** A pinned house left out because it stands in water; ref is the pin's id. */
    | "house-in-water"
    /** ...because a lock holds the ground it stands on. */
    | "house-in-lock"
    /** ...because another pinned house, a drawn wall or a drawn road is on it, or the DM brushed the ground bare. */
    | "house-unplaced";
  ref: string;
}

export interface TownModel {
  metresPerUnit: 1;
  bounds: Rect;
  centre: Point;
  crossing: Point | null;
  /** The births of the dwellings, ascending: the souls at t are 6.6 times the count with born <= t. */
  dwellingBorn: number[];
  /** Souls when fully grown. */
  capacity: number;
  roads: Road[];
  bridges: Bridge[];
  blocks: Block[];
  lots: Lot[];
  buildings: Building[];
  landmarks: Landmark[];
  squares: Square[];
  walls: Wall[];
  wards: Ward[];
  water: WaterBody[];
  outskirts: {
    fields: Field[];
    hedges: Hedge[];
    /** Six numbers a tree: x, y, radius, born, gone, kind (an index into TREE_KINDS). */
    trees: number[];
    /** Four numbers a hachure: x, y, x of its foot, y of its foot. */
    relief: number[];
  };
  /** For the paint: when the town reached each cell (NEVER is not), height in metres, woodland 0..1. */
  ground: { reach: Grid; height: Grid; cover: Grid };
  /** Crests where the ground drops sharply, high ground on the left, in metres. Brushed cliffs are the recipe's. */
  crags: { strokeId: string; points: Point[] }[];
  /** Hill or mountain country: its roads are drawn climbing. */
  hilly: boolean;
  labels: Label[];
  notes: TownNote[];
}
