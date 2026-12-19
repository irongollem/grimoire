/*
 * The houses along the roads (#1456). Both sides of every road are marched lot by lot: a house, sometimes a
 * wing, and a croft behind it. Every draw is keyed by where it is drawn, so a change to one road leaves the
 * houses of the others alone. All `born` values here are raw time.
 *
 * A village is a cluster round its green: every road fills from the middle outward, side streets as soon as the
 * great roads, so the young town grows several short lanes and not a ribbon. The great roads' early houses and
 * their long tofts are still placed first, so no side street takes their ground.
 */
import { rand01, randInt, stage } from "@/mapwright/lib/hash";
import { arcLengths, nearestOnPolyline } from "@/mapwright/lib/polyline";
import { boxCorners, boxesOverlap, boxHitsSegment, pointInRing, type Box } from "@/mapwright/lib/town/geom";
import { idAt, quantise } from "@/mapwright/lib/town/params";
import { NEVER_RAW } from "@/mapwright/lib/town/settlement";
import { createBoxIndex, createSegmentIndex } from "@/mapwright/lib/town/spatial";
import type { Context, Quarter, RawBuilding, RawLot, RawRoad } from "@/mapwright/lib/town/stageTypes";
import { direction } from "@/mapwright/lib/trig";
import type { Building, BuildingPart } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const MARCH = stage("town.march");
const PLOT = stage("town.plot");
const HOUSE = stage("town.house");
const STEADING = stage("town.steading");

/** Upper raw time of each zone at the frontage; ground the town never reaches is farmland. */
const CORE_END = 0.3;
const MID_END = 0.68;

/** Raw time under which a house on a great road is a village house, with a long toft behind it. */
const VILLAGE_END = 0.5;
/**
 * Ground a village fills, as raw time (a town of a thousand souls reaches about this): a side street's houses on
 * it are built with the great roads', so the village is a cluster and not a few arms.
 */
const VILLAGE_GROUND = 0.38;
/**
 * Beyond it no side street is built up before the great roads have filled: not before this raw time, and a
 * little later the farther out, so a growing town still reaches out along its roads and fills from the middle.
 */
const STREET_FROM = 0.7;
const STREET_SPREAD = 0.2;
/** A village plot that will not go in is tried again this far on, so the lane has no holes beside a side street. */
const INFILL_STEP = 4;

/** Farms stand in small groups round steading points, one point to a lattice cell at most. */
const STEADING_SPACING = 260;
const STEADING_SHARE = 0.35;
const STEADING_REACH = 45;

const GREAT_HOUSE_SHARE = 1 / 25;
const GREAT_HOUSE_PLOT = 1.2;
const GREAT_HOUSE_SIZE = 1.8;

/** A house keeps this far from every road's line, a croft a little less. */
const ROAD_CLEAR = 2.7;
const CROFT_ROAD_CLEAR = 2.2;
/** Nearer than this a house would be refused by its own road, so no density may pull it closer. */
const MIN_SETBACK = 3.7;
const WATER_CLEAR = 3.5;
/** Between a house and its croft, and behind a house that has none. */
const BACK_GAP = 0.6;
const WING_LATE = 0.04;
const CROFT_LATE = 0.015;

interface Plot {
  width: number;
  depth: number;
  gap: number;
  setback: number;
  /** Radians off the road's own direction. */
  turn: number;
}

/** A house that was accepted, with what its croft and lot still need to know. */
interface Placed {
  box: Box;
  wing: Box | null;
  /** +1 or -1: which way along the box's own y axis lies away from the road. */
  side: 1 | -1;
  road: string;
  gap: number;
  zone: Building["zone"];
  born: number;
  /** A village house, whose croft is a long toft. */
  early: boolean;
}

function zoneAt(s: number): Building["zone"] {
  if (s < CORE_END) return "core";
  if (s < MID_END) return "mid";
  return s < NEVER_RAW ? "outer" : "farm";
}

function plotFor(
  zone: Building["zone"],
  r1: number,
  r2: number,
  r3: number,
  big: number,
  gapScale: number,
  quarter: Quarter,
): Plot {
  if (zone === "farm") {
    return { width: 9 + 5 * r1, depth: 7 + 3 * r2, gap: 5 + 10 * r3, setback: 8 + 10 * r2, turn: (r1 - 0.5) * 0.6 };
  }
  let plot: Plot;
  if (zone === "core") {
    const gap = r3 < 0.85 ? 0.3 : 3 + 4 * r3;
    plot = { width: (7 + 5 * r1) * big, depth: 9.5 + 5 * r2, gap, setback: MIN_SETBACK, turn: 0 };
  } else if (zone === "mid") {
    plot = {
      width: (7 + 3.5 * r1) * big,
      depth: 8 + 3.5 * r2,
      gap: r3 < 0.5 ? 0.6 : 2 + 7 * r3,
      setback: 3.8 + 1.5 * r2,
      turn: (r3 - 0.5) * 0.08,
    };
  } else {
    plot = { width: 6.5 + 3 * r1, depth: 7 + 3 * r2, gap: 3 + 16 * r3 * r3, setback: 4.2 + 4 * r2, turn: (r3 - 0.5) * 0.3 };
  }
  // The sprawl slider never moves the old core, so only the quarter spaces it.
  const gaps = (zone === "core" ? 1 : gapScale) * quarter.gap;
  return {
    width: plot.width * quarter.plot,
    depth: plot.depth * quarter.plot,
    gap: plot.gap * gaps,
    setback: Math.max(MIN_SETBACK, plot.setback * gaps),
    turn: plot.turn,
  };
}

/** A point of the box's own frame (x across the frontage, y away from the centre line) on the map. */
function local(box: Box, x: number, y: number): Point {
  return [box.x + box.cos * x - box.sin * y, box.y + box.sin * x + box.cos * y];
}

/** Arterials first, then by id. */
function marchOrder(a: RawRoad, b: RawRoad): number {
  const rank = Number(b.kind === "arterial") - Number(a.kind === "arterial");
  if (rank !== 0) return rank;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function partOf(box: Box, born: number, role: string): BuildingPart {
  const { halfW, halfD } = box;
  const ridge: [Point, Point] =
    halfW >= halfD ? [local(box, -halfW, 0), local(box, halfW, 0)] : [local(box, 0, -halfD), local(box, 0, halfD)];
  return { born, ring: boxCorners(box), ridge, role };
}

export function buildHouses(input: { ctx: Context; roads: readonly RawRoad[] }): {
  lots: RawLot[];
  buildings: RawBuilding[];
} {
  const { ctx } = input;
  const { ground, claims, walls, tuning, settlement } = ctx;
  const { seed } = ctx.recipe;
  const { bounds } = ground;
  const roads = [...input.roads].sort(marchOrder);

  const streets = createSegmentIndex();
  for (const road of roads) streets.add(road);
  const houses = createBoxIndex();
  const crofts = createBoxIndex();

  const inBounds = ([x, y]: Point) => x >= bounds.x0 && x <= bounds.x1 && y >= bounds.y0 && y <= bounds.y1;

  /** What houses and crofts both keep off, each by its own margins. */
  function taken(box: Box, clear: { wall: number; reserve: number; plaza: number; road: number }): boolean {
    const { x, y } = box;
    if (!boxCorners(box).every(inBounds)) return true;
    if (ground.clear(x, y) > 0.5) return true;
    if (walls.some((w) => w.runs.some((run) => nearestOnPolyline(run, x, y).distance < clear.wall))) return true;
    const reserved = claims.reserves.some((r) => {
      const reach = r.r + clear.reserve;
      return (x - r.x) * (x - r.x) + (y - r.y) * (y - r.y) < reach * reach;
    });
    if (reserved) return true;
    const { plaza } = claims;
    const [cos, sin] = direction(plaza.angle);
    const along = (x - plaza.x) * cos + (y - plaza.y) * sin;
    const across = (y - plaza.y) * cos - (x - plaza.x) * sin;
    if (Math.abs(along) < plaza.halfWidth + clear.plaza && Math.abs(across) < plaza.halfDepth + clear.plaza) {
      return true;
    }
    const radius = Math.sqrt(box.halfW * box.halfW + box.halfD * box.halfD);
    const inOpen = settlement.openPlaces.some((place) => {
      const apart = radius + place.radius;
      if ((x - place.x) * (x - place.x) + (y - place.y) * (y - place.y) >= apart * apart) return false;
      const { ring } = place.square.stages[0];
      return pointInRing(ring, x, y) || ring.some((p, i) => boxHitsSegment(box, p, ring[(i + 1) % ring.length], 0));
    });
    if (inOpen) return true;
    const reach = radius + clear.road;
    return streets
      .near(x, y, reach)
      .some(({ road, i }) => boxHitsSegment(box, road.points[i], road.points[i + 1], clear.road));
  }

  /** Files the house if nothing is in its way. */
  function tryHouse(box: Box): boolean {
    const half = Math.max(box.halfW, box.halfD);
    if (boxCorners(box).some(([x, y]) => ground.waterGap(x, y) < WATER_CLEAR)) return false;
    const clear = { wall: 7.5 + 0.8 * half, reserve: 0.7 * half, plaza: 0.8 * half, road: ROAD_CLEAR };
    if (taken(box, clear) || houses.overlaps(box) || crofts.overlaps(box)) return false;
    houses.add(box);
    return true;
  }

  /** The steading point within reach of a place: its cell, and how many farm buildings it wants. */
  function steadingAt(x: number, y: number): { key: string; size: number } | null {
    const ci = Math.floor(x / STEADING_SPACING);
    const cj = Math.floor(y / STEADING_SPACING);
    for (let i = ci - 1; i <= ci + 1; i++) {
      for (let j = cj - 1; j <= cj + 1; j++) {
        if (rand01(seed, STEADING, i, j) >= STEADING_SHARE) continue;
        const dx = x - (i + rand01(seed, STEADING, i, j, 1)) * STEADING_SPACING;
        const dy = y - (j + rand01(seed, STEADING, i, j, 2)) * STEADING_SPACING;
        if (dx * dx + dy * dy > STEADING_REACH * STEADING_REACH) continue;
        return { key: `${i},${j}`, size: 2 + randInt(seed, STEADING, i, j, 3, 3) };
      }
    }
    return null;
  }

  const steadings = new Map<string, Placed[]>();
  const placed: Placed[] = [];

  /** One lot's worth of frontage at (px, py); returns how far along the road the next one starts. */
  function march(
    road: RawRoad,
    i: number,
    px: number,
    py: number,
    ux: number,
    uy: number,
    side: 1 | -1,
  ): number {
    const draw = (which: number) =>
      rand01(seed, MARCH, quantise(px), quantise(py), 2 * which + (side > 0 ? 1 : 0));
    const here = settlement.raw(px, py);
    const zone = zoneAt(here);
    const great = road.kind === "arterial";
    const r1 = draw(1);
    const r3 = draw(3);
    const steading = zone === "farm" ? steadingAt(px, py) : null;
    if (zone === "farm" && !steading) return 8 + 8 * r1;
    const quarter = settlement.quarter(px, py);
    const plot = plotFor(zone, r1, draw(2), r3, great ? 1.22 : 1, tuning.gapScale, quarter);
    if (zone !== "farm" && quarter.plot > GREAT_HOUSE_PLOT && draw(4) < GREAT_HOUSE_SHARE) {
      plot.width *= GREAT_HOUSE_SIZE;
      plot.depth *= GREAT_HOUSE_SIZE;
    }
    const next = plot.width + plot.gap;
    const retry = zone === "farm" ? next : Math.min(INFILL_STEP, next);
    if (zone !== "farm" && draw(5) < quarter.open) return next;

    const [tc, ts] = direction(plot.turn);
    const out = plot.setback + plot.depth / 2;
    const box: Box = {
      x: px + (ux * plot.width) / 2 - uy * side * out,
      y: py + (uy * plot.width) / 2 + ux * side * out,
      cos: ux * tc - uy * ts,
      sin: ux * ts + uy * tc,
      halfW: plot.width / 2,
      halfD: plot.depth / 2,
    };
    const there = zone === "farm" ? 0 : settlement.raw(box.x, box.y);
    if (there >= NEVER_RAW || !settlement.canBuild(box.x, box.y)) return retry;
    const group = steading ? (steadings.get(steading.key) ?? []) : null;
    if (steading && group && group.length >= steading.size) return next;
    if (!tryHouse(box)) return retry;

    const own = (which: number) => rand01(seed, HOUSE, quantise(box.x), quantise(box.y), which);
    const r = own(0);
    // A segment is drawn once both its ends are reached, so the house waits for the later one.
    const street = Math.max(road.raw[i], road.raw[i + 1]);
    // A farm comes with its road, however far out it stands.
    let born = street + r * 0.9;
    let early = false;
    if (zone !== "farm") {
      const reached = Math.max(street, there);
      let late = r * 0.17;
      if (zone === "core") late = r * Math.sqrt(r) * 0.26;
      if (zone === "outer") late = r * 0.04;
      born = reached + late;
      if (!great && reached >= VILLAGE_GROUND) {
        born = Math.max(born, STREET_FROM + STREET_SPREAD * reached + r * 0.04);
      }
      early = great && reached < VILLAGE_END;
    }
    let wing: Box | null = null;
    if (zone !== "farm" && own(1) < 0.2) {
      const halfW = box.halfW * 0.45;
      const halfD = box.halfD * 0.6;
      const end = own(2) < 0.5 ? -1 : 1;
      const [x, y] = local(box, end * (box.halfW - halfW), side * (box.halfD + halfD));
      const candidate = { x, y, cos: box.cos, sin: box.sin, halfW, halfD };
      if (tryHouse(candidate)) wing = candidate;
    }
    const house = { box, wing, side, road: road.id, gap: plot.gap, zone, born, early };
    if (steading && group) steadings.set(steading.key, [...group, house]);
    else placed.push(house);
    return next;
  }

  function marchRoads(chosen: readonly RawRoad[]): void {
    for (const road of chosen) {
      if (road.kind === "bridge") continue;
      const lengths = arcLengths(road.points);
      for (const side of [-1, 1] as const) {
        const [sx, sy] = road.points[0];
        let s = 3 + 8 * rand01(seed, MARCH, quantise(sx), quantise(sy), side > 0 ? 1 : 0);
        for (let i = 0; i + 1 < road.points.length; i++) {
          const length = lengths[i + 1] - lengths[i];
          if (length < 0.5) continue;
          const [ax, ay] = road.points[i];
          const ux = (road.points[i + 1][0] - ax) / length;
          const uy = (road.points[i + 1][1] - ay) / length;
          while (s < lengths[i + 1]) {
            const f = s - lengths[i];
            s += march(road, i, ax + ux * f, ay + uy * f, ux, uy, side);
          }
        }
      }
    }
  }

  function onFace(b: Box): boolean {
    for (const [u, v] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [x, y] = local(b, u * b.halfW, v * b.halfD);
      if (ground.cliff(x, y)) return true;
    }
    return false;
  }

  // Crofts come after every house of their pass, so a garden never pushes a neighbour's house away.
  function croftFor(house: Placed): Box | null {
    const { box, side, gap } = house;
    const r = rand01(seed, PLOT, quantise(box.x), quantise(box.y));
    const full = house.early ? 22 + 12 * r : 13 + 17 * r;
    const wide = box.halfW + Math.min(gap, 5) / 2;
    // Shorter where a road or a house is behind, and no wider than the house where the neighbour's runs into it.
    const tries = [full, full * 0.7, full / 2, full / 3, full / 4].flatMap((depth) =>
      [wide, box.halfW * 0.8].map((halfW) => ({ depth, halfW })),
    );
    for (const { depth, halfW } of tries) {
      const [x, y] = local(box, 0, side * (box.halfD + BACK_GAP + depth / 2));
      const croft = { x, y, cos: box.cos, sin: box.sin, halfW, halfD: depth / 2 };
      if (ground.waterGap(x, y) < depth * 0.7 + 3) continue;
      if (!settlement.canBuild(x, y)) continue;
      // A garden is not dug into a cliff's face: its middle, corners and the middles of its sides are asked.
      if (onFace(croft)) continue;
      const clear = { wall: 6 + depth / 2, reserve: 0.6 * depth, plaza: 0.6 * depth, road: CROFT_ROAD_CLEAR };
      if (taken(croft, clear) || crofts.overlaps(croft)) continue;
      // Its own house and wing stand against it; any other house is in the way.
      const own = [box, house.wing];
      const reach = Math.sqrt(croft.halfW * croft.halfW + croft.halfD * croft.halfD);
      if (houses.near(x, y, reach).some((other) => !own.includes(other) && boxesOverlap(croft, other))) continue;
      crofts.add(croft);
      return croft;
    }
    return null;
  }

  const lots: RawLot[] = [];
  const buildings: RawBuilding[] = [];
  function finish(house: Placed, croft: Box | null): void {
    const { box, wing, side, road, born, zone } = house;
    const behind = wing ? box.halfD + 2 * wing.halfD : box.halfD;
    const back = croft ? Math.max(behind, box.halfD + BACK_GAP + 2 * croft.halfD) : behind + BACK_GAP;
    const half = croft ? croft.halfW : box.halfW;
    const ahead = -side * box.halfD;
    const frontage: [Point, Point] = [local(box, -half, ahead), local(box, half, ahead)];
    const id = idAt("l", box.x, box.y);
    lots.push({
      id,
      born,
      ring: [frontage[0], frontage[1], local(box, half, side * back), local(box, -half, side * back)],
      frontage,
      road,
      block: null,
      ward: null,
      garden: croft ? { ring: boxCorners(croft), born: born + CROFT_LATE } : null,
    });
    const parts = [partOf(box, born, "house")];
    if (wing) parts.push(partOf(wing, born + WING_LATE, "wing"));
    buildings.push({
      id: idAt("h", box.x, box.y),
      born,
      lot: id,
      use: zone === "farm" ? "farm" : "house",
      zone,
      parts,
      shade: rand01(seed, HOUSE, quantise(box.x), quantise(box.y), 3),
    });
  }
  marchRoads(roads.filter((road) => road.kind === "arterial"));
  // Tofts of the village before any side street house, which then keeps off them.
  const tofts = new Map(placed.filter((house) => house.early).map((house) => [house, croftFor(house)]));
  marchRoads(roads.filter((road) => road.kind !== "arterial"));
  // No farm stands alone.
  for (const group of steadings.values()) if (group.length > 1) placed.push(...group);
  for (const house of placed) {
    const toft = tofts.get(house);
    finish(house, toft === undefined ? croftFor(house) : toft);
  }
  return { lots, buildings };
}
