/*
 * What a land knows at one spot, in a town's own metres (decision 12, the handoff): the river through it, the roads
 * coming in, the side the water is on and the ground. The land's grid is kilometres and a town is metres, so what
 * crosses over is direction and size, never position: a river enters and leaves the town's sheet on the bearings it
 * arrives and goes on by, and a road comes in from the way it comes. Nothing here draws on chance.
 */
import { inLake } from "@/mapwright/lib/land/lakes";
import { nodeOf, nodeX, nodeY } from "@/mapwright/lib/land/nodes";
import { drawnGrid } from "@/mapwright/lib/land/drawnGrid";
import { regionModel } from "@/mapwright/lib/land/regionShape";
import { arcLengths, nearestOnPolyline } from "@/mapwright/lib/polyline";
import { angleOf, direction } from "@/mapwright/lib/trig";
import type { LandModel, LandRiver } from "@/mapwright/public/land";
import type { TownLand, TownSite } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

export interface TownHandoff {
  site: TownSite;
  land: TownLand;
  /** 0..1, the town's greenery slider as this ground proposes it, for a town nobody has set yet. */
  greenery: number;
}

/** Where the place lies on the land: its pin's spot when it has one, else the settlement that bears its name. */
export interface HandoffSpot {
  at: Point | null;
  name: string;
}

/** A river, road or shore this many grid steps from the spot is at the place. */
const REACH_STEPS = 1.5;
/** How far along a river or road its bearing is read, in grid steps: past the wiggle of one node. */
const ALONG_STEPS = 2;
/** Metres from the town's centre at which a river comes onto and leaves the sheet, past its corners' reach. */
const RIVER_EXIT = 3200;
/** Metres the river passes by the town's centre, on the side it lies on the land. */
const BESIDE = { least: 60, most: 150 };
/** Town metres to the shore of a place on the sea or a lake. */
const SHORE = { least: 400, most: 800 };
/** Roads closer than this in bearing come in as one. */
const ONE_ROAD = Math.PI / 9;
const MOST_ROADS = 6;

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
const along = (bearing: number, radius: number): Point => {
  const [x, y] = direction(bearing);
  return [x * radius, y * radius];
};
const turn = (a: number, b: number) => {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
};

/** The point `s` metres along a line, held at its ends. */
function pointAlong(points: readonly Point[], lengths: ArrayLike<number>, s: number): Point {
  let i = 1;
  while (i < points.length - 1 && lengths[i] < s) i++;
  const span = lengths[i] - lengths[i - 1];
  const t = span > 0 ? clamp((s - lengths[i - 1]) / span, 0, 1) : 0;
  const a = points[i - 1];
  const b = points[i];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** A line at the spot: how near it passes and where it lies `reach` metres either way; null past an end. */
function passing(points: readonly Point[], spot: Point, reach: number) {
  if (points.length < 2) return null;
  const hit = nearestOnPolyline(points, spot[0], spot[1]);
  const lengths = arcLengths(points);
  const i = hit.segment;
  const at = lengths[i] + (lengths[i + 1] - lengths[i]) * hit.t;
  const total = lengths[points.length - 1];
  const near = pointAlong(points, lengths, at);
  const bearingTo = (s: number) => {
    const p = pointAlong(points, lengths, s);
    return angleOf(p[0] - spot[0], p[1] - spot[1]);
  };
  return {
    distance: hit.distance,
    near,
    segment: i,
    back: at > reach / 2 ? bearingTo(at - reach) : null,
    on: total - at > reach / 2 ? bearingTo(at + reach) : null,
  };
}

/** The river, or two where one joins the other at the spot, as they cross the town's sheet. Widest first. */
function riversAt(model: LandModel, spot: Point): NonNullable<TownSite["rivers"]> {
  const step = model.grid.step;
  const found = model.rivers.flatMap((river) => {
    if (river.brook) return [];
    const pass = passing(river.points, spot, ALONG_STEPS * step);
    if (!pass || pass.distance > REACH_STEPS * step) return [];
    return [{ river, pass, flow: river.flow[pass.segment] }];
  });
  found.sort((a, b) => b.flow - a.flow || (a.river.id < b.river.id ? -1 : 1));
  const main = found[0];
  if (!main) return [];

  const width = (flow: number) => Math.round(clamp(2.5 * Math.sqrt(flow), 16, 90));
  const named = (river: LandRiver) => river.name && { name: river.name.startsWith("The ") ? river.name : `River ${river.name}` };
  const { pass } = main;
  // A river that starts or ends at the place still crosses the town: straight on from the way it has.
  const from = pass.back ?? (pass.on ?? 0) + Math.PI;
  const to = pass.on ?? from + Math.PI;
  const [ax, ay] = direction(from);
  const [bx, by] = direction(to);
  // Across the flow, turned toward the side the river lies on.
  let [nx, ny] = [-(by - ay), bx - ax];
  const length = Math.sqrt(nx * nx + ny * ny);
  [nx, ny] = length > 0 ? [nx / length, ny / length] : [-by, bx];
  if (nx * (pass.near[0] - spot[0]) + ny * (pass.near[1] - spot[1]) < 0) [nx, ny] = [-nx, -ny];
  const off = clamp(pass.distance / 10, BESIDE.least, BESIDE.most);
  const via: Point = [nx * off, ny * off];

  const rivers: NonNullable<TownSite["rivers"]> = [
    { enter: along(from, RIVER_EXIT), via, leave: along(to, RIVER_EXIT), width: width(main.flow), ...named(main.river) },
  ];
  const joining = found.slice(1).find(({ river }) => river.joins === main.river.id);
  if (joining && joining.pass.back !== null) {
    rivers.push({ enter: along(joining.pass.back, RIVER_EXIT), leave: via, width: width(joining.flow), ...named(joining.river) });
  }
  return rivers;
}

/** The ways the land's roads come in by, at the year the land shows, the greatest first. */
function roadsAt(model: LandModel, spot: Point, growth: number): NonNullable<TownSite["roads"]> {
  const step = model.grid.step;
  const ways = model.roads.flatMap((road) => {
    if (road.born > growth) return [];
    const pass = passing(road.points, spot, ALONG_STEPS * step);
    if (!pass || pass.distance > REACH_STEPS * step) return [];
    const cls = growth >= road.since[pass.segment] ? road.cls : 0;
    return [pass.back, pass.on].flatMap((bearing) => (bearing === null ? [] : [{ bearing, cls }]));
  });
  ways.sort((a, b) => b.cls - a.cls || a.bearing - b.bearing);
  const kept: typeof ways = [];
  for (const way of ways) if (kept.length < MOST_ROADS && kept.every((held) => turn(held.bearing, way.bearing) > ONE_ROAD)) kept.push(way);
  // The one highway, where there is one, is the town's High Street.
  const highway = kept[0]?.cls === 2 ? kept[0] : null;
  return kept.map((way) => ({ bearing: way.bearing, ...(way === highway && { name: "High" }) }));
}

/** Grid nodes of water up to which a lake lies whole on a town's sheet. */
const SMALL_LAKE = 3;

/** The side the sea or a lake is on, when the place stands on it. */
function shoreAt(model: LandModel, spot: Point): TownLand["sea"] {
  const { grid } = model;
  const reach = REACH_STEPS * grid.step;
  let [sx, sy, nearest] = [0, 0, Infinity];
  let closest: Point = spot;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const i = nodeOf(grid, spot[0] + dx * grid.step, spot[1] + dy * grid.step);
      const [x, y] = [nodeX(grid, i), nodeY(grid, i)];
      if (grid.height[i] > 0 && !inLake(model.lakes, x, y)) continue;
      const d = Math.sqrt((x - spot[0]) * (x - spot[0]) + (y - spot[1]) * (y - spot[1]));
      if (d > reach || d === 0) continue;
      sx += (x - spot[0]) / d;
      sy += (y - spot[1]) / d;
      if (d < nearest) [nearest, closest] = [d, [x, y]];
    }
  }
  if (sx === 0 && sy === 0) return undefined;
  // The nearest water says which it is.
  const lake = model.lakes.find((l) => inLake([l], closest[0], closest[1]));
  return {
    bearing: angleOf(sx, sy),
    distance: Math.round(clamp((nearest / reach) * SHORE.most, SHORE.least, SHORE.most)),
    ...(lake && { lake: lake.nodes <= SMALL_LAKE ? "small" : "great" }),
  };
}

function groundAt(model: LandModel, spot: Point): { land: TownLand; greenery: number } {
  const { grid } = model;
  let ridge = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) ridge = Math.max(ridge, grid.ridge[nodeOf(grid, spot[0] + dx * grid.step, spot[1] + dy * grid.step)]);
  }
  const here = nodeOf(grid, spot[0], spot[1]);
  const wetness = grid.wetness[here];
  const form = ridge >= 0.45 ? "mountains" : ridge >= 0.15 || grid.height[here] >= 350 ? "hills" : null;
  const wet = Math.round(clamp((wetness - 0.75) * 4, 0, 1) * 100) / 100;
  // Frozen ground is thin whatever falls on it.
  const greenery = grid.warmth[here] < 0.2 ? 0.15 : Math.round(clamp(0.1 + 0.8 * wetness, 0.1, 0.8) * 100) / 100;
  return { land: { ...(form && { form }), ...(wet > 0 && { wet }) }, greenery };
}

/** What the town at a spot takes from the land; null when the place is nowhere on it. */
export function landHandoff(model: LandModel, spot: HandoffSpot, growth: number): TownHandoff | null {
  const name = spot.name.trim().toLowerCase();
  const namesake = spot.at
    ? null
    : model.settlements.filter((s) => s.name.toLowerCase() === name).sort((a, b) => b.tier - a.tier || (a.id < b.id ? -1 : 1))[0];
  const at: Point | null = spot.at ?? (namesake ? [namesake.x, namesake.y] : null);
  if (!at) return null;
  // The river and the roads a town takes are the ones the map draws.
  const drawn = { ...regionModel(model), grid: drawnGrid(model) };
  const rivers = riversAt(drawn, at);
  const roads = roadsAt(drawn, at, growth);
  const sea = shoreAt(drawn, at);
  const { land, greenery } = groundAt(drawn, at);
  return {
    // An empty river list says the land has none here; no roads at all is left to the town.
    site: { rivers, ...(roads.length > 0 && { roads }) },
    land: { ...land, ...(sea && { sea }) },
    greenery,
  };
}
