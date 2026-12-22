/*
 * What grows beside the houses of a culture (#1456): elves keep a small tree in the gaps between their houses,
 * halflings a patch of garden green with shrubs and a few rows. Both are ink only, placed in the free ground of the
 * house's own lot (never over a building, a road, a wall or the water), by hash of the house's place, so a redraw of
 * a grown town keeps what it had. The houses themselves are `inkRoofs.ts` and `standing.ts`.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import type { Roofing } from "@/mapwright/lib/ink/inkRoofs";
import { driftAt, frostOf } from "@/mapwright/lib/ink/declineFrost";
import { houseHurt, houseState, houseWhere, scrubAt, scrubStanding } from "@/mapwright/lib/ink/declineBuildings";
import { charInk, charStanding, charTree } from "@/mapwright/lib/ink/declineFire";
import { wetAt } from "@/mapwright/lib/ink/declineFlood";
import { frameAt, ringFrame } from "@/mapwright/lib/ink/cultureBuildings";
import { insideRings } from "@/mapwright/lib/ink/inkGeometry";
import { waterArea } from "@/mapwright/lib/ink/inkWater";
import { HEAVY_BELOW, KEPT_CLEAR, streetsOf } from "@/mapwright/lib/ink/inkStreets";
import { houseCentre } from "@/mapwright/lib/ink/monkSelect";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { shrubStanding } from "@/mapwright/lib/ink/cultureStanding";
import { treeStanding } from "@/mapwright/lib/ink/standing";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { clamp, quantise } from "@/mapwright/lib/town/params";
import { direction12 } from "@/mapwright/lib/ink/standingFrame";
import type { Building, Lot, TownModel } from "@/mapwright/public/town";
import type { Culture } from "@/mapwright/public/ink";
import type { Standing } from "@/mapwright/lib/ink/standingFrame";
import type { Box, DrawInput, Sheet } from "@/mapwright/lib/ink/types";
import type { Point, Seed } from "@/mapwright/public/types";

const SPOT = stage("ink.culture.spot");
const SHARE = stage("ink.culture.share");
const SHRUB = stage("ink.culture.shrub");

/** Share of the houses that get a yard of their culture. */
const YARD_SHARE: Record<Culture, number> = { human: 0, dwarven: 0, elven: 0.45, halfling: 0.6 };
/**
 * Units per metre below which no yard is placed: from a city's height a house is a few units across and a yard a
 * speck, and finding free ground for thousands of them is the cost, not the drawing. The great crowns still show.
 */
export const YARD_FROM = 1.3;
const SPECK = 1;
/** Radii in units from which a tree is drawn whole and a garden has its patch and its shrubs. */
const WHOLE = 3;
const PATCH = 2.2;

/** Candidate points tried for a yard before a house is left without one. */
const TRIES = 8;
/** Metres a yard keeps from every house. */
const FROM_HOUSE = 0.7;
/** Metres from a wall's line a yard keeps clear: half the stone's thickness and the ditch and stakes of a palisade beside it. */
export const WALL_CLEAR = 5.5;

/** Whether a point is within `reach` of the edges of a ring, without making a point or a root for each edge. */
function nearEdge(ring: readonly Point[], x: number, y: number, reach: number): boolean {
  const limit = reach * reach;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j];
    const [ex, ey] = [ring[i][0] - ax, ring[i][1] - ay];
    const len2 = ex * ex + ey * ey;
    const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / len2));
    const [dx, dy] = [x - (ax + ex * u), y - (ay + ey * u)];
    if (dx * dx + dy * dy < limit) return true;
  }
  return false;
}

/** The ground of the town that is taken: roads, water, squares and every building's footprint. */
export interface Taken {
  /** Whether a disc of radius `r` metres at (x, y) lies wholly on free ground. */
  free(x: number, y: number, r: number): boolean;
}

const CELL = 12;
/** Side of the cells the water is filed by, in metres. */
const WATER_CELL = 24;

/**
 * What a yard must keep clear of, as the model's own tree planting does: the roads, the water, the squares and
 * every house in view, filed by place so a city of thousands is asked a few rings each.
 */
export function takenGround(town: TownModel, t: number, sheet: Sheet): Taken {
  const streets = streetsOf(town, t, false, HEAVY_BELOW, KEPT_CLEAR, false);
  const inWater = waterTest(town);
  const squares = town.squares.flatMap((square) => (square.stages.length ? [square.stages[square.stages.length - 1].ring] : []));
  const cells = new Map<number, (readonly Point[])[]>();
  const cell = (v: number) => Math.floor(v / CELL);
  const key = (cx: number, cy: number) => cx * 100003 + cy;
  for (const building of town.buildings) {
    if (building.born > t) continue;
    for (const { ring } of building.parts) {
      const [cx, cy] = ring[0];
      if (!sheet.visible(cx, cy, 40)) continue;
      const xs = ring.map((p) => p[0]);
      const ys = ring.map((p) => p[1]);
      for (let a = cell(Math.min(...xs)); a <= cell(Math.max(...xs)); a++) {
        for (let b = cell(Math.min(...ys)); b <= cell(Math.max(...ys)); b++) {
          const list = cells.get(key(a, b));
          if (list) list.push(ring);
          else cells.set(key(a, b), [ring]);
        }
      }
    }
  }
  const wallCells = wallGrid(town, t);
  return {
    free: (x, y, r) => {
      if (streets.covers(x, y) || inWater(x, y) || squares.some((ring) => pointInRing(ring, x, y))) return false;
      if (wallCells.near(x, y, r + WALL_CLEAR)) return false;
      const reach = r + FROM_HOUSE;
      for (let a = cell(x - reach); a <= cell(x + reach); a++) {
        for (let b = cell(y - reach); b <= cell(y + reach); b++) {
          for (const ring of cells.get(key(a, b)) ?? []) if (nearEdge(ring, x, y, reach) || pointInRing(ring, x, y)) return false;
        }
      }
      // The disc's rim is on a road too, not only its middle.
      for (const [dx, dy] of RIM) if (streets.covers(x + dx * r, y + dy * r)) return false;
      return true;
    },
  };
}

/** The wall segments of the town, filed by place, so that whether a disc touches a wall's band is a few distances. */
function wallGrid(town: TownModel, t: number): { near(x: number, y: number, reach: number): boolean } {
  const cells = new Map<number, [number, number, number, number][]>();
  const cell = (v: number) => Math.floor(v / CELL);
  const key = (a: number, b: number) => a * 100003 + b;
  for (const wall of town.walls) {
    if (wall.born > t) continue;
    for (const run of wall.runs) {
      for (let i = 0; i + 1 < run.length; i++) {
        const seg: [number, number, number, number] = [run[i][0], run[i][1], run[i + 1][0], run[i + 1][1]];
        // Every cell the segment's box spans: a wall's segments are short, so the box is a few cells.
        for (let a = cell(Math.min(seg[0], seg[2])); a <= cell(Math.max(seg[0], seg[2])); a++) {
          for (let b = cell(Math.min(seg[1], seg[3])); b <= cell(Math.max(seg[1], seg[3])); b++) {
            const list = cells.get(key(a, b));
            if (list) list.push(seg);
            else cells.set(key(a, b), [seg]);
          }
        }
      }
    }
  }
  if (!cells.size) return { near: () => false };
  return {
    near: (x, y, reach) => {
      const limit = reach * reach;
      for (let a = cell(x - reach); a <= cell(x + reach); a++) {
        for (let b = cell(y - reach); b <= cell(y + reach); b++) {
          for (const [ax, ay, bx, by] of cells.get(key(a, b)) ?? []) {
            const [ex, ey] = [bx - ax, by - ay];
            const len2 = ex * ex + ey * ey;
            const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / len2));
            const [dx, dy] = [x - (ax + ex * u), y - (ay + ey * u)];
            if (dx * dx + dy * dy < limit) return true;
          }
        }
      }
      return false;
    },
  };
}

/**
 * Whether a point is in water, asked often: a cell of the town is either crossed by a bank, and then the rings are
 * asked, or wholly water or wholly land, and then its middle is asked once.
 */
function waterTest(town: TownModel): (x: number, y: number) => boolean {
  const waters = town.water.map(waterArea).filter((rings) => rings.length > 0);
  if (!waters.length) return () => false;
  const banks = new Set<number>();
  const cell = (v: number) => Math.floor(v / WATER_CELL);
  const key = (a: number, b: number) => a * 100003 + b;
  for (const rings of waters) {
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const [ax, ay] = ring[i];
        const [bx, by] = ring[(i + 1) % ring.length];
        for (let a = cell(Math.min(ax, bx)); a <= cell(Math.max(ax, bx)); a++) {
          for (let b = cell(Math.min(ay, by)); b <= cell(Math.max(ay, by)); b++) banks.add(key(a, b));
        }
      }
    }
  }
  const middles = new Map<number, boolean>();
  const inside = (x: number, y: number) => waters.some((rings) => insideRings(rings, [x, y]));
  return (x, y) => {
    const [a, b] = [cell(x), cell(y)];
    if (banks.has(key(a, b))) return inside(x, y);
    const k = key(a, b);
    const known = middles.get(k);
    if (known !== undefined) return known;
    const middle = inside((a + 0.5) * WATER_CELL, (b + 0.5) * WATER_CELL);
    middles.set(k, middle);
    return middle;
  };
}

const RIM: readonly Point[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * A point of free ground beside a house, a radius `r` clear of it: off one of its ends or sides, as a tree or a
 * garden is planted, from the house's own place so the same house always gets the same spot, and inside the
 * house's own `lot` when it is given. Null when the house is hemmed in.
 */
export function yardSpot(building: Building, seed: Seed, r: number, taken: Taken, salt = 0, lot?: Lot): Point | null {
  const part = building.parts[0];
  if (!part) return null;
  const g = ringFrame(part.ring);
  const [qx, qy] = [quantise(g.cx), quantise(g.cy)];
  const first = Math.floor(rand01(seed, SPOT, qx, qy, salt) * 4);
  for (let i = 0; i < TRIES; i++) {
    const side = (first + i) % 4;
    const lap = Math.floor(i / 4) * 1.6;
    const slide = (rand01(seed, SPOT, qx, qy, 1 + 2 * i + salt) - 0.5) * 0.7;
    const [along, across] = side < 2 ? [(side === 0 ? 1 : -1) * (g.hl + r + FROM_HOUSE + lap), slide * g.hs * 2] : [slide * g.hl * 2, (side === 2 ? 1 : -1) * (g.hs + r + FROM_HOUSE + lap)];
    const [x, y] = frameAt(g, along, across);
    // In the house's own lot when the model has one for it: a neighbour's garden is the neighbour's.
    if (taken.free(x, y, r) && (!lot || pointInRing(lot.ring, x, y))) return [x, y];
  }
  if (!lot) return null;
  // A lot is narrower than the ground round a house: try its corners and its back, a way from the house toward each.
  const at = Math.floor(rand01(seed, SPOT, qx, qy, 90 + salt) * lot.ring.length);
  for (let i = 0; i < lot.ring.length; i++) {
    const [vx, vy] = lot.ring[(at + i) % lot.ring.length];
    for (const f of [0.8, 0.6]) {
      const [x, y] = [g.cx + (vx - g.cx) * f, g.cy + (vy - g.cy) * f];
      if (pointInRing(lot.ring, x, y) && taken.free(x, y, r)) return [x, y];
    }
  }
  return null;
}

/** The lots of the town by id, to find the one a house stands in. */
function lotsOf(town: TownModel): ReadonlyMap<string, Lot> {
  return new Map(town.lots.map((lot) => [lot.id, lot]));
}

/** Whether the house at (x, y) has a yard at all, by the hash of its place. */
export function hasYard(culture: Culture, seed: Seed, x: number, y: number): boolean {
  return rand01(seed, SHARE, quantise(x), quantise(y), 0) < YARD_SHARE[culture];
}

/** A blob about (x, y): sixteen points, each a little out of round by hash. */
function blob(seed: Seed, x: number, y: number, r: number, key: number): number[] {
  return direction12.flatMap(([cos, sin], i) => {
    const reach = r * (0.82 + 0.3 * rand01(seed, SHRUB, key, i));
    return [x + cos * reach, y + sin * reach];
  });
}

/** Elven trees and halfling gardens beside the houses of the town, in plan. */
export function inkCultureYards(roofing: Roofing, town: TownModel, t: number): void {
  const { sheet, hand, pen, brush, furniture, mood, culture, decline } = roofing.input;
  if (YARD_SHARE[culture] === 0) return;
  const { k, seed } = sheet;
  if (k < YARD_FROM) return;
  // The garden of a house that has fallen: scrub, or under frost a drift.
  const gone = (x: number, y: number, r: number, key: number) => (frostOf(roofing.input) ? driftAt(pen, roofing.brush, seed, mood, x, y, r, key) : scrubAt(pen, seed, x, y, r, key));
  const taken = takenGround(town, t, sheet);
  const lots = lotsOf(town);
  const dots: number[] = [];
  const shrubs: number[] = [];
  for (const building of town.buildings) {
    const part = building.parts[0];
    if (!part || building.born > t) continue;
    const [cx, cy] = houseCentre(building);
    if (!sheet.visible(cx, cy, 12) || !hasYard(culture, seed, cx, cy)) continue;
    const roll = rand01(seed, SHARE, quantise(cx), quantise(cy), 1);
    if (culture === "elven") {
      const r = 1.6 + 0.9 * roll;
      const spot = yardSpot(building, seed, r, taken, 0, lots.get(building.lot));
      if (!spot) continue;
      const sr = r * k;
      if (roofing.input.harm) {
        if (decline === "abandoned" && wetAt(roofing.input, spot[0], spot[1])) continue;
        if (houseHurt(roofing.input, building) === "burned") {
          charTree(pen, sheet.x(spot[0]), sheet.y(spot[1]), Math.max(1.4, sr), hand.tree, keyAt(spot[0], spot[1], 11), charInk(mood));
          continue;
        }
      }
      if (decline && houseState(decline, building.id, houseWhere(roofing.input, building)) !== "whole") {
        // The garden of a house that has fallen has gone to scrub.
        gone(sheet.x(spot[0]), sheet.y(spot[1]), Math.max(2, sr * 1.4), keyAt(spot[0], spot[1], 14));
        continue;
      }
      if (sr >= WHOLE) furniture.tree(pen, roofing.brush, sheet.x(spot[0]), sheet.y(spot[1]), sr, hand.tree, keyAt(spot[0], spot[1], 11), mood);
      else dots.push(sheet.x(spot[0]), sheet.y(spot[1]), Math.max(0.6, sr));
      continue;
    }
    // A halfling's garden: a patch of green with a few round shrubs and a row of plants.
    const r = 2.6 + 1.6 * roll;
    const spot = yardSpot(building, seed, r, taken, 0, lots.get(building.lot));
    if (!spot) continue;
    const [x, y] = [sheet.x(spot[0]), sheet.y(spot[1])];
    const key = keyAt(spot[0], spot[1], 12);
    const units = r * k;
    if (units < SPECK) continue;
    if (roofing.input.harm) {
      if (decline === "abandoned" && wetAt(roofing.input, spot[0], spot[1])) continue;
      if (houseHurt(roofing.input, building) === "burned") {
        charTree(pen, x, y, Math.max(1.4, units * 0.6), "disc", key, charInk(mood));
        continue;
      }
    }
    if (decline && houseState(decline, building.id, houseWhere(roofing.input, building)) !== "whole") {
      gone(x, y, Math.max(2, units * 1.2), key);
      continue;
    }
    if (units < PATCH) {
      // A garden seen from far is a green speck: one disc in the batch.
      shrubs.push(x, y, Math.max(0.8, units * 0.8));
      continue;
    }
    const patch = blob(seed, x, y, units, key);
    brush.wash(shapeOf([patch], true), { id: "halfling-garden", pigment: "green", strength: 0.9, key });
    pen.line(patch, true, { id: "garden-patch", weight: 0, rgb: mood.greenInk, alpha: 0.6, key });
    const count = units >= 3.5 ? 4 : 2;
    for (let i = 0; i < count; i++) {
      const [cos, sin] = direction12[Math.floor(rand01(seed, SHRUB, key, 20 + i) * 12)];
      const reach = units * (0.2 + 0.35 * rand01(seed, SHRUB, key, 30 + i));
      shrubs.push(x + cos * reach, y + sin * reach, Math.max(0.7, units * 0.26));
    }
    if (units >= 2.5 && !roofing.draft) {
      for (let i = -1; i <= 1; i++) pen.tick(x + i * units * 0.32, y - units * 0.55, x + i * units * 0.32, y + units * 0.55, { id: "garden-row", weight: 0, rgb: mood.greenInk, alpha: 0.5, key: key + 1 + i });
    }
  }
  const { sink } = roofing;
  if (dots.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(dots), rgb: mood.greenInk, alpha: mood.bare ? 0.5 : 0.8 });
  if (shrubs.length) {
    sink.push("ink", { t: "discs", xyr: Float32Array.from(shrubs), rgb: mood.greenInk, alpha: 0.3, outline: { rgb: mood.greenInk, alpha: 0.9, width: 0.8 } });
  }
  roofing.commit();
}

/** The boxes of what stands, filed by place, so a yard is set only where nothing stands already. */
function boxGrid(boxes: readonly Box[]): { overlaps(box: Box): boolean; add(box: Box): void } {
  const cells = new Map<number, Box[]>();
  const cell = (v: number) => Math.floor(v / 16);
  const key = (a: number, b: number) => a * 100003 + b;
  const add = (box: Box) => {
    for (let a = cell(box.x0); a <= cell(box.x1); a++) {
      for (let b = cell(box.y0); b <= cell(box.y1); b++) {
        const list = cells.get(key(a, b));
        if (list) list.push(box);
        else cells.set(key(a, b), [box]);
      }
    }
  };
  boxes.forEach(add);
  return {
    add,
    overlaps: (box) => {
      for (let a = cell(box.x0); a <= cell(box.x1); a++) {
        for (let b = cell(box.y0); b <= cell(box.y1); b++) {
          if ((cells.get(key(a, b)) ?? []).some((o) => o.x0 < box.x1 && o.x1 > box.x0 && o.y0 < box.y1 && o.y1 > box.y0)) return true;
        }
      }
      return false;
    },
  };
}

/**
 * The yards of the standing town: an elven tree or a halfling's shrubs beside a share of the houses that stand, on
 * the free ground the plan uses, and only where no standing thing's box is.
 */
export function yardStandings(input: DrawInput, houses: readonly { building: Building; size: number }[], out: Standing[]): void {
  const { town, sheet, t, culture, decline } = input;
  if (YARD_SHARE[culture] === 0 || !houses.length) return;
  const { seed, k } = sheet;
  if (k < YARD_FROM) return;
  const taken = takenGround(town, t, sheet);
  const lots = lotsOf(town);
  const grid = boxGrid(out.map((thing) => thing.box));
  for (const { building, size } of houses) {
    const [cx, cy] = houseCentre(building);
    if (!hasYard(culture, seed, cx, cy)) continue;
    const r = clamp(size * 0.26, 3.2, 9);
    // In the elevation a house, a wall and a tree stand tall over the ground behind them: a spot a thing's box covers is passed over for the next the hash gives.
    let thing: Standing | null = null;
    for (const salt of [3, 4, 5, 6]) {
      const spot = yardSpot(building, seed, r / k, taken, salt, lots.get(building.lot));
      if (!spot) break;
      const [x, y] = [sheet.x(spot[0]), sheet.y(spot[1])];
      const key = keyAt(spot[0], spot[1], 13);
      const id = `yard:${building.id}`;
      const fallen = decline && houseState(decline, building.id, houseWhere(input, building)) !== "whole";
      if (input.harm && decline === "abandoned" && wetAt(input, spot[0], spot[1])) continue;
      const made = input.harm && houseHurt(input, building) === "burned" ? charStanding(id, spot, x, y, r * 0.8, key) : fallen ? scrubStanding(id, spot, x, y, r * 0.8, key, frostOf(input)) : culture === "elven" ? treeStanding(id, spot, x, y, r, key, "whole") : shrubStanding(id, spot, x, y, r * 0.8, key);
      if (grid.overlaps(made.box)) continue;
      thing = made;
      break;
    }
    if (!thing) continue;
    grid.add(thing.box);
    out.push(thing);
  }
}
