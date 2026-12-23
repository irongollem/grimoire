/*
 * The land recipe and the land model (#1456, story 10, design 12 frames 07 to 10). The recipe is what a place
 * stores; the model is derived from it and never stored. Like a town, a land is generated once, fully grown: every
 * settlement, road and border carries the time it came to be (`born`, 0 at the founding and 1 fully grown) and the
 * year slider (`growth`) only chooses how much of that history is drawn. Coast, rivers and mountains are not dated
 * and never move. Metres from the sheet's centre, x east, y south, like a town; only the magnitude differs.
 */
import type { LandStrokeKind, Point, Rect, RecipeCore } from "@/mapwright/public/types";

/** The land generator works on this rectangle whatever the sliders say: about 640 km by 452 km, the sheet's aspect. */
export const LAND_SHEET: Rect = { x0: -320_000, y0: -226_000, x1: 320_000, y1: 226_000 };

/** Pins on a land. "place" stands for a child place, as on a town. */
export const LAND_PIN_KINDS = ["capital", "city", "pass", "ruin", "place"] as const;
export type LandPinKind = (typeof LAND_PIN_KINDS)[number];

/**
 * How warm the north and the south edge of the sheet are: 0 is ice, 1 is the tropics. The first four are the
 * canvas's presets; the recipe stores the two numbers, never the name.
 */
export interface LandClimate {
  north: number;
  south: number;
}
export const LAND_CLIMATES = {
  temperate: { north: 0.42, south: 0.6 },
  coldNorth: { north: 0.07, south: 0.47 },
  hotSouth: { north: 0.52, south: 0.95 },
  wholeWorld: { north: 0.04, south: 0.96 },
} as const satisfies Record<string, LandClimate>;
export const DEFAULT_LAND_CLIMATE: LandClimate = LAND_CLIMATES.temperate;

export interface LandRecipe extends RecipeCore<LandStrokeKind, LandPinKind> {
  /** 0..1: how much of the sheet is land (the main slider). Default 0.5. */
  landmass: number;
  /** 0..1: how broken up it is, from one continent to an archipelago. Default 0.5. */
  broken: number;
  climate: LandClimate;
  /**
   * 0..1: the year slider. Founds settlements, turns tracks into roads, draws realm borders once realms exist.
   * It never reaches the terrain. Default 1 (fully grown).
   */
  growth: number;
  /** 0..1: how many people live on it, from empty to crowded. Default 0.5. */
  settled: number;
  /** 0..1: how mountainous the ground is, from rolling to mountainous. Default 0.5. */
  rugged: number;
  /** 0..1: how much water falls on it, from dry to rivers and lakes. Default 0.5. */
  wet: number;
  /** 0..1: how much of it is wood, from open to forest. Default 0.5. */
  wooded: number;
  /** How many realms at most hold it, an integer from MIN_REALMS to MAX_REALMS. Default DEFAULT_REALMS. */
  realms: number;
  /**
   * 0..1: how fought over the borders were, quiet to fought over. 0 is no history at all: realms and borders appear
   * whole at their founding, exactly as before the field existed, and a recipe without it reads 0. So unlike the
   * other dials its neutral value is 0, not the middle. A newly rolled land starts at `NEW_LAND_CONTESTED`.
   */
  contested: number;
  /** Stretches of border the DM holds: they never move and are never disputed. Default none. */
  holds: LandHold[];
  /** What the DM changed on the generated places, kept by id (the recipe is stored, never the picture). Default none. */
  edits: LandEdit[];
}

/** A held stretch of border: every border of today inside the ring stays where it is, in every year. */
export interface LandHold {
  id: string;
  /** A closed ring in the land's metres, first point not repeated. */
  ring: Point[];
}

/**
 * A change the DM made to something the generator placed: a settlement, a pass or a ruin. `of` is the generated id
 * (`s-<ix>-<iy>` settlement, `p-<ix>-<iy>` pass, `r-<ix>-<iy>` ruin, by lattice node).
 */
export interface LandEdit {
  of: string;
  /** Removed; an entry that is gone carries nothing else. */
  gone?: true;
  /** The name at the moment of the edit, or the new one; present unless gone. */
  name?: string;
  /** Settlements only; present unless gone. */
  tier?: 0 | 1 | 2 | 3;
  /** Only when moved. */
  at?: Point;
}

export const DEFAULT_LANDMASS = 0.5;
export const DEFAULT_BROKEN = 0.5;
export const DEFAULT_GROWTH = 1;
export const DEFAULT_SETTLED = 0.5;
export const DEFAULT_RUGGED = 0.5;
export const DEFAULT_WET = 0.5;
export const DEFAULT_WOODED = 0.5;
export const DEFAULT_REALMS = 3;
export const MIN_REALMS = 1;
export const MAX_REALMS = 5;
/** What a recipe without `contested` reads as: no history. Never change it: every land kept before it depends on it. */
export const DEFAULT_CONTESTED = 0;
export const NEW_LAND_CONTESTED = 0.5;
export const MAX_HOLDS = 24;
export const MAX_HOLD_CORNERS = 64;

/** Biomes the ground colour and the stamps come from (frame 10). Indexed by LandGrid.biome. */
export const BIOMES = ["ice", "tundra", "taiga", "grass", "steppe", "sand", "savanna", "jungle"] as const;
export type Biome = (typeof BIOMES)[number];

/** What stands on a cell besides ground: 0 nothing, then a wood of broadleaf trees, of firs, of jungle. */
export const COVERS = ["open", "wood", "fir", "jungle"] as const;
export type Cover = (typeof COVERS)[number];

/**
 * The ground on a lattice of nodes at `lod` (a node every 2^lod metres, on multiples of that from the origin; node
 * (c, r) is at ((ix0 + c) * step, (iy0 + r) * step)). Row-major, cols * rows. The whole land is made at the base
 * lod; a region window is the same fields at a finer lod, never a second generation.
 */
export interface LandGrid {
  lod: number;
  step: number;
  ix0: number;
  iy0: number;
  cols: number;
  rows: number;
  /** Metres above the sea; below 0 is sea. */
  height: Float32Array;
  /** 0..1: how mountainous. */
  ridge: Float32Array;
  /** 0..1, ice to tropics. */
  warmth: Float32Array;
  /** 0..1, desert to rainforest. */
  wetness: Float32Array;
  /** Index into BIOMES, after the brush's desert and ice. */
  biome: Uint8Array;
  /** Index into COVERS. */
  cover: Uint8Array;
  /** Whole cells from the shore, over the sea only (0 on land): soundings. */
  shore: Float32Array;
  /** The realm holding each land cell; -1 for sea and for land no realm holds. */
  realm: Int8Array;
  /** Cells to the nearest shore or realm border, for colour along the edges; large far from both. */
  edge: Float32Array;
}

/**
 * A lake: the water of a bowl the drainage fills before it spills, at the height it spills at. The ground under it is
 * not carved (the grid keeps its heights), a lake is not ocean (`oceanOf` is the sea only: no harbour on it), and
 * a river runs into it and leaves it again at `outflow`. Keyed by position: the same bowl is the same lake whatever
 * is asked of the land.
 */
export interface LandLake {
  id: string;
  /** The shore, a closed ring in metres, first point not repeated. */
  ring: Point[];
  /** The islands: ground that stands out of its water, each a closed ring inside `ring`, wound the other way. */
  islands: Point[][];
  /** Only a lake large enough to letter has a name. */
  name?: string;
  /** Metres above the sea: the surface, the height the bowl spills at. */
  level: number;
  /** Where the water leaves it, on the shore; null for a terminal lake and for one that drains where no river can follow. */
  outflow: Point | null;
  /** Too big a bowl to hold as one lake with an outlet: it carries nothing on. */
  terminal: boolean;
  /** Grid nodes under its water. */
  nodes: number;
}

export interface LandRiver {
  id: string;
  /** Source to mouth, metres. */
  points: Point[];
  /** What it carries at each point: grows downstream; the ink's width. */
  flow: number[];
  /** True for a brook, which is drawn only when zoomed in. */
  brook: boolean;
  /** True when it reaches the sea; false when it joins `joins` (a river id) or runs into `lake`: every stream ends in one of the three. */
  sea: boolean;
  joins?: string;
  /** The lake (`LandLake.id`) it runs into. */
  lake?: string;
  /** The lake it flows out of: it starts at that lake's `outflow`. */
  from?: string;
  name?: string;
}

/** 0 village, 1 town, 2 city, 3 capital. */
export const SETTLEMENT_TIERS = ["village", "town", "city", "capital"] as const;
export type SettlementTier = (typeof SETTLEMENT_TIERS)[number];
/** Why the generator put it there. */
export const SITE_KINDS = ["mouth", "crossing", "harbour", "pass", "river", "coast", "plain", "pinned"] as const;
export type SiteKind = (typeof SITE_KINDS)[number];

export interface LandSettlement {
  id: string;
  x: number;
  y: number;
  tier: 0 | 1 | 2 | 3;
  born: number;
  site: SiteKind;
  name: string;
  /** The realm it is in, -1 for none. */
  realm: number;
  /** The pin that made it, when a pin did. */
  pin?: string;
  /** A settlement no road reaches (an island, or a pin on its own). */
  isolated?: boolean;
  /** The child place a "place" pin stands for. */
  locationId?: string;
}

/** 0 track, 1 road, 2 highway: by the population the road serves, and it climbs with the year. */
export const LAND_ROAD_CLASSES = ["track", "road", "highway"] as const;
export interface LandRoad {
  id: string;
  points: Point[];
  /** The class when fully grown; `since` is by segment the time each reached the class it now has. */
  cls: 0 | 1 | 2;
  born: number;
  /** Per vertex: the time the road reached the class below `cls` (a track becoming a road), else `born`. */
  since: number[];
  from: string;
  to: string;
}

export interface LandBorder {
  id: string;
  points: Point[];
  /** Borders exist once realms do. */
  born: number;
  /** The year it stops being a border; absent for a border the land still has. Only a land with a history has one. */
  until?: number;
  /** Realms either side; -1 for none. */
  between: [number, number];
}

/** The land round one settlement: the unit the history of borders moves. Never straddles a border of today. */
export interface LandCell {
  /** `c-<ix>-<iy>`: the lattice node of its settlement. */
  id: string;
  /** The settlement it is the land of, and that names it. */
  of: string;
  /** Today's realm. */
  owner: number;
  /** Who held it from when, oldest first; unclaimed before the first. The last `realm` is `owner`. */
  held: { from: number; realm: number }[];
}

export interface LandRealm {
  id: number;
  name: string;
  /** The settlement that holds it. */
  seat: string;
  born: number;
  /** Where the name is lettered: the widest part of the realm. */
  label: Point;
}

/** Every realm that ever was. Today's come first under their own ids; a gone realm follows. */
export interface LandRealmSpan {
  id: number;
  name: string;
  /** The settlement that held it. */
  seat: string;
  /** The first year it holds anything. For a realm of today this may be later than `LandRealm.born` (a split). */
  from: number;
  /** The year it fell; absent for a realm of today. */
  until?: number;
  /** Index into the zone tones: its own id for today's, the next free one for a gone realm. */
  tone: number;
}

/** A cell that is hatched: fought over, or lately changed hands. */
export interface LandStrip {
  cell: number;
  from: number;
  /** Absent: still disputed today. */
  until?: number;
  /** Holder and rival while it is hatched. */
  between: [number, number];
  /** Grid nodes on the cell's side of the line it was fought across. */
  line: number[];
}

/** A border fort. It never moves and never vanishes: it falls to ruin. */
export interface LandFort {
  /** `f-<ix>-<iy>`: its lattice node. */
  id: string;
  x: number;
  y: number;
  name: string;
  born: number;
  /** The year it falls to ruin; absent while it stands. */
  ruined?: number;
}

/** What a stretch of border was fought over, for words and for what a DM tells. */
export type LandAlong = "river" | "pass" | "march";

export type LandEvent =
  | { kind: "take"; at: number; cell: number; from: number; to: number; along: LandAlong; fort?: string }
  | { kind: "dispute"; at: number; cell: number; holder: number; rival: number; along: LandAlong; fort?: string }
  | { kind: "fall"; at: number; realm: number; to: number; cells: number[]; fort?: string }
  | { kind: "split"; at: number; realm: number; from: number; cells: number[] };

/**
 * How the borders of today came to lie where they are, as a script over cells. Built once with the land; the year only
 * picks a moment of it.
 */
export interface LandHistory {
  /** Per base node: the cell, -1 for water and land no realm holds. */
  cell: Int16Array;
  cells: LandCell[];
  realms: LandRealmSpan[];
  /** The years the realm map changes, ascending; `moments[0]` is 0 (nobody holds anything). */
  moments: number[];
  /** `owners[k][c]`: who holds cell c from `moments[k]` until `moments[k + 1]`; -1 nobody. The last row is today. */
  owners: Int8Array[];
  strips: LandStrip[];
  forts: LandFort[];
  /** The story, oldest first. */
  events: LandEvent[];
}

/** A name lettered on the land: its highest ground, its deepest wood, its widest water. */
export interface LandFeature {
  kind: "peak" | "wood" | "sea" | "range" | "desert";
  x: number;
  y: number;
  name: string;
}

/** A mountain pass the generator found, or a pin asked for. Nobody settles on it; a road crosses at it. */
export interface LandPass {
  x: number;
  y: number;
  pin?: string;
  name?: string;
  /** The id a DM's edit names it by, carried only by an edited one (`p-<ix>-<iy>` / `r-<ix>-<iy>`): an unedited one derives it from where it stands. */
  of?: string;
}

/** A ruin: a settlement the pin says has fallen. Drawn as a ruin at every year. */
export interface LandRuin {
  x: number;
  y: number;
  pin?: string;
  name?: string;
  /** The id a DM's edit names it by, carried only by an edited one (`p-<ix>-<iy>` / `r-<ix>-<iy>`): an unedited one derives it from where it stands. */
  of?: string;
}

/**
 * Everything about a land at its fullest, as data with typed arrays (structured-clone safe, not JSON). The year only
 * chooses what shows (`born <= growth`). It never reads `recipe.growth`.
 */
export interface LandModel {
  seed: number;
  name: string;
  /** The base lattice over LAND_SHEET (and a margin of sea). */
  grid: LandGrid;
  /** Coastlines as closed or open lines at height 0, metres. Islands included. */
  coast: Point[][];
  /** Two soundings: lines a little and a lot off shore. */
  shoals: Point[][][];
  rivers: LandRiver[];
  /** Inland water: every bowl the land has, lake by lake, biggest first. */
  lakes: LandLake[];
  settlements: LandSettlement[];
  roads: LandRoad[];
  borders: LandBorder[];
  realms: LandRealm[];
  features: LandFeature[];
  passes: LandPass[];
  ruins: LandRuin[];
  /**
   * Present only when the recipe's `contested` is above 0 and the land is not a draft. `borders` then holds today's
   * first and after them every earlier line, each with the years it stood (`born`, `until`).
   */
  history?: LandHistory;
}

/** A land's zoning is a drawing setting, not part of the model: edges, filled, lines or off (no borders or realm names). */
export const ZONINGS = ["edges", "filled", "lines", "off"] as const;
export type Zoning = (typeof ZONINGS)[number];
export const DEFAULT_ZONING: Zoning = "edges";

/** A patch of worked ground round a village or hamlet: tilled fields, or the pasture beyond them. */
export interface LandField {
  /** The settlement it belongs to. */
  of: string;
  kind: "tilled" | "pasture";
  /** A closed ring, metres, first point not repeated. */
  ring: Point[];
  /** When it was first worked: after its settlement. */
  born: number;
}

/**
 * What a region shows besides the base land (frame 08): the same fields at a finer lod, and what only a close view
 * can hold. It is one rule of the view's width, never a second generation: every list is empty when the view is wider
 * than `DETAIL_WIDTH` (lib/land/detail.ts) and then `grid` is the base grid itself. Nothing in the base model moves.
 */
export interface LandDetail {
  lod: number;
  /** The window: height, ridge, warmth, wetness, biome and cover refined, and shore, realm and edge read off the base. */
  grid: LandGrid;
  /** Small settlements (tier 0) the coarse land has no room for; the same hamlet is shown at every narrower width. */
  hamlets: LandSettlement[];
  /** A track from each hamlet to the nearest road or settlement. */
  tracks: LandRoad[];
  fields: LandField[];
  /**
   * Brooks below the base land's brook size, from the same drainage: more of them as the view narrows. Each ends
   * where it runs into the lake `lake`, flows into `joins`, a base river or brook or another of these (which itself ends in one), or, with `sea`
   * true and no `joins`, into the sea; `brook` is always true. Keyed by position: the same brook is the same line in
   * every window.
   */
  brooks: LandRiver[];
}
