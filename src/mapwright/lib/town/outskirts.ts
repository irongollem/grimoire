/*
 * The country round a town (#1456): a warped patchwork of strip fields, woods and lone trees, orchard trees in
 * the crofts, and hachures on the slopes. Fields and trees give way as the town reaches them, and always before a
 * house stands on them. A brushed forest is woodland wherever it is.
 */
import { rand01, stage, type StageKey } from "@/mapwright/lib/hash";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { pointInRing, ringCentroid, segmentHit } from "@/mapwright/lib/town/geom";
import { clamp, lerp, quantise, type Tuning, wallEdge } from "@/mapwright/lib/town/params";
import { NEVER_RAW } from "@/mapwright/lib/town/settlement";
import { createSegmentIndex } from "@/mapwright/lib/town/spatial";
import type {
  Claims,
  Frame,
  Ground,
  RawBuilding,
  RawLot,
  RawRoad,
  Settlement,
  ToBorn,
} from "@/mapwright/lib/town/stageTypes";
import { valueNoise2 } from "@/mapwright/lib/town/valueNoise";
import { direction } from "@/mapwright/lib/trig";
import { NEVER, TREE_KINDS, type Building, type Field, type Hedge, type Lot, type TreeKind } from "@/mapwright/public/town";
import type { Point, Seed } from "@/mapwright/public/types";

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
  /** When the town arrives anywhere, suburbs and small centres included. */
  settlement: Pick<Settlement, "raw">;
  claims: Claims;
  roads: readonly RawRoad[];
  buildings: readonly RawBuilding[];
  lots: readonly RawLot[];
  /** Locked houses and their lots, already on the born clock: a field never covers one. */
  kept: { buildings: readonly Building[]; lots: readonly Lot[] };
  toBorn: ToBorn;
}

/** To a tenth of a metre; adding 0 turns -0 into 0, which JSON would not keep. */
const tenth = (value: number): number => Math.round(value * 10) / 10 + 0;

/**
 * The land's own woods grow only where the town never comes; the DM's brush does not ask where it is, only that
 * it is dry.
 */
const isWood = ({ ground, frame, settlement }: Input, from: number, x: number, y: number): boolean =>
  ground.brushedForest(x, y)
    ? ground.waterGap(x, y) > 4
    : ground.cover(x, y) > 0.5 &&
      frame.sBase(x, y) > from &&
      ground.waterGap(x, y) > 12 &&
      settlement.raw(x, y) >= NEVER_RAW;

/** Where the land's own woods begin, raw time: the canvas has them from about 1.2, and never inside the outermost wall. */
const WOOD_RAW = 1.2;
/** A wall is smoothed and jittered off its contour; woods start this far past it so none strays inside. */
const WOOD_BEYOND_WALL = 0.05;

function woodFrom(tuning: Tuning): number {
  const born = tuning.wallBorn[2];
  return born === null ? WOOD_RAW : Math.max(WOOD_RAW, wallEdge(2, born) + WOOD_BEYOND_WALL);
}

/** Ground a house or its plot takes, from the moment `born`. */
interface Footprint {
  ring: readonly Point[];
  born: number;
}

const FOOT_CELL = 32;

/** Footprints bucketed by the cells their bounding boxes cross. */
function fileFootprints(footprints: readonly Footprint[]) {
  const cells = new Map<string, Footprint[]>();
  function visit(ring: readonly Point[], at: (key: string) => void) {
    const xs = ring.map(([x]) => Math.floor(x / FOOT_CELL));
    const ys = ring.map(([, y]) => Math.floor(y / FOOT_CELL));
    for (let ix = Math.min(...xs); ix <= Math.max(...xs); ix++) {
      for (let iy = Math.min(...ys); iy <= Math.max(...ys); iy++) at(`${ix},${iy}`);
    }
  }
  for (const footprint of footprints) {
    visit(footprint.ring, (key) => {
      const held = cells.get(key);
      if (held) held.push(footprint);
      else cells.set(key, [footprint]);
    });
  }
  /** When the first footprint touching the ring (or the lone point) is born; NEVER when none does. */
  return function firstBorn(ring: readonly Point[]): number {
    let first: number = NEVER;
    visit(ring, (key) => {
      for (const other of cells.get(key) ?? []) {
        if (other.born < first && overlaps(ring, other.ring)) first = other.born;
      }
    });
    return first;
  };
}

function overlaps(a: readonly Point[], b: readonly Point[]): boolean {
  return (
    a.some(([x, y]) => pointInRing(b, x, y)) ||
    b.some(([x, y]) => pointInRing(a, x, y)) ||
    a.some((p, i) => b.some((r, j) => segmentHit(p, a[(i + 1) % a.length], r, b[(j + 1) % b.length]) !== null))
  );
}

/** The houses' parts, born no later than generate.ts dates them (a tie in raw time can only make it earlier). */
function houseFootprints({ buildings, toBorn }: Input): Footprint[] {
  return buildings.flatMap((building) => {
    const born = toBorn(building.born);
    return building.parts.map((part, i) => ({
      ring: part.ring,
      born: i === 0 ? born : Math.max(born, toBorn(part.born)),
    }));
  });
}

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

function makeFields(input: Input, houses: readonly Footprint[]): { fields: Field[]; hedges: Hedge[] } {
  const { seed, ground, frame, settlement, claims, toBorn } = input;
  const woods = woodFrom(input.tuning);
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

  const plots = input.lots.map((lot) => ({ ring: lot.ring, born: input.toBorn(lot.born) }));
  const kept = [
    ...input.kept.buildings.flatMap((b) => b.parts.map((part) => ({ ring: part.ring, born: part.born }))),
    ...input.kept.lots.map((lot) => ({ ring: lot.ring, born: lot.born })),
  ];
  const firstBuilt = fileFootprints([...houses, ...plots, ...kept]);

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
      const arrives = settlement.raw(cx, cy);
      // The fields the town never reaches are still tilled round the finished town; only farms stand in them.
      const tilledUntil = arrives >= NEVER_RAW ? NEVER : toBorn(Math.max(0, arrives - 0.1));
      if (tilledUntil <= born) continue;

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
        samples.some(([x, y]) => ground.waterGap(x, y) < 14 || ground.clear(x, y) > CLEARED || isWood(input, woods, x, y)) ||
        ringMeetsReserve(claims, ring, 8)
      ) {
        continue;
      }
      // A field goes before the first plot or house anywhere in it, wherever its middle is.
      const gone = Math.min(tilledUntil, firstBuilt(ring));
      if (gone <= born) continue;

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
      }
      // A small brushed forest can sit wholly inside the outline, so the strips are asked too.
      if (strips.some((strip) => strip.some(([x, y]) => ground.brushedForest(x, y)))) continue;
      // A cliff's face is bare rock: a face narrower than the field lies between the ring's samples, but not the strips'.
      if (strips.some((strip) => strip.some(([x, y], k) => ground.cliff(x, y) || (k > 0 && ground.cliff((x + strip[k - 1][0]) / 2, (y + strip[k - 1][1]) / 2))))) continue;
      for (let li = every; li < count; li += every) hedges.push({ born, gone, points: strips[li - 1] });
      fields.push({ born, gone, ring, strips, shade: rand01(seed, FIELD_SHADE, gi, gj) });
    }
  }
  return { fields, hedges };
}

type Tree = [x: number, y: number, radius: number, born: number, gone: number, kind: number];

function makeTrees(input: Input, houses: readonly Footprint[]): number[] {
  const { seed, tuning, ground, frame, settlement, claims, roads, lots, toBorn } = input;
  const woods = woodFrom(tuning);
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
  const firstBuilt = fileFootprints(houses);
  /** Every tree is felled before a house stands on its spot. */
  const plant = (x: number, y: number, radius: number, born: number, gone: number, kind: TreeKind) => {
    const at: Point = [tenth(x), tenth(y)];
    const felled = Math.min(gone, firstBuilt([at]));
    if (felled > born) trees.push([...at, tenth(radius), born, felled, TREE_KINDS.indexOf(kind)]);
  };

  const green = 0.5 + tuning.greenery;
  for (let ix = Math.ceil(bounds.x0 / TREE_CELL); ix <= bounds.x1 / TREE_CELL; ix++) {
    for (let iy = Math.ceil(bounds.y0 / TREE_CELL); iy <= bounds.y1 / TREE_CELL; iy++) {
      const x = ix * TREE_CELL + TREE_JITTER * rand01(seed, TREE_X, ix, iy);
      const y = iy * TREE_CELL + TREE_JITTER * rand01(seed, TREE_Y, ix, iy);
      // A brushed forest is planted at every node; the land's own woods leave one in five open.
      const open = rand01(seed, TREE_WOOD, ix, iy) >= 0.8 && !ground.brushedForest(x, y);
      const wood = !open && isWood(input, woods, x, y);
      if (!wood) {
        // The roll against the densest rate first: it spares asking the ground about nearly every node.
        const roll = rand01(seed, TREE_LONE, ix, iy);
        if (roll >= 0.03 * green) continue;
        if (roll >= (frame.sBase(x, y) < 0.5 ? 0.03 : 0.012) * green || ground.waterGap(x, y) <= 4) continue;
      }
      if (ground.clear(x, y) > CLEARED || taken(x, y)) continue;
      const size = rand01(seed, TREE_SIZE, ix, iy, 0) * rand01(seed, TREE_SIZE, ix, iy, 1);
      const radius = 2.6 + 3.6 * size + (wood ? 1 : 1.4);
      plant(x, y, radius, 0, wood ? NEVER : toBorn(settlement.raw(x, y) + 0.15), wood ? "wood" : "lone");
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
      if (!taken(x, y)) plant(x, y, 2 + 1.1 * rand01(seed, TREE_SPREAD, kx, ky, 4 * n + 3), born, NEVER, "orchard");
    }
  }

  trees.sort((a, b) => a[1] - b[1] || a[0] - b[0] || a[2] - b[2] || a[3] - b[3] || a[4] - b[4] || a[5] - b[5]);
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
  const houses = houseFootprints(input);
  return { ...makeFields(input, houses), trees: makeTrees(input, houses), relief: makeRelief(input) };
}
