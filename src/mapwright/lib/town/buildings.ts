/*
 * The houses along the roads (#1456). Both sides of every road are marched lot by lot: a house, sometimes a
 * wing, and a croft behind it. Every draw is keyed by where it is drawn, so a change to one road leaves the
 * houses of the others alone. All `born` values here are raw time.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { arcLengths, nearestOnPolyline } from "@/mapwright/lib/polyline";
import { boxCorners, boxHitsSegment, pointInRing, type Box } from "@/mapwright/lib/town/geom";
import { idAt, quantise } from "@/mapwright/lib/town/params";
import { createBoxIndex, createSegmentIndex } from "@/mapwright/lib/town/spatial";
import type { Context, RawBuilding, RawLot, RawRoad } from "@/mapwright/lib/town/stageTypes";
import { direction } from "@/mapwright/lib/trig";
import type { Building, BuildingPart } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const MARCH = stage("town.march");
const PLOT = stage("town.plot");
const HOUSE = stage("town.house");

/** Upper raw time of each zone at the frontage; beyond the last one is farmland. */
const CORE_END = 0.3;
const MID_END = 0.68;
const OUTER_END = 1.03;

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
}

function zoneAt(s: number): Building["zone"] {
  if (s < CORE_END) return "core";
  if (s < MID_END) return "mid";
  return s < OUTER_END ? "outer" : "farm";
}

function plotFor(zone: Building["zone"], r1: number, r2: number, r3: number, big: number, gapScale: number): Plot {
  if (zone === "core") {
    const gap = r3 < 0.85 ? 0.3 : 3 + 4 * r3;
    return { width: (7 + 5 * r1) * big, depth: 9.5 + 5 * r2, gap, setback: MIN_SETBACK, turn: 0 };
  }
  if (zone === "farm") {
    return { width: 9 + 5 * r1, depth: 7 + 3 * r2, gap: 40, setback: 8 + 10 * r2, turn: (r1 - 0.5) * 0.6 };
  }
  const plot: Plot =
    zone === "mid"
      ? {
          width: (7 + 3.5 * r1) * big,
          depth: 8 + 3.5 * r2,
          gap: r3 < 0.5 ? 0.6 : 2 + 7 * r3,
          setback: 3.8 + 1.5 * r2,
          turn: (r3 - 0.5) * 0.08,
        }
      : { width: 6.5 + 3 * r1, depth: 7 + 3 * r2, gap: 3 + 16 * r3 * r3, setback: 4.2 + 4 * r2, turn: (r3 - 0.5) * 0.3 };
  return { ...plot, gap: plot.gap * gapScale, setback: Math.max(MIN_SETBACK, plot.setback * gapScale) };
}

/** A point of the box's own frame (x across the frontage, y away from the centre line) on the map. */
function local(box: Box, x: number, y: number): Point {
  return [box.x + box.cos * x - box.sin * y, box.y + box.sin * x + box.cos * y];
}

/** The box round a ring, turned like its first side. */
function boxOfRing(ring: readonly Point[]): Box {
  const [ax, ay] = ring[0];
  const [bx, by] = ring[1];
  const length = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
  const cos = length > 0 ? (bx - ax) / length : 1;
  const sin = length > 0 ? (by - ay) / length : 0;
  const along = ring.map(([x, y]) => (x - ax) * cos + (y - ay) * sin);
  const across = ring.map(([x, y]) => (y - ay) * cos - (x - ax) * sin);
  const u = (Math.min(...along) + Math.max(...along)) / 2;
  const v = (Math.min(...across) + Math.max(...across)) / 2;
  return {
    x: ax + cos * u - sin * v,
    y: ay + sin * u + cos * v,
    cos,
    sin,
    halfW: (Math.max(...along) - Math.min(...along)) / 2,
    halfD: (Math.max(...across) - Math.min(...across)) / 2,
  };
}

/** Arterials first, then by id; the first point settles pieces of one locked road. */
function marchOrder(a: RawRoad, b: RawRoad): number {
  const rank = Number(b.kind === "arterial") - Number(a.kind === "arterial");
  if (rank !== 0) return rank;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return a.points[0][0] - b.points[0][0] || a.points[0][1] - b.points[0][1];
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
  const { ground, frame, claims, walls, locks, tuning } = ctx;
  const { seed } = ctx.recipe;
  const { bounds } = ground;
  const roads = [...input.roads].sort(marchOrder);

  const streets = createSegmentIndex();
  for (const road of roads) streets.add(road);
  const houses = createBoxIndex();
  const crofts = createBoxIndex();
  for (const building of locks.buildings) {
    for (const part of building.parts) houses.add(boxOfRing(part.ring));
  }
  for (const lot of locks.lots) {
    if (lot.garden) crofts.add(boxOfRing(lot.garden.ring));
  }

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
    const locked = locks.rings.some(
      (ring) =>
        pointInRing(ring, x, y) || ring.some((a, i) => boxHitsSegment(box, a, ring[(i + 1) % ring.length], 0)),
    );
    if (locked) return true;
    const reach = Math.sqrt(box.halfW * box.halfW + box.halfD * box.halfD) + clear.road;
    return streets
      .near(x, y, reach)
      .some(({ road, i }) => boxHitsSegment(box, road.points[i], road.points[i + 1], clear.road));
  }

  /** Files the house if nothing is in its way. */
  function tryHouse(box: Box): boolean {
    const half = Math.max(box.halfW, box.halfD);
    if (boxCorners(box).some(([x, y]) => ground.waterGap(x, y) < WATER_CLEAR)) return false;
    const clear = { wall: 7.5 + 0.8 * half, reserve: 0.7 * half, plaza: 0.8 * half, road: ROAD_CLEAR };
    // The only crofts filed this early are the locked ones, which may reach past their block's ring.
    if (taken(box, clear) || houses.overlaps(box) || crofts.overlaps(box)) return false;
    houses.add(box);
    return true;
  }

  const placed: Placed[] = [];

  /** One lot's worth of frontage at (px, py); returns how far along the road the next one starts. */
  function march(road: RawRoad, i: number, px: number, py: number, ux: number, uy: number, side: 1 | -1): number {
    const draw = (which: number) =>
      rand01(seed, MARCH, quantise(px), quantise(py), 2 * which + (side > 0 ? 1 : 0));
    const zone = zoneAt(frame.sAt(px, py));
    const r1 = draw(1);
    const r3 = draw(3);
    if (zone === "farm" && r3 > 0.07) return 30 + 60 * r1;
    const big = road.kind === "arterial" ? 1.22 : 1;
    const plot = plotFor(zone, r1, draw(2), r3, big, tuning.gapScale);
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
    if (tryHouse(box)) {
      const own = (which: number) => rand01(seed, HOUSE, quantise(box.x), quantise(box.y), which);
      const r = own(0);
      let late = r * 0.17;
      if (zone === "core") late = r * Math.sqrt(r) * 0.26;
      if (zone === "farm") late = r * 0.9;
      // A farm comes with its road, however far out it stands.
      // A segment is drawn once both its ends are reached, so the house waits for the later one.
      const street = Math.max(road.raw[i], road.raw[i + 1]);
      const reached = zone === "farm" ? street : Math.max(street, frame.sAt(box.x, box.y));
      let wing: Box | null = null;
      if (zone !== "farm" && own(1) < 0.2) {
        const halfW = box.halfW * 0.45;
        const halfD = box.halfD * 0.6;
        const end = own(2) < 0.5 ? -1 : 1;
        const [x, y] = local(box, end * (box.halfW - halfW), side * (box.halfD + halfD));
        const candidate = { x, y, cos: box.cos, sin: box.sin, halfW, halfD };
        if (tryHouse(candidate)) wing = candidate;
      }
      placed.push({ box, wing, side, road: road.id, gap: plot.gap, zone, born: reached + late });
    }
    return plot.width + plot.gap;
  }

  for (const road of roads) {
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

  // Crofts come after every house, so a garden never pushes a neighbour's house away.
  function croftFor(house: Placed): Box | null {
    const { box, side, gap } = house;
    const full = 13 + 17 * rand01(seed, PLOT, quantise(box.x), quantise(box.y));
    for (const depth of [full, full / 2]) {
      const [x, y] = local(box, 0, side * (box.halfD + BACK_GAP + depth / 2));
      const croft = { x, y, cos: box.cos, sin: box.sin, halfW: box.halfW + Math.min(gap, 5) / 2, halfD: depth / 2 };
      if (ground.waterGap(x, y) < depth * 0.7 + 3) continue;
      const clear = { wall: 6 + depth / 2, reserve: 0.6 * depth, plaza: 0.6 * depth, road: CROFT_ROAD_CLEAR };
      if (taken(croft, clear) || crofts.overlaps(croft)) continue;
      // Its own house and wing stand against it; any other house is in the way.
      const own = [box, house.wing];
      const reach = Math.sqrt(croft.halfW * croft.halfW + croft.halfD * croft.halfD);
      const others = createBoxIndex();
      for (const other of houses.near(x, y, reach)) {
        if (!own.includes(other)) others.add(other);
      }
      if (others.overlaps(croft)) continue;
      crofts.add(croft);
      return croft;
    }
    return null;
  }

  const lots: RawLot[] = [];
  const buildings: RawBuilding[] = [];
  for (const house of placed) {
    const { box, wing, side, road, born, zone } = house;
    const croft = croftFor(house);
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
  return { lots, buildings };
}
