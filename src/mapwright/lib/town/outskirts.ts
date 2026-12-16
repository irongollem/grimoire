/*
 * The country round a town (#1456): a warped patchwork of strip fields, woods and lone trees, orchard trees in
 * the crofts, and hachures on the slopes. Fields and trees give way as the town reaches them.
 */
import { rand01, stage, type StageKey } from "@/mapwright/lib/hash";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { clamp, lerp, quantise, type Tuning } from "@/mapwright/lib/town/params";
import { createSegmentIndex } from "@/mapwright/lib/town/spatial";
import type { Claims, Frame, Ground, RawBuilding, RawLot, RawRoad, ToBorn } from "@/mapwright/lib/town/stageTypes";
import { valueNoise2 } from "@/mapwright/lib/town/valueNoise";
import { direction } from "@/mapwright/lib/trig";
import { NEVER, type Field, type Hedge } from "@/mapwright/public/town";
import type { Point, Seed } from "@/mapwright/public/types";

/** Raw time where the streets give out. */
const BUILT_RAW = 1.1;
const FIELD_ANGLE = stage("town.outskirts.fieldAngle");
const FIELD_PAIR = stage("town.outskirts.fieldPair");
const FIELD_FALLOW = stage("town.outskirts.fieldFallow");
const FIELD_FADE = stage("town.outskirts.fieldFade");
const FIELD_ALONG = stage("town.outskirts.fieldAlong");
const FIELD_STRIPS = stage("town.outskirts.fieldStrips");
const FIELD_SHADE = stage("town.outskirts.fieldShade");
const WARP_X = stage("town.outskirts.warpX");
const WARP_Y = stage("town.outskirts.warpY");
const FINE_X = stage("town.outskirts.fineX");
const FINE_Y = stage("town.outskirts.fineY");
const TREE_X = stage("town.outskirts.treeX");
const TREE_Y = stage("town.outskirts.treeY");
const TREE_WOOD = stage("town.outskirts.treeWood");
const TREE_LONE = stage("town.outskirts.treeLone");
const TREE_SIZE = stage("town.outskirts.treeSize");
const TREE_SPREAD = stage("town.outskirts.treeSpread");
const CROFT = stage("town.outskirts.croft");
const RELIEF_X = stage("town.outskirts.reliefX");
const RELIEF_Y = stage("town.outskirts.reliefY");

/** Above this the brush says nothing stands here. */
const CLEARED = 0.5;

const FIELD_CELL = 78;
/** Bare baulk round a field, as a share of its cell. */
const FIELD_MARGIN = 0.07;
const STRIP = 5.6;
/** Points along each side of a field, so a warped side bends. */
const SIDE = 6;

const TREE_CELL = 8;
const TREE_JITTER = 9;
const ROAD_GAP = 7;
const TREE_GAP = 6;

const RELIEF_CELL = 15;
const RELIEF_PROBE = 12;
const RELIEF_SLOPE = 0.03;

interface Input {
  seed: Seed;
  tuning: Tuning;
  ground: Ground;
  frame: Frame;
  claims: Claims;
  roads: readonly RawRoad[];
  buildings: readonly RawBuilding[];
  lots: readonly RawLot[];
  toBorn: ToBorn;
}

/** To a tenth of a metre; adding 0 turns -0 into 0, which JSON would not keep. */
const tenth = (value: number): number => Math.round(value * 10) / 10 + 0;

const isWood = (ground: Ground, frame: Frame, x: number, y: number): boolean =>
  ground.cover(x, y) > 0.5 && frame.sBase(x, y) > 1.2 && ground.waterGap(x, y) > 12;

function inReserve(claims: Claims, x: number, y: number, margin: number): boolean {
  return claims.reserves.some((r) => (x - r.x) * (x - r.x) + (y - r.y) * (y - r.y) < (r.r + margin) * (r.r + margin));
}

/** Whether a reserve, grown by `margin`, touches the ground inside the ring, however small it is. */
function ringMeetsReserve(claims: Claims, ring: readonly Point[], margin: number): boolean {
  return claims.reserves.some(
    (r) =>
      pointInRing(ring, r.x, r.y) ||
      ring.some((a, i) => nearestOnSegment(a, ring[(i + 1) % ring.length], r.x, r.y).distance < r.r + margin),
  );
}

function makeFields(input: Input): { fields: Field[]; hedges: Hedge[] } {
  const { seed, ground, frame, claims, toBorn } = input;
  const { bounds } = ground;
  const [cos, sin] = direction(rand01(seed, FIELD_ANGLE, 0, 0) * Math.PI);

  const noise = (st: StageKey, x: number, y: number, wave: number, reach: number) =>
    (valueNoise2(seed, st, x / wave, y / wave) - 0.5) * reach;
  /** Cell coordinates to metres: turned, then bent. Neighbours ask for the same corners, so they stay joined. */
  function warp(u: number, v: number): Point {
    const x = (u * cos - v * sin) * FIELD_CELL;
    const y = (u * sin + v * cos) * FIELD_CELL;
    return [
      x + noise(WARP_X, x, y, 310, 170) + noise(FINE_X, x, y, 95, 34) + 0,
      y + noise(WARP_Y, x, y, 310, 170) + noise(FINE_Y, x, y, 95, 34) + 0,
    ];
  }
  const line = (a: Point, b: Point): Point[] =>
    Array.from({ length: SIDE + 1 }, (_, e) => warp(lerp(a[0], b[0], e / SIDE), lerp(a[1], b[1], e / SIDE)));

  // The turned lattice has to reach the farthest corner of the sheet.
  const far = Math.max(Math.abs(bounds.x0), Math.abs(bounds.x1));
  const tall = Math.max(Math.abs(bounds.y0), Math.abs(bounds.y1));
  const span = Math.ceil(Math.sqrt(far * far + tall * tall) / FIELD_CELL) + 2;

  const fields: Field[] = [];
  const hedges: Hedge[] = [];
  for (let gi = -span; gi <= span; gi++) {
    for (let gj = -span; gj <= span; gj++) {
      // Some furlongs are long: two cells merged along one axis, decided once for the pair.
      const even = gi - (((gi % 2) + 2) % 2);
      const paired = rand01(seed, FIELD_PAIR, even, gj) < 0.38;
      if (paired && gi !== even) continue;
      const u1 = gi + (paired ? 2 : 1);
      const [cx, cy] = warp((gi + u1) / 2, gj + 0.5);
      if (cx < bounds.x0 - 30 || cx > bounds.x1 + 30 || cy < bounds.y0 - 30 || cy > bounds.y1 + 30) continue;
      const s = frame.sBase(cx, cy);
      if (s > 3 || rand01(seed, FIELD_FALLOW, gi, gj) < 0.14) continue;
      if (rand01(seed, FIELD_FADE, gi, gj) < (s - 1.9) * 0.6) continue;
      const born = clamp(0.36 * s - 0.32, 0, 1);
      const reached = Math.max(0, frame.sAt(cx, cy) - 0.1);
      // The fields past the last streets are still tilled round the finished town; only farms stand in them.
      const gone = reached > BUILT_RAW ? NEVER : toBorn(reached);
      if (gone <= born) continue;

      const a = gi + FIELD_MARGIN;
      const b = u1 - FIELD_MARGIN;
      const top = gj + FIELD_MARGIN;
      const bottom = gj + 1 - FIELD_MARGIN;
      const ring = [
        ...line([a, top], [b, top]),
        ...line([b, top], [b, bottom]).slice(1),
        ...line([b, bottom], [a, bottom]).slice(1),
        ...line([a, bottom], [a, top]).slice(1, -1),
      ];
      // The outline catches a river passing through; the middle catches what lies wholly inside.
      const samples: Point[] = [...ring, [cx, cy]];
      if (
        samples.some(([x, y]) => ground.waterGap(x, y) < 14 || ground.clear(x, y) > CLEARED || isWood(ground, frame, x, y)) ||
        ringMeetsReserve(claims, ring, 8)
      ) {
        continue;
      }

      const alongU = paired || rand01(seed, FIELD_ALONG, gi, gj) < 0.5;
      const across = alongU ? FIELD_CELL : (u1 - gi) * FIELD_CELL;
      const count = Math.round((across * (1 - 2 * FIELD_MARGIN)) / STRIP);
      const every = Math.round(count / (2 + Math.floor(rand01(seed, FIELD_STRIPS, gi, gj) * 3)));
      const strips: Point[][] = [];
      for (let li = 1; li < count; li++) {
        const f = FIELD_MARGIN + ((1 - 2 * FIELD_MARGIN) * li) / count;
        const strip = alongU
          ? line([a + 0.02, gj + f], [b - 0.02, gj + f])
          : line([lerp(gi, u1, f), top + 0.02], [lerp(gi, u1, f), bottom - 0.02]);
        strips.push(strip);
        if (li % every === 0) hedges.push({ born, gone, points: strip });
      }
      fields.push({ born, gone, ring, strips, shade: rand01(seed, FIELD_SHADE, gi, gj) });
    }
  }
  return { fields, hedges };
}

type Tree = [x: number, y: number, radius: number, born: number, gone: number];

function makeTrees(input: Input): number[] {
  const { seed, tuning, ground, frame, claims, roads, lots, toBorn } = input;
  const { bounds } = ground;
  const { plaza } = claims;
  const [cos, sin] = direction(plaza.angle);
  const index = createSegmentIndex();
  for (const road of roads) index.add(road);

  function taken(x: number, y: number): boolean {
    const dx = x - plaza.x;
    const dy = y - plaza.y;
    if (
      Math.abs(dx * cos + dy * sin) < plaza.halfWidth + TREE_GAP &&
      Math.abs(dy * cos - dx * sin) < plaza.halfDepth + TREE_GAP
    ) {
      return true;
    }
    if (inReserve(claims, x, y, TREE_GAP)) return true;
    return index
      .near(x, y, ROAD_GAP)
      .some(({ road, i }) => nearestOnSegment(road.points[i], road.points[i + 1], x, y).distance < ROAD_GAP);
  }

  const trees: Tree[] = [];
  const plant = (x: number, y: number, radius: number, born: number, gone: number) => {
    if (gone > born) trees.push([tenth(x), tenth(y), tenth(radius), born, gone]);
  };

  const green = 0.5 + tuning.greenery;
  for (let ix = Math.ceil(bounds.x0 / TREE_CELL); ix <= bounds.x1 / TREE_CELL; ix++) {
    for (let iy = Math.ceil(bounds.y0 / TREE_CELL); iy <= bounds.y1 / TREE_CELL; iy++) {
      const x = ix * TREE_CELL + TREE_JITTER * rand01(seed, TREE_X, ix, iy);
      const y = iy * TREE_CELL + TREE_JITTER * rand01(seed, TREE_Y, ix, iy);
      const wood = rand01(seed, TREE_WOOD, ix, iy) < 0.8 && isWood(ground, frame, x, y);
      if (!wood) {
        // The roll against the densest rate first: it spares asking the ground about nearly every node.
        const roll = rand01(seed, TREE_LONE, ix, iy);
        if (roll >= 0.03 * green) continue;
        if (roll >= (frame.sBase(x, y) < 0.5 ? 0.03 : 0.012) * green || ground.waterGap(x, y) <= 4) continue;
      }
      if (ground.clear(x, y) > CLEARED || taken(x, y)) continue;
      const size = rand01(seed, TREE_SIZE, ix, iy, 0) * rand01(seed, TREE_SIZE, ix, iy, 1);
      const radius = 2.6 + 3.6 * size + (wood ? 1 : 1.4);
      plant(x, y, radius, 0, wood ? NEVER : toBorn(frame.sAt(x, y) + 0.15));
    }
  }

  for (const { garden, born: raw } of lots) {
    if (!garden) continue;
    const { ring } = garden;
    const [cx, cy] = ringCentroid(ring);
    const kx = quantise(cx);
    const ky = quantise(cy);
    if (rand01(seed, CROFT, kx, ky) > 0.42) continue;
    const born = toBorn(raw);
    const deep = ring.some(([x, y], i) => {
      const [nx, ny] = ring[(i + 1) % ring.length];
      return (nx - x) * (nx - x) + (ny - y) * (ny - y) > 16 * 16;
    });
    for (let n = 0; n < (deep ? 3 : 2); n++) {
      // A point in the triangle of the middle and one side, pulled in from the hedge.
      const side = Math.floor(rand01(seed, TREE_SPREAD, kx, ky, 4 * n) * ring.length);
      let u = rand01(seed, TREE_SPREAD, kx, ky, 4 * n + 1);
      let v = rand01(seed, TREE_SPREAD, kx, ky, 4 * n + 2);
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      const [ax, ay] = ring[side];
      const [bx, by] = ring[(side + 1) % ring.length];
      const x = cx + ((ax - cx) * u + (bx - cx) * v) * 0.8;
      const y = cy + ((ay - cy) * u + (by - cy) * v) * 0.8;
      if (!taken(x, y)) plant(x, y, 2 + 1.1 * rand01(seed, TREE_SPREAD, kx, ky, 4 * n + 3), born, NEVER);
    }
  }

  trees.sort((a, b) => a[1] - b[1] || a[0] - b[0] || a[2] - b[2] || a[3] - b[3] || a[4] - b[4]);
  return trees.flat();
}

/** A short downhill stroke wherever the ground falls away. */
function makeRelief({ seed, ground }: Input): number[] {
  const { bounds } = ground;
  const relief: number[] = [];
  for (let ix = Math.ceil(bounds.x0 / RELIEF_CELL); ix * RELIEF_CELL < bounds.x1; ix++) {
    for (let iy = Math.ceil(bounds.y0 / RELIEF_CELL); iy * RELIEF_CELL < bounds.y1; iy++) {
      const x = (ix + rand01(seed, RELIEF_X, ix, iy)) * RELIEF_CELL;
      const y = (iy + rand01(seed, RELIEF_Y, ix, iy)) * RELIEF_CELL;
      const gx = (ground.height(x + RELIEF_PROBE, y) - ground.height(x - RELIEF_PROBE, y)) / (2 * RELIEF_PROBE);
      const gy = (ground.height(x, y + RELIEF_PROBE) - ground.height(x, y - RELIEF_PROBE)) / (2 * RELIEF_PROBE);
      const slope = Math.sqrt(gx * gx + gy * gy);
      if (!(slope > RELIEF_SLOPE) || ground.waterGap(x, y) < 5) continue;
      const length = Math.min(13, 4 + (slope - RELIEF_SLOPE) * 320);
      relief.push(tenth(x), tenth(y), tenth(x - (gx / slope) * length), tenth(y - (gy / slope) * length));
    }
  }
  return relief;
}

export function makeOutskirts(input: Input): {
  fields: Field[];
  hedges: Hedge[];
  trees: number[];
  relief: number[];
} {
  return { ...makeFields(input), trees: makeTrees(input), relief: makeRelief(input) };
}
