/*
 * Where the town may build and when it gets there (#1456), worked out once for walls, streets, houses, wards and
 * outskirts to share. The middle of the town arrives as frame.sAt says. Farther out it does not spread as one
 * disc: a thinner mass lags behind, ribbons follow the great roads and small centres along them settle early,
 * with open country between. It reads nothing a population or a wall slider changes. All times here are raw.
 */
import { rand01, randRange, stage } from "@/mapwright/lib/hash";
import { makeOpenPlaces, openIndex } from "@/mapwright/lib/town/openPlaces";
import { clamp, lerp, quantise, smoothstep } from "@/mapwright/lib/town/params";
import { DRY_GAP } from "@/mapwright/lib/town/routes";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { lockBorn } from "@/mapwright/lib/town/lockSite";
import type { Frame, Ground, LandContext, Nucleus, Quarter, RawRoad, Settlement } from "@/mapwright/lib/town/stageTypes";
import { LATTICE_SPACING, latticeSite } from "@/mapwright/lib/town/wards";
import type { TownLock } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const NUCLEUS = stage("town.nucleus");
const QUARTER = stage("town.quarter");

/** The raw time of ground the town never reaches: beyond any it asks about, and safe in JSON. */
export const NEVER_RAW = 9;

const STEP = 20;
/** Inside this sBase the town is as it was; by BLEND_END it follows the field. */
const BLEND_START = 0.8;
const BLEND_END = 0.95;
const MASS_LAG = 0.02;
const MASS_END = 1.3;
/** Ribbons and nuclei run this far out. */
const FAR_END = 1.55;
/** ...and stop this far inside the sheet. */
const SHEET_MARGIN = 150;
const RIBBON_LEAD = 0.12;
const RIBBON_FALL = 450;
const NUCLEUS_FALL = 600;
const BAND_START = 0.85;
const BAND = 0.11;
const NUCLEUS_CHANCE = 0.6;
/** Metres between the points a road is rasterised at. */
const ROAD_SAMPLE = 10;
const CLEARED = 0.5;
/** Ground steeper than SLOPING is built late, latest from LATEST_SLOPE; steeper than STEEP, never. */
const SLOPING = 0.1;
const LATEST_SLOPE = 0.22;
/* Above the latest delay rather than equal to it, so mountain towns still find ground for some 20,000 souls. */
const STEEP = 0.26;
const SLOPE_DELAY = 0.15;
const BIN = 0.01;

/**
 * Dwellings to a square metre, by the raw time the ground is reached. Calibrated against the houses the whole
 * generator puts on seeds 7, 11, 21 and 31, so that dwellingsBy answers like the clock does.
 */
const DENSITY: readonly (readonly [upTo: number, perMetre: number])[] = [
  [0.3, 1 / 3100],
  [0.68, 1 / 5540],
  [0.8, 1 / 860],
  [1, 1 / 266],
  [1.1, 1 / 600],
  [1.2, 1 / 465],
  [1.3, 1 / 455],
  [NEVER_RAW, 1 / 460],
];

/** A locked block's own ground and the ribbon to the town reach it by the date of the block's first house. */
const LOCK_LEAD = 0.03;
const LOCK_FALL = 600;
const LOCK_AROUND = 140;
const LOCK_RIBBON = 70;

/**
 * When the town reaches each point near a locked block, or null where nothing is locked. A block's houses are
 * fixed, so the town has to come to them: the ground round the block and a ribbon from the block to the town
 * (to the near end of the bridge when the block is across the river) are reached by the block's own date.
 * Raw time is taken as the born date, which they share at every breakpoint of the two clocks.
 */
function lockReach(input: {
  locks: readonly TownLock[];
  frame: Frame;
  ground: Ground;
  arterials: readonly RawRoad[];
}): ((x: number, y: number) => number) | null {
  const { frame, ground } = input;
  const bridge = input.arterials.find((road) => road.kind === "bridge");
  const parts = input.locks.flatMap((lock) => {
    const born = lockBorn(lock);
    if (born === null || lock.ring.length === 0) return [];
    const [cx, cy] = ringCentroid(lock.ring);
    const radius = Math.max(...lock.ring.map(([x, y]) => length(x - cx, y - cy)));
    const across = ground.mainCourse !== null && ground.side(cx, cy) !== frame.side;
    // Across the river the way is over the bridge, which is where the town's other bank begins.
    const target: Point = across && bridge ? bridge.points[bridge.points.length - 1] : frame.centre;
    return [{ at: [cx, cy] as Point, radius, target, raw: born - LOCK_LEAD }];
  });
  if (parts.length === 0) return null;
  return (x, y) => {
    let first = NEVER_RAW;
    for (const part of parts) {
      const d = length(x - part.at[0], y - part.at[1]);
      if (d <= part.radius + LOCK_AROUND) first = Math.min(first, part.raw + Math.max(0, d - part.radius) / LOCK_FALL);
      const [tx, ty] = part.target;
      const [dx, dy] = [tx - part.at[0], ty - part.at[1]];
      const span = dx * dx + dy * dy;
      const t = span > 0 ? clamp(((x - part.at[0]) * dx + (y - part.at[1]) * dy) / span, 0, 1) : 0;
      const off = length(x - (part.at[0] + t * dx), y - (part.at[1] + t * dy));
      if (off <= LOCK_RIBBON) first = Math.min(first, part.raw + off / RIBBON_FALL);
    }
    return first;
  };
}

function length(dx: number, dy: number): number {
  return Math.sqrt(dx * dx + dy * dy);
}

export function makeSettlement(input: LandContext & { arterials: readonly RawRoad[]; sited?: readonly TownLock[] }): Settlement {
  const { recipe, ground, frame, claims } = input;
  const { seed } = recipe;
  const { bounds } = ground;
  const cols = Math.round((bounds.x1 - bounds.x0) / STEP) + 1;
  const rows = Math.round((bounds.y1 - bounds.y0) / STEP) + 1;
  const size = cols * rows;
  const xOf = (c: number) => bounds.x0 + c * STEP;
  const yOf = (r: number) => bounds.y0 + r * STEP;

  function read(values: ArrayLike<number>, x: number, y: number): number {
    const gx = clamp((x - bounds.x0) / STEP, 0, cols - 1);
    const gy = clamp((y - bounds.y0) / STEP, 0, rows - 1);
    const c = Math.min(cols - 2, Math.floor(gx));
    const r = Math.min(rows - 2, Math.floor(gy));
    const fx = gx - c;
    const at = r * cols + c;
    const north = lerp(values[at], values[at + 1], fx);
    const south = lerp(values[at + cols], values[at + cols + 1], fx);
    return lerp(north, south, gy - r);
  }

  // How steep each node is. Lowland, the default, is never asked: its slopes stop nothing.
  const form = recipe.land?.form;
  const slope = new Float64Array(size);
  if (form === "hills" || form === "mountains") {
    const height = new Float64Array(size);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) height[r * cols + c] = ground.height(xOf(c), yOf(r));
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const west = Math.max(0, c - 1);
        const east = Math.min(cols - 1, c + 1);
        const north = Math.max(0, r - 1);
        const south = Math.min(rows - 1, r + 1);
        slope[r * cols + c] = length(
          (height[r * cols + east] - height[r * cols + west]) / ((east - west) * STEP),
          (height[south * cols + c] - height[north * cols + c]) / ((south - north) * STEP),
        );
      }
    }
  }

  const buildable = new Uint8Array(size);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = xOf(c);
      const y = yOf(r);
      const free =
        slope[r * cols + c] <= STEEP &&
        ground.waterGap(x, y) >= DRY_GAP &&
        ground.clear(x, y) <= CLEARED &&
        !ground.brushedForest(x, y) &&
        claims.reserves.every((o) => length(x - o.x, y - o.y) >= o.r);
      buildable[r * cols + c] = free ? 1 : 0;
    }
  }
  // The slope is asked again between the nodes: beside a cliff, half the nodes round a point can be buildable.
  const canBuild = (x: number, y: number) => read(buildable, x, y) >= 0.5 && read(slope, x, y) <= STEEP;

  const inSheet = (x: number, y: number) =>
    x >= bounds.x0 + SHEET_MARGIN &&
    x <= bounds.x1 - SHEET_MARGIN &&
    y >= bounds.y0 + SHEET_MARGIN &&
    y <= bounds.y1 - SHEET_MARGIN;

  const great = input.arterials.filter((road) => road.kind === "arterial").sort((a, b) => (a.id < b.id ? -1 : 1));

  const nuclei = nucleiAlong(great);

  /** Small centres: in each band of sBase along each great road, by chance, one. */
  function nucleiAlong(roads: readonly RawRoad[]): Nucleus[] {
    const out: Nucleus[] = [];
    for (const road of roads) {
      const s = road.points.map(([x, y]) => frame.sBase(x, y));
      /** Where the road first climbs past sBase `value`, going out. */
      const crossing = (value: number): Point | null => {
        for (let i = 0; i + 1 < road.points.length; i++) {
          if (!(s[i] < value && s[i + 1] >= value)) continue;
          const t = (value - s[i]) / (s[i + 1] - s[i]);
          const [a, b] = [road.points[i], road.points[i + 1]];
          return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        }
        return null;
      };
      for (let k = 0; BAND_START + k * BAND < FAR_END; k++) {
        const low = BAND_START + k * BAND;
        const high = Math.min(FAR_END, low + BAND);
        const middle = crossing((low + high) / 2);
        if (!middle) continue;
        const qx = quantise(middle[0]);
        const qy = quantise(middle[1]);
        if (rand01(seed, NUCLEUS, qx, qy) >= NUCLEUS_CHANCE) continue;
        const at = crossing(randRange(seed, NUCLEUS, qx, qy, low, high, 1)) ?? middle;
        if (!inSheet(at[0], at[1])) continue;
        out.push({
          x: at[0],
          y: at[1],
          raw: frame.sBase(at[0], at[1]) - randRange(seed, NUCLEUS, qx, qy, 0.1, 0.22, 2),
          radius: randRange(seed, NUCLEUS, qx, qy, 90, 150, 3),
          road: road.id,
        });
      }
    }
    return out.sort((a, b) => a.x - b.x || a.y - b.y || (a.road < b.road ? -1 : a.road > b.road ? 1 : 0));
  }

  // Metres from each node to the nearest great road, and the sBase of the road there.
  const toRoad = new Float64Array(size).fill(Infinity);
  const foot = new Float64Array(size);
  for (const road of great) {
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [ax, ay] = road.points[i];
      const [bx, by] = road.points[i + 1];
      const count = Math.max(1, Math.ceil(length(bx - ax, by - ay) / ROAD_SAMPLE));
      for (let k = 0; k <= count; k++) {
        const x = ax + ((bx - ax) * k) / count;
        const y = ay + ((by - ay) * k) / count;
        const c = clamp(Math.round((x - bounds.x0) / STEP), 0, cols - 1);
        const r = clamp(Math.round((y - bounds.y0) / STEP), 0, rows - 1);
        const at = r * cols + c;
        const d = length(x - xOf(c), y - yOf(r));
        if (d >= toRoad[at]) continue;
        toRoad[at] = d;
        foot[at] = frame.sBase(x, y);
      }
    }
  }
  const diagonal = STEP * Math.sqrt(2);
  const spread = (at: number, from: number, step: number) => {
    if (!(toRoad[from] + step < toRoad[at])) return;
    toRoad[at] = toRoad[from] + step;
    foot[at] = foot[from];
  };
  // Two passes: from the north-west, then from the south-east.
  for (const way of [1, -1]) {
    for (let j = 0; j < rows; j++) {
      const r = way === 1 ? j : rows - 1 - j;
      for (let i = 0; i < cols; i++) {
        const c = way === 1 ? i : cols - 1 - i;
        const at = r * cols + c;
        if (i > 0) spread(at, at - way, STEP);
        if (j === 0) continue;
        const back = at - way * cols;
        spread(at, back, STEP);
        if (i > 0) spread(at, back - way, diagonal);
        if (i < cols - 1) spread(at, back + way, diagonal);
      }
    }
  }

  /** The arrival time beyond the middle. */
  const outer = new Float64Array(size);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const at = r * cols + c;
      const x = xOf(c);
      const y = yOf(r);
      let first = NEVER_RAW;
      const mass = frame.sAt(x, y) + MASS_LAG;
      if (mass <= MASS_END) first = mass;
      if (frame.sBase(x, y) <= FAR_END && inSheet(x, y)) {
        const ribbon = foot[at] - RIBBON_LEAD + toRoad[at] / RIBBON_FALL;
        if (toRoad[at] < Infinity) first = Math.min(first, ribbon);
        for (const n of nuclei) {
          const d = length(x - n.x, y - n.y);
          if (d > n.radius) continue;
          first = Math.min(first, n.raw + d / NUCLEUS_FALL);
        }
      }
      const delay = SLOPE_DELAY * clamp((slope[at] - SLOPING) / (LATEST_SLOPE - SLOPING), 0, 1);
      outer[at] = first <= FAR_END ? first + delay : NEVER_RAW;
    }
  }

  function townRaw(x: number, y: number): number {
    const s = frame.sBase(x, y);
    const near = frame.sAt(x, y);
    if (s < BLEND_START) return near;
    const far = read(outer, x, y);
    // Between a node the town reaches and one it never does, anything past the last limit is never.
    if (far > FAR_END + SLOPE_DELAY) return NEVER_RAW;
    return lerp(near, far, smoothstep(BLEND_START, BLEND_END, s));
  }

  // A locked block stands where it stood whatever this town's site: the town is built out to it (locks.ts).
  const held = lockReach({ locks: input.sited ?? [], frame, ground, arterials: input.arterials });
  const raw = held ? (x: number, y: number) => Math.min(townRaw(x, y), held(x, y)) : townRaw;

  const quarters = new Map<string, Quarter>();
  function quarterOf(i: number, j: number): Quarter {
    const key = `${i},${j}`;
    const held = quarters.get(key);
    if (held) return held;
    const site = latticeSite(seed, i, j);
    const outward = smoothstep(0.3, 1.2, frame.sAt(site[0], site[1]));
    /** Half chance, half how far out: tight inside, roomy outside. */
    const mix = (k: number, out: number) => (rand01(seed, QUARTER, i, j, k) + out) / 2;
    const quarter: Quarter = {
      grain: lerp(0.75, 1.6, mix(0, outward)),
      plot: lerp(0.72, 1.32, mix(1, outward)),
      gap: lerp(0.65, 1.4, mix(2, outward)),
      open: lerp(0, 0.18, mix(3, outward)),
      bend: lerp(0.6, 1.8, mix(4, 1 - outward)),
    };
    quarters.set(key, quarter);
    return quarter;
  }

  /** The quarter of the nearest lattice site, so quarters meet where wards do. */
  function quarter(x: number, y: number): Quarter {
    const ci = Math.round(x / LATTICE_SPACING);
    const cj = Math.round(y / LATTICE_SPACING);
    let best = [ci, cj];
    let least = Infinity;
    for (let i = ci - 2; i <= ci + 2; i++) {
      for (let j = cj - 2; j <= cj + 2; j++) {
        const [sx, sy] = latticeSite(seed, i, j);
        const d = (x - sx) * (x - sx) + (y - sy) * (y - sy);
        if (d < least) {
          least = d;
          best = [i, j];
        }
      }
    }
    return quarterOf(best[0], best[1]);
  }

  const openPlaces = makeOpenPlaces({ seed, bounds, raw, canBuild, landmarks: claims.landmarks });
  const open = openIndex(openPlaces);

  // Worked out on first asking: it walks every node.
  let cumulative: number[] | null = null;
  function tally(): number[] {
    const bins: number[] = Array.from({ length: Math.ceil((FAR_END + SLOPE_DELAY) / BIN) + 1 }, () => 0);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!buildable[r * cols + c]) continue;
        const x = xOf(c);
        const y = yOf(r);
        const reached = raw(x, y);
        if (reached >= NEVER_RAW || open(x, y)) continue;
        const perMetre = DENSITY.find(([upTo]) => reached < upTo);
        if (!perMetre) continue;
        const q = quarter(x, y);
        const k = Math.min(bins.length - 1, Math.floor(reached / BIN));
        bins[k] += (STEP * STEP * perMetre[1]) / ((q.plot * (1 + q.gap)) / 2);
      }
    }
    let sum = 0;
    return [0, ...bins.map((count) => (sum += count))];
  }

  function dwellingsBy(time: number): number {
    cumulative ??= tally();
    const at = clamp(time / BIN, 0, cumulative.length - 1);
    const k = Math.min(cumulative.length - 2, Math.floor(at));
    return lerp(cumulative[k], cumulative[k + 1], at - k);
  }

  return { canBuild, raw, quarter, open, nuclei, openPlaces, dwellingsBy };
}
