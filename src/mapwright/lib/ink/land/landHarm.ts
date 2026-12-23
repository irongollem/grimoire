/*
 * What fire and flood have done to a land (#1456 M3b): which ground burned, how far the water stands, and what
 * becomes of each settlement. The two causes of decline that pick by place; frost and the plain decline stay with
 * `falls` alone, and this answers nothing for them. Ink only: the model is read and never changed.
 *
 * Everything is worked out on the whole drawn land, never the view, so a pan or a region window cannot change what
 * burned. No roll reads the recipe's seed: the fire's tracts come from a fixed-seed field of places, the flood from
 * the ground and the water.
 *
 * The share of settlements that fall is the step's, as for every cause. Fire cuts its field where that share of the
 * ordinary settlements lies above. The water may not reach that many, since it never climbs a hill; what is left
 * falls evenly by id (`rest`), as people leaving.
 */
import { fallenShare, falls } from "@/mapwright/lib/ink/decline";
import { between, spread, type Lattice, neighbours } from "@/mapwright/lib/ink/harmGrid";
import { drawnGrid } from "@/mapwright/lib/land/drawnGrid";
import { inLake } from "@/mapwright/lib/land/lakes";
import { nodeOf, riverFlowOf } from "@/mapwright/lib/land/nodes";
import { regionModel } from "@/mapwright/lib/land/regionShape";
import { rand01, stage } from "@/mapwright/lib/hash";
import { valueNoise2 } from "@/mapwright/lib/town/valueNoise";
import { DECLINES, type Decline, type DeclineCause } from "@/mapwright/public/ink";
import { BIOMES, type LandGrid, type LandModel, type LandSettlement } from "@/mapwright/public/land";
import type { Seed } from "@/mapwright/public/types";

const FIXED: Seed = 0x01a9d;
const TRACT = stage("ink.land.harm.tract");
const PATCH = stage("ink.land.harm.patch");
const RAG = stage("ink.land.harm.rag");
const POCKET = stage("ink.land.harm.pocket");
const TIE = stage("ink.land.harm.tie");

/** A settlement's resistance: the seats never burn or drown, a city mostly holds. */
export const HOLDS = { seat: 1, city: 0.6, other: 0 } as const;

/** Metres: the wavelengths of the fire's tracts, and of the ragged edge on them. */
const TRACT_M = 90_000;
const PATCH_M = 25_000;
const EDGE_M = 6_000;
/** Metres: the pockets a fire passes by. */
const POCKET_M = 10_000;
/** How much more readily each kind of ground burns. */
const WOOD_FUEL = 0.16;
const GRASS_FUEL = 0.06;
/** Ground this mountainous with no wood on it has nothing to burn. */
const BARE_RIDGE = 0.3;
/** A city burns only this far inside the fire. */
const CITY_MARGIN = 0.07;

/** The share of the land's dry ground a flood covers at each step. */
const FLOOD_AREA: Record<Decline, number> = { none: 0, waning: 0.11, ruined: 0.25, abandoned: 0.4 };
/** The highest a flood rises above its bank, as a share of the height nine tenths of the land lies under. */
const FLOOD_CEILING = 0.06;
/** Metres the water loses for each metre it runs from where it rose. */
const SLOPE = 0.002;
/** Only a river or lake lower than this share of the land's heights spills over: in the hills water runs off. */
const LOW_RIVER = 0.6;
/** What a metre of coast counts for against the sea: a surge lies over the coastal plains, not only up the rivers. */
const SURGE = 0.45;

export interface LandHarm {
  cause: "fire" | "flood";
  decline: Exclude<Decline, "none">;
  /** Fire: the ground here burned. */
  burned(x: number, y: number): boolean;
  /** Flood: metres of water over dry ground here; 0 or less where dry. */
  depth(x: number, y: number): number;
  /** Flood: how high it stands above the bank, in metres; 0 for fire. */
  level: number;
  /** The field the flood's or the fire's shape is traced from, on the drawn grid's own nodes: above 0 is inside. */
  sampled: { cols: number; rows: number; step: number; ix0: number; iy0: number; values: Float32Array };
  /** What fire or flood does to a settlement: undefined where it stands. */
  fate(s: { id: string; x: number; y: number }, holds: number): "burned" | "drowned" | "fallen" | undefined;
}

interface Ground {
  grid: LandGrid;
  lat: Lattice;
  settlements: readonly LandSettlement[];
  /** The ids of those settlements. */
  ids: Set<string>;
  seats: Set<string>;
  /** Fire's field per node; -1 where nothing can burn. */
  fire?: Float64Array;
  flood?: { rise: Float64Array; wet: Uint8Array; cap: number; dry: Float64Array };
  made: Map<string, LandHarm>;
}

const grounds = new WeakMap<Float32Array, Ground>();

function groundOf(model: LandModel): Ground {
  const held = grounds.get(model.grid.height);
  if (held) return held;
  const drawn = regionModel(model);
  const grid = drawnGrid(model);
  const ground: Ground = {
    grid,
    lat: { x0: grid.ix0 * grid.step, y0: grid.iy0 * grid.step, step: grid.step, cols: grid.cols, rows: grid.rows },
    settlements: drawn.settlements,
    ids: new Set(drawn.settlements.map((s) => s.id)),
    seats: new Set(drawn.settlements.filter((s) => s.tier === 3 || drawn.realms.some((r) => r.seat === s.id)).map((s) => s.id)),
    made: new Map(),
  };
  grounds.set(model.grid.height, ground);
  return ground;
}

const SAND = BIOMES.indexOf("sand");
const ICE = BIOMES.indexOf("ice");
const GRASS = [BIOMES.indexOf("grass"), BIOMES.indexOf("steppe"), BIOMES.indexOf("savanna")] as number[];

/** How readily the ground here burns: -1 where it cannot. */
function fireField(grid: LandGrid, lakes: LandModel["lakes"]): Float64Array {
  const out = new Float64Array(grid.cols * grid.rows).fill(-1);
  for (let i = 0; i < out.length; i++) {
    const cover = grid.cover[i];
    const biome = grid.biome[i];
    if (grid.height[i] <= 0 || biome === SAND || biome === ICE || (cover === 0 && grid.ridge[i] > BARE_RIDGE)) continue;
    const x = (grid.ix0 + (i % grid.cols)) * grid.step;
    const y = (grid.iy0 + Math.floor(i / grid.cols)) * grid.step;
    const place =
      0.56 * valueNoise2(FIXED, TRACT, x / TRACT_M, y / TRACT_M) +
      0.24 * valueNoise2(FIXED, PATCH, x / PATCH_M, y / PATCH_M) +
      0.16 * valueNoise2(FIXED, POCKET, x / POCKET_M, y / POCKET_M) +
      0.04 * valueNoise2(FIXED, RAG, x / EDGE_M, y / EDGE_M);
    if (inLake(lakes, x, y)) continue;
    out[i] = place + (cover > 0 ? WOOD_FUEL : GRASS.includes(biome) ? GRASS_FUEL : 0);
  }
  return out;
}

/** For each node, the metres the water must rise above its own bank to cover it, cheapest first from the water. */
function floodField(model: LandModel, ground: Ground): NonNullable<Ground["flood"]> {
  const { grid, lat } = ground;
  const drawn = regionModel(model);
  const size = grid.cols * grid.rows;
  const heights = [...grid.height].filter((h) => h > 0).sort((a, b) => a - b);
  const atShare = (share: number) => heights[Math.floor(share * (heights.length - 1))] ?? 0;
  const low = atShare(LOW_RIVER);
  const flow = riverFlowOf(grid, drawn.rivers);
  const rise = new Float64Array(size).fill(Infinity);
  const base = new Float64Array(size);
  /** What a metre of height above the bank counts for, carried with the bank. */
  const ease = new Float64Array(size).fill(1);
  /** Nodes that are water themselves: the flood starts at them. */
  const wet = new Uint8Array(size);
  const seeds: number[] = [];
  for (let i = 0; i < size; i++) {
    const x = (grid.ix0 + (i % grid.cols)) * grid.step;
    const y = (grid.iy0 + Math.floor(i / grid.cols)) * grid.step;
    if (grid.height[i] <= 0) {
      wet[i] = 1;
      let shore = false;
      neighbours(lat, i, (to) => (shore ||= grid.height[to] > 0));
      if (!shore) continue;
      base[i] = 0;
      ease[i] = SURGE;
    } else if (inLake(drawn.lakes, x, y)) {
      wet[i] = 1;
      const level = drawn.lakes.find((lake) => inLake([lake], x, y))?.level ?? grid.height[i];
      // A tarn in the hills stays in its bowl, as a brook there runs off.
      if (level > low) continue;
      base[i] = level;
    } else if (flow[i] > 0 && grid.height[i] <= low) {
      base[i] = grid.height[i];
    } else continue;
    rise[i] = 0;
    seeds.push(i);
  }
  spread(
    lat,
    rise,
    seeds,
    (from, to, length) => Math.max(rise[from] + length * SLOPE, (grid.height[to] - base[from]) * ease[from]),
    (from, to) => {
      base[to] = base[from];
      ease[to] = ease[from];
    },
  );
  const dry: number[] = [];
  for (let i = 0; i < size; i++) if (!wet[i] && rise[i] > 0) dry.push(rise[i]);
  return { rise, wet, cap: FLOOD_CEILING * atShare(0.9), dry: Float64Array.from(dry).sort() };
}

/** The settlements that are not seats: the ones a cause's share is counted over. */
const ordinaryOf = (ground: Ground) => ground.settlements.filter((s) => !ground.seats.has(s.id));

interface Zone {
  /** The ids of the settlements the fire or water takes. */
  taken: Set<string>;
  field: Float32Array;
  level: number;
  burned(x: number, y: number): boolean;
  depth(x: number, y: number): number;
}

function fireZone(model: LandModel, ground: Ground, decline: Exclude<Decline, "none">): Zone {
  const { grid, lat } = ground;
  const fire = (ground.fire ??= fireField(grid, regionModel(model).lakes));
  const ordinary = ordinaryOf(ground);
  const at = (s: { x: number; y: number }) => fire[nodeOf(grid, s.x, s.y)];
  const hot = ordinary.map(at).sort((a, b) => b - a);
  const wanted = Math.round(fallenShare(decline) * hot.length);
  // Nothing that cannot burn is ever above the cut.
  const cut = Math.max(0, wanted > 0 ? hot[wanted - 1] : Infinity);
  const taken = new Set(ordinary.filter((s) => at(s) >= cut + (s.tier === 2 ? CITY_MARGIN : 0)).map((s) => s.id));
  const field = new Float32Array(fire.length);
  for (let i = 0; i < field.length; i++) field[i] = fire[i] < 0 ? -0.2 : fire[i] - cut;
  return { taken, field, level: 0, burned: (x, y) => (between(lat, fire, x, y) ?? -1) >= cut, depth: () => 0 };
}

function floodZone(model: LandModel, ground: Ground, decline: Exclude<Decline, "none">): Zone {
  const { grid, lat } = ground;
  const { rise, wet, cap, dry } = (ground.flood ??= floodField(model, ground));
  const level = Math.min(cap, dry[Math.floor(FLOOD_AREA[decline] * (dry.length - 1))] ?? cap);
  const ordinary = ordinaryOf(ground);
  // A node of the sea or a lake has a rise of 0 of its own; a settlement stands on land, on the bank beside it.
  const at = (s: { x: number; y: number }) => rise[nodeOf(grid, s.x, s.y)];
  const tie = (s: { x: number; y: number }) => rand01(FIXED, TIE, Math.round(s.x / 64), Math.round(s.y / 64));
  // The lowest first; a city must stand well under the water to be lost to it.
  const reached = ordinary
    .filter((s) => at(s) <= level * (s.tier === 2 ? 0.5 : 1))
    .sort((a, b) => at(a) - at(b) || tie(a) - tie(b))
    .slice(0, Math.round(fallenShare(decline) * ordinary.length));
  const rough = new Float32Array(rise.length);
  for (let i = 0; i < rough.length; i++) {
    if (grid.height[i] <= 0) continue;
    const x = (grid.ix0 + (i % grid.cols)) * grid.step;
    const y = (grid.iy0 + Math.floor(i / grid.cols)) * grid.step;
    const lap = (valueNoise2(FIXED, RAG, x / EDGE_M, y / EDGE_M) - 0.5) * 0.5 * level;
    rough[i] = Math.max(-level, level - rise[i] + (wet[i] || rise[i] === 0 ? 0 : lap));
  }
  // The sea takes no flood: each node of it off a flooded shore is set so the line crosses at the coast itself.
  for (let i = 0; i < rough.length; i++) {
    if (grid.height[i] > 0) continue;
    let edge = -level;
    neighbours(lat, i, (to) => {
      if (grid.height[to] > 0 && rough[to] > 0) edge = Math.max(edge, (rough[to] * Math.min(grid.height[i], -1)) / grid.height[to]);
    });
    rough[i] = edge;
  }
  return {
    taken: new Set(reached.map((s) => s.id)),
    field: rough,
    level,
    burned: () => false,
    depth: (x, y) => level - (between(lat, rise, x, y) ?? Infinity),
  };
}

const zoneOf = (model: LandModel, ground: Ground, decline: Exclude<Decline, "none">, cause: "fire" | "flood"): Zone =>
  cause === "fire" ? fireZone(model, ground, decline) : floodZone(model, ground, decline);

/**
 * The share of the settlements outside the fire or water that still fall, as a multiplier on the plain share. The
 * most of this step and every step before it, so a place that has fallen never stands again at a later one.
 */
function restOf(model: LandModel, ground: Ground, decline: Exclude<Decline, "none">, cause: "fire" | "flood"): number {
  const count = ordinaryOf(ground).length;
  let rest = 0;
  for (const step of DECLINES) {
    if (step === "none") continue;
    const share = fallenShare(step);
    const z = count ? zoneOf(model, ground, step, cause).taken.size / count : 0;
    // Stated as the chance for a place outside the zone, then as a multiplier on this step's share.
    const outside = z < 1 ? Math.max(0, (share - z) / (1 - z)) : 0;
    rest = Math.max(rest, outside);
    if (step === decline) break;
  }
  return Math.min(1, rest / fallenShare(decline));
}

/** What fire or flood has done to this land at this step; undefined for any other cause, and for no decline. */
export function landHarmOf(model: LandModel, decline: Decline, cause: DeclineCause | undefined): LandHarm | undefined {
  if (decline === "none" || (cause !== "fire" && cause !== "flood")) return undefined;
  const ground = groundOf(model);
  const key = `${cause}/${decline}`;
  const held = ground.made.get(key);
  if (held) return held;
  const zone = zoneOf(model, ground, decline, cause);
  const rest = restOf(model, ground, decline, cause);
  const { grid } = ground;
  const harm: LandHarm = {
    cause,
    decline,
    burned: zone.burned,
    depth: zone.depth,
    level: zone.level,
    sampled: { cols: grid.cols, rows: grid.rows, step: grid.step, ix0: grid.ix0, iy0: grid.iy0, values: zone.field },
    // A seat is never among the taken, and `falls` never takes a resistance of 1.
    fate: (s, holds) => {
      if (zone.taken.has(s.id)) return cause === "fire" ? "burned" : "drowned";
      // A hamlet is not on the model: it goes where the ground under it went.
      if (!ground.ids.has(s.id) && (cause === "fire" ? zone.burned(s.x, s.y) : zone.depth(s.x, s.y) > 0) && falls(decline, s.id, holds)) {
        return cause === "fire" ? "burned" : "drowned";
      }
      return falls(decline, s.id, 1 - (1 - holds) * rest) ? "fallen" : undefined;
    },
  };
  ground.made.set(key, harm);
  return harm;
}
