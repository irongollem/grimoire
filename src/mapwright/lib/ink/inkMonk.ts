/*
 * The monk's standing town (#1456): houses, landmarks, wall towers, gatehouses and trees, all in one painter's
 * pass sorted by the foot. Each thing lifts its footprint off the ink before it is drawn, so what stands in
 * front hides what stands behind. From a wide view only the elders of each neighbourhood stand (monkSelect),
 * larger, so the streets between them stay readable.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { FAR_EDGE_SHARE, FAR_HEART_SHARE, isFar, treeKindOf } from "@/mapwright/lib/ink/inkRoofs";
import { inkWall, wallStyleOf } from "@/mapwright/lib/ink/inkWalls";
import { TREE_STRIDE } from "@/mapwright/lib/ink/townIndex";
import { houseCentre, MONK_RADIUS, monkLevel, selectElders, thin, type MonkLevel } from "@/mapwright/lib/ink/monkSelect";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { Box, DrawInput, OpSink, PenStroke, Sheet, Weight } from "@/mapwright/lib/ink/types";
import {
  gatehouseStanding,
  houseBox,
  houseStanding,
  towerStanding,
  treeStanding,
  type HouseKind,
  type HouseSpec,
  type Kit,
  type Standing,
  type TreeMode,
} from "@/mapwright/lib/ink/standing";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { pointInRing, ringArea, ringCentroid } from "@/mapwright/lib/town/geom";
import { clamp, quantise } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
import type { Building, Landmark, Lot, TownModel, Wall } from "@/mapwright/public/town";
import { ROAD_WIDTHS } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const HOUSE = stage("ink.monk.house");
const FAR = stage("ink.tree.far");

/** Metres kept between a glyph and the edge of a road's fill. */
const ROAD_MARGIN = 0.6;
const SLIDE_STEP = 0.75;
/** How a glyph that will not clear the street is made smaller, one step at a time. */
const SHRINKS = [0.85, 0.9];
/** Probes across a glyph's box for a street under it. */
const PROBES_X = 7;
const PROBES_Y = 5;
/** How far out, in crown radii, to look for an open side of a wood. */
const PROBE = 1.7;
/** Below this many units a tree has no crown to speak of. */
const CROWN = 1.6;
const CELL = 24;

interface Streets {
  /** Whether a point (metres) is within the fill of a road, and a margin. */
  covers(x: number, y: number): boolean;
}

const STREET_CELL = 32;

/** Every standing stretch of road filed by place, so a glyph only meets the roads near it. */
function streetsOf(town: TownModel, t: number): Streets {
  interface Piece {
    a: Point;
    b: Point;
    reach: number;
  }
  const cells = new Map<string, Piece[]>();
  const cell = (v: number) => Math.floor(v / STREET_CELL);
  for (const road of town.roads) {
    for (let i = 0; i + 1 < road.points.length; i++) {
      let top = 0;
      for (let c = 0; c < road.since.length; c++) if (road.since[c][i] <= t && road.since[c][i + 1] <= t) top = c;
      const [a, b] = [road.points[i], road.points[i + 1]];
      const piece = { a, b, reach: ROAD_WIDTHS[top] / 2 + ROAD_MARGIN };
      for (let cx = cell(Math.min(a[0], b[0]) - piece.reach); cx <= cell(Math.max(a[0], b[0]) + piece.reach); cx++) {
        for (let cy = cell(Math.min(a[1], b[1]) - piece.reach); cy <= cell(Math.max(a[1], b[1]) + piece.reach); cy++) {
          const key = `${cx},${cy}`;
          const list = cells.get(key);
          if (list) list.push(piece);
          else cells.set(key, [piece]);
        }
      }
    }
  }
  return {
    covers: (x, y) => (cells.get(`${cell(x)},${cell(y)}`) ?? []).some((p) => nearestOnSegment(p.a, p.b, x, y).distance < p.reach),
  };
}

/** Metres of a sheet position. */
function inverse(sheet: Sheet, x: number, y: number): Point {
  return [(x - sheet.width / 2) / sheet.k + sheet.view.cx, (y - sheet.height / 2) / sheet.k + sheet.view.cy];
}

function lotNormal(lot: Lot): { n: Point; depth: number } {
  const [p, q] = lot.frontage;
  const centre = ringCentroid(lot.ring);
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  let nx = -dy / len;
  let ny = dx / len;
  if ((centre[0] - p[0]) * nx + (centre[1] - p[1]) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  let depth = 0;
  for (const [x, y] of lot.ring) depth = Math.max(depth, (x - p[0]) * nx + (y - p[1]) * ny);
  return { n: [nx, ny], depth };
}

function longSideOf(building: Building): { long: number; area: number } {
  const part = building.parts[0];
  const [p, q] = part.ridge;
  const ridge = Math.sqrt((q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]));
  const area = Math.abs(ringArea(part.ring));
  return { long: Math.max(ridge, Math.sqrt(area)), area };
}

interface Placement {
  spec: HouseSpec;
  at: Point;
}

/**
 * The house's own spec, then the glyph slid into its lot when it would stand on its road: first along the
 * lot's inward normal as far as the lot is deep, then smaller, then as it is.
 */
function placeHouse(
  building: Building,
  lot: Lot | undefined,
  streets: Streets,
  level: MonkLevel,
  sheet: Sheet,
  wobble: number,
): Placement {
  const { seed, k } = sheet;
  const centre = houseCentre(building);
  const qx = quantise(centre[0]);
  const qy = quantise(centre[1]);
  const roll = (extra: number) => rand01(seed, HOUSE, qx, qy, extra);
  const { long, area } = longSideOf(building);
  const kind: HouseKind = building.use === "farm" ? "farm" : "house";
  let size =
    level === 0
      ? clamp(long * 1.25 * k * (area < 55 ? 0.85 : area > 110 ? 1.12 : 1), 11, 34)
      : clamp(0.9 * MONK_RADIUS[level] * k, 15, 19);
  const { shade } = building;
  const fit = lot ? lotNormal(lot) : null;
  const specAt = (moved: Point, s: number): HouseSpec => {
    const foot = sheet.ring([moved], wobble);
    return {
      kind,
      x: foot[0],
      y: foot[1] + 0.15 * s,
      size: s,
      side: roll(0) < 0.5 ? 1 : -1,
      key: keyAt(centre[0], centre[1], 1),
      tone: shade,
      roof: kind === "farm" || (building.zone === "outer" && roll(1) < 0.4) ? "straw" : shade > 0.78 ? "stone" : "roof",
      door: roll(2) * 2 - 1,
      chimney: roll(3) < 1 / 7,
    };
  };
  const slid = (shift: number): Point => (fit ? [centre[0] + fit.n[0] * shift, centre[1] + fit.n[1] * shift] : centre);

  const crosses = (shift: number): boolean => {
    const box = houseBox(specAt(slid(shift), size));
    for (let i = 0; i <= PROBES_X; i++) {
      for (let j = 0; j <= PROBES_Y; j++) {
        const m = inverse(sheet, box.x0 + ((box.x1 - box.x0) * i) / PROBES_X, box.y0 + ((box.y1 - box.y0) * j) / PROBES_Y);
        if (streets.covers(m[0], m[1])) return true;
      }
    }
    return false;
  };

  let shift = 0;
  if (fit && crosses(0)) {
    const reach = 0.85 * fit.depth;
    for (let pass = 0; pass < SHRINKS.length + 1; pass++) {
      shift = 0;
      while (shift <= reach && crosses(shift)) shift += SLIDE_STEP;
      if (shift <= reach) break;
      shift = reach;
      if (pass < SHRINKS.length) size *= SHRINKS[pass];
    }
  }
  // Never out of the lot it was built on, whatever the street said.
  while (fit && lot && shift > 0 && !pointInRing(lot.ring, slid(shift)[0], slid(shift)[1])) shift = Math.max(0, shift - SLIDE_STEP);
  return { spec: specAt(slid(shift), size), at: slid(shift) };
}

const LANDMARK_KIND: Record<string, HouseKind | undefined> = { temple: "church", keep: "keep", mill: "mill", hall: "hall", guildhall: "hall" };

function landmarkStanding(landmark: Landmark, sheet: Sheet, out: Standing[]): void {
  const stage0 = landmark.stages[0];
  const kind = LANDMARK_KIND[landmark.kind];
  if (!kind) return;
  const main = stage0.parts[0];
  const centre = ringCentroid(main.ring);
  const [p, q] = main.ridge;
  const long = Math.sqrt((q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]));
  const size = clamp(long * 1.2 * sheet.k, kind === "church" ? 26 : 18, 52);
  const [cos] = direction(landmark.angle);
  const spec: HouseSpec = {
    kind,
    x: sheet.x(centre[0]),
    y: sheet.y(centre[1]) + 0.15 * size,
    size,
    side: cos >= 0 ? 1 : -1,
    key: keyAt(landmark.at[0], landmark.at[1], 2),
    tone: kind === "keep" ? 0.6 : 0.7,
    roof: kind === "keep" ? "stone" : "rubric",
    door: 0,
    chimney: false,
  };
  out.push(houseStanding(spec, `landmark:${landmark.id}`, centre, true));
}

/** Towers stand thinned by the elder rule along their wall, so a wide view does not make a picket fence. */
function towerStandings(owner: string, centres: readonly Point[], level: MonkLevel, sheet: Sheet, out: Standing[]): void {
  const width = clamp(8 * sheet.k, 5, 14);
  for (const [mx, my] of thin(centres, (at) => at, MONK_RADIUS[level] * 0.6)) {
    if (!sheet.visible(mx, my, 20)) continue;
    out.push(towerStanding(`tower:${owner}:${quantise(mx)}_${quantise(my)}`, [mx, my], sheet.x(mx), sheet.y(my), width, keyAt(mx, my, 3)));
  }
}

/** A palisade has neither towers nor gatehouses: its stakes and posts are the ground pass's. */
function wallStandings(wall: Wall, level: MonkLevel, sheet: Sheet, out: Standing[]): void {
  if (wallStyleOf(wall) !== "stone") return;
  towerStandings(wall.id, wall.towers, level, sheet, out);
  const gate = clamp(23 * sheet.k, 15, 44);
  for (const gateAt of wall.gates) {
    const [mx, my] = gateAt.at;
    if (!sheet.visible(mx, my, 30)) continue;
    out.push(gatehouseStanding(`gate:${wall.id}:${quantise(mx)}_${quantise(my)}`, gateAt.at, sheet.x(mx), sheet.y(my), gate, keyAt(mx, my, 4)));
  }
}

function treeStandings(town: TownModel, sheet: Sheet, out: Standing[]): void {
  const { trees } = town.outskirts;
  const near: number[] = [];
  for (let i = 0; i < trees.length; i += TREE_STRIDE) if (sheet.visible(trees[i], trees[i + 1], 12)) near.push(i);
  const cells = new Map<string, number[]>();
  const cellOf = (v: number) => Math.floor(v / CELL);
  for (const i of near) {
    if (treeKindOf(trees[i + 5]) !== "wood") continue;
    const key = `${cellOf(trees[i])},${cellOf(trees[i + 1])}`;
    const list = cells.get(key);
    if (list) list.push(i);
    else cells.set(key, [i]);
  }
  const woodNear = (x: number, y: number, reach: number, except: number): boolean => {
    for (let cx = cellOf(x - reach); cx <= cellOf(x + reach); cx++) {
      for (let cy = cellOf(y - reach); cy <= cellOf(y + reach); cy++) {
        for (const j of cells.get(`${cx},${cy}`) ?? []) {
          if (j === except) continue;
          const dx = trees[j] - x;
          const dy = trees[j + 1] - y;
          if (dx * dx + dy * dy <= reach * reach) return true;
        }
      }
    }
    return false;
  };
  for (const i of near) {
    const [x, y, r] = [trees[i], trees[i + 1], trees[i + 2]];
    const rs = r * sheet.k;
    // A tree of a wood is an edge tree when any side of it is open; lone trees and orchard trees stand alone.
    const kind = treeKindOf(trees[i + 5]);
    let edge = kind !== "wood";
    for (let d = 0; d < 8 && !edge; d++) {
      const [cos, sin] = direction((d * Math.PI) / 4);
      edge = !woodNear(x + cos * PROBE * r, y + sin * PROBE * r, r * 1.1, i);
    }
    if (kind === "wood" && isFar(rs, sheet.k)) {
      // From far off a wood is its wash, a scatter of crowns along its edge and a very few within.
      // Standing crowns carry a trunk and a shadow, so far fewer of them than of a plan's.
      if (rand01(sheet.seed, FAR, quantise(x), quantise(y)) >= (edge ? FAR_EDGE_SHARE : FAR_HEART_SHARE) / 3) continue;
    }
    const mode: TreeMode = rs < CROWN && kind === "lone" ? "speck" : edge || isFar(rs, sheet.k) ? "whole" : "inner";
    out.push(treeStanding(`tree:${quantise(x)}_${quantise(y)}`, [x, y], sheet.x(x), sheet.y(y), rs, keyAt(x, y, 5), mode));
  }
}

function byFoot(a: Standing, b: Standing): number {
  return a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Everything that stands, in the order it is drawn: by its foot, back to front. */
export function standingLayout(input: DrawInput): Standing[] {
  const { town, sheet, t } = input;
  const level = monkLevel(sheet.view.width);
  const elders = selectElders(town.buildings, level, sheet.seed);
  const lots = new Map(town.lots.map((lot) => [lot.id, lot]));
  const streets = streetsOf(town, t);
  const out: Standing[] = [];

  for (const building of town.buildings) {
    if (elders && !elders.has(building.id)) continue;
    const [cx, cy] = houseCentre(building);
    if (!sheet.visible(cx, cy, 25)) continue;
    const lot = lots.get(building.lot);
    const { spec, at } = placeHouse(building, lot, streets, level, sheet, input.hand.wobble);
    out.push(houseStanding(spec, `house:${building.id}`, at));
  }
  for (const landmark of town.landmarks) {
    if (!sheet.visible(landmark.at[0], landmark.at[1], landmark.radius + 20)) continue;
    landmarkStanding(landmark, sheet, out);
    const fence = landmark.stages[0].enclosure;
    if (fence?.kind === "curtain") towerStandings(landmark.id, fence.towers, level, sheet, out);
  }
  for (const wall of town.walls) wallStandings(wall, level, sheet, out);
  treeStandings(town, sheet, out);
  return out.sort(byFoot);
}

/** What lies flat under the standing pass: mounds, enclosures, quays and wells. */
/** The plan of every house that does not stand, as one wash: the mass of a block under the few drawn standing. */
function washUnstanding(input: DrawInput, level: MonkLevel): void {
  const { town, sheet, hand, brush } = input;
  const elders = selectElders(town.buildings, level, sheet.seed);
  if (!elders) return;
  const rings: Float32Array[] = [];
  for (const building of town.buildings) {
    const ring = building.parts[0].ring;
    if (elders.has(building.id) || !sheet.visible(ring[0][0], ring[0][1], 40)) continue;
    rings.push(sheet.ring(ring, hand.wobble));
  }
  if (rings.length) brush.wash(shapeOf(rings, true), { id: "standing-plan", pigment: "roof", strength: 0, key: keyAt(0, 0, 8) });
}

function groundOf(input: DrawInput, sink: OpSink, level: MonkLevel): void {
  const { town, sheet, hand, pen, brush } = input;
  const weight = (w: Weight, key: number, extra: number, more: Partial<PenStroke> = {}): PenStroke => ({
    id: "standing-ground",
    weight: w,
    key: key ^ extra,
    ...more,
  });
  if (level >= 1) {
    for (const block of town.blocks) {
      const [cx, cy] = ringCentroid(block.ring);
      if (!sheet.visible(cx, cy, 40)) continue;
      brush.wash(shapeOf([sheet.ring(block.ring, hand.wobble)], true), { id: "standing-block", pigment: "earth", strength: 0.35, key: keyAt(cx, cy, 6) });
    }
    washUnstanding(input, level);
  }
  for (const landmark of town.landmarks) {
    const stage0 = landmark.stages[0];
    const [mx, my] = landmark.at;
    if (!sheet.visible(mx, my, landmark.radius + 60)) continue;
    const key = keyAt(mx, my, 7);
    if (stage0.mound) {
      const [x, y] = [sheet.x(mx), sheet.y(my)];
      const r = stage0.mound * sheet.k;
      for (let i = 0; i < 52; i++) {
        const [cos, sin] = direction((i * 2 * Math.PI) / 52);
        pen.tick(x + cos * r * 0.55, y + sin * r * 0.55, x + cos * r * 0.98, y + sin * r * 0.98, weight(0, key, 10 + i, { alpha: 0.55 }));
      }
    }
    const fence = stage0.enclosure;
    if (fence) {
      const style = fence.kind === "curtain" ? "stone" : fence.kind;
      inkWall(input, sink, { id: `enclosure:${landmark.id}`, runs: [fence.ring], closed: true, centre: landmark.at }, style);
    }
    if (landmark.kind === "docks" || landmark.kind === "well") {
      for (const part of stage0.parts) {
        const ring = sheet.ring(part.ring, hand.wobble);
        brush.wash(shapeOf([ring], true), { id: "standing-flat", pigment: "stone", strength: 0.4, key });
        pen.edges(ring, true, weight(2, key, 3));
      }
    }
  }
}

function pendingGrid(): { overlaps(box: Box): boolean; add(box: Box): void; clear(): void } {
  const cells = new Map<number, Box[]>();
  const span = (lo: number, hi: number): number[] => {
    const out: number[] = [];
    for (let c = Math.floor(lo / 16); c <= Math.floor(hi / 16); c++) out.push(c);
    return out;
  };
  const key = (cx: number, cy: number) => cx * 100003 + cy;
  return {
    overlaps: (box) =>
      span(box.x0, box.x1).some((cx) =>
        span(box.y0, box.y1).some((cy) =>
          (cells.get(key(cx, cy)) ?? []).some((o) => o.x0 < box.x1 && o.x1 > box.x0 && o.y0 < box.y1 && o.y1 > box.y0),
        ),
      ),
    add: (box) => {
      for (const cx of span(box.x0, box.x1)) {
        for (const cy of span(box.y0, box.y1)) {
          const list = cells.get(key(cx, cy));
          if (list) list.push(box);
          else cells.set(key(cx, cy), [box]);
        }
      }
    },
    clear: () => cells.clear(),
  };
}

/**
 * Draws the standing town: back to front, each footprint lifted off the ink first. Things whose boxes do
 * not touch share one batch of ink, so a city of thousands is a few hundred ops, not thousands.
 */
export function inkStanding(input: DrawInput, sink: OpSink): { standing: number } {
  const { sheet, hand, pen, brush, furniture } = input;
  const level = monkLevel(sheet.view.width);
  const kit: Kit = { pen, brush, furniture, hand, seed: sheet.seed };
  groundOf(input, sink, level);
  pen.flush(sink, "ink");

  const things = standingLayout(input);
  const pending = pendingGrid();
  const lift: number[][] = [];
  const flush = () => {
    if (lift.length) sink.push("ink", { t: "fill", shape: shapeOf(lift, true), rgb: hand.paperRgb, alpha: 1, erase: true });
    lift.length = 0;
    pen.flush(sink, "ink");
    pending.clear();
  };
  for (const thing of things) {
    if (pending.overlaps(thing.box)) flush();
    pending.add(thing.box);
    lift.push(...thing.erase);
    thing.draw(kit);
  }
  flush();
  brush.flush(sink);
  return { standing: things.length };
}
