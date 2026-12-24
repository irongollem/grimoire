/*
 * A square of a rolled town as plain geometry, for the Cartographer to draw (#1456 story 17). It reads the town as
 * the ink does at the same moment, in the frame's cells. Yards are bounded by fences or hedges with a gap for the
 * gate, the outskirts' hedges and the cliffs come across as bounds, jetties as planked piers with edges on their
 * water sides, bridges have those edges down both sides, quays and moles are paving, and streets carry their names
 * (#1465).
 *
 * Left out: boats, mill wheels, mounds, graves, field strips, gatehouses and roofs; the names of squares, waters and
 * districts; a gate in a yard's fence (it is a gap); and what only the drawing does to a town (culture, and a
 * decline's look). Decline is taken as far as it changes what stands: the same houses, landmarks, wall pieces,
 * towers and bridges fall as on the drawing. A fallen house or landmark is its walls with gaps, with no floor and
 * no door; the Cartographer has no "broken wall" of its own. A fallen house has no yard bound, and a fallen or
 * burned landmark no jetty. Faded roads and overgrowth are not cut.
 *
 * Fire and flood are taken as far as they change the ground: a burned house is a ruin, a landmark in the burn keeps
 * its walls and loses its floor, burned trees, hedges and yard bounds are gone, and flooded ground is water, with no
 * street, hedge or crest over it. A house that is only scorched or stands in water comes across whole. Ash, debris
 * and smoke are not cut.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { causeOf, landmarkFalls, towerFalls } from "@/mapwright/lib/ink/decline";
import { gapSkips, houseState, houseWhere } from "@/mapwright/lib/ink/declineBuildings";
import { coreOf } from "@/mapwright/lib/ink/declineCore";
import { harmOf, type Harm } from "@/mapwright/lib/ink/harm";
import { breakWall, bridgeBroken, wallStands } from "@/mapwright/lib/ink/declineLand";
import { dryIn } from "@/mapwright/lib/ink/inkCliffs";
import { frameOrigin, METRES_PER_SQUARE, type CutFrame } from "@/mapwright/lib/cut/frame";
import { cornered } from "@/mapwright/lib/ink/inkGeometry";
import { unnamedPlaces } from "@/mapwright/lib/ink/unnamedPlaces";
import { chaikin, nearestOnSegment, subdivide } from "@/mapwright/lib/polyline";
import { quantise } from "@/mapwright/lib/town/params";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import type { Cliff } from "@/mapwright/lib/strokes";
import { valueNoise2 } from "@/mapwright/lib/town/valueNoise";
import { roadRunsAt, townAt } from "@/mapwright/lib/town/view";
import { direction } from "@/mapwright/lib/trig";
import type { BoundKind } from "@/types/dungeonMap.types";
import type { CutBuilding, CutLine, CutMaterial, CutPoint, CutSurface, CutSurfaceKind, SiteCut } from "@/cartographer/public/lib/siteCut.types";
import { ROAD_CLASSES, ROAD_WIDTHS, TREE_KINDS, type Building, type Label, type Road, type TownModel, type TownRecipe, type Wall } from "@/mapwright/public/town";
import type { Decline, DeclineCause } from "@/mapwright/public/ink";
import type { Point, Scar, Seed } from "@/mapwright/public/types";
import { nameKey, nameKeys } from "@/mapwright/public/nameKey";

export interface CutOptions {
  seed: Seed;
  /** The drawing hand's `cornerJitter`, in metres. */
  cornerJitter: number;
  pins: TownRecipe["pins"];
  /** How far the town has fallen, and why; absent is a town that stands. */
  decline?: Decline;
  cause?: DeclineCause;
  /** Quarters the DM painted burned or flooded. */
  scars?: readonly Scar[];
  /** Names the battle map is not to be lettered with (`InkOptions.unlettered`). */
  unlettered?: readonly string[];
  /** The crests the drawing inks: the recipe's brushed cliffs and the model's crags, high ground on their left. */
  cliffs?: readonly Cliff[];
}

export interface CutCounts {
  /** Stretches of street and lane, bridges included. */
  streets: number;
  water: number;
  yards: number;
  buildings: number;
  /** Town walls, gates, enclosures and towers. */
  lines: number;
  trees: number;
  props: number;
  labels: number;
  /** Fences, hedges, cliff and pier edges. */
  bounds: number;
  /** Street names. */
  names: number;
}

export interface CutAnswer {
  cut: SiteCut;
  /** Names to call the cut after, best first. */
  anchors: string[];
  counts: CutCounts;
}

const WIDTH_STAGE = stage("cut.width");
const BOUND_STAGE = stage("cut.bound");
/** A yard's side this near the house is its wall, and needs no fence. */
const HOUSE_SIDE = 1;
/** The way into a yard: one square. */
const YARD_GAP = METRES_PER_SQUARE;
/** How far off a jetty's side the water is looked for. */
const PIER_PROBE = 0.5;
/** Water deeper than this is over the ground, as `hurtOf` has a house awash. */
const WET = 0.1;
/** The floodwater is laid in rows this far apart, in cells, so that dry ground inside it stays dry. */
const FLOOD_ROW = 0.5;

/**
 * Flooded ground as rows of wet stretches. Not as rings: the Cartographer unions a surface's rings, which would fill
 * every dry island.
 */
function floodRows(harm: Harm, [ox, oy]: Point, squares: number): { points: CutPoint[]; widths: number[] }[] {
  const out: { points: CutPoint[]; widths: number[] }[] = [];
  const last = Math.round(squares / FLOOD_ROW);
  for (let row = 0; row <= last; row++) {
    const y = row * FLOOD_ROW;
    let from: number | null = null;
    for (let col = 0; col <= last + 1; col++) {
      const x = col * FLOOD_ROW;
      const wet = col <= last && harm.depth(ox + x * METRES_PER_SQUARE, oy + y * METRES_PER_SQUARE) > WET;
      if (wet) from ??= x;
      else if (from !== null) {
        out.push({ points: [[from, y], [x - FLOOD_ROW / 2, y]], widths: [FLOOD_ROW * 1.5, FLOOD_ROW * 1.5] });
        from = null;
      }
    }
  }
  return out;
}

/** A street's edge is never ruled: its width wanders by this share, this many metres a swell, sampled this often. */
const WIDTH_WANDER = 0.12;
const WIDTH_SWELL = 6;
const STEP = 2;
/** Metres round the frame within which lines are kept, so that what crosses its edge is whole there. */
const MARGIN = 12;
/** A gate stands on its wall: a run further off than this has no gate of that name. */
const GATE_ON = 3;
/** The narrowest arch, so a gate on a trail can still be walked through. */
const LEAST_GATE = METRES_PER_SQUARE;
/** The way into a landmark's walled ward. */
const WARD_GATE = 2 * METRES_PER_SQUARE;
/** inkWalls' round tower. */
const TOWER_RADIUS = 4.2;
const TOWER_SIDES = 8;
const TURN = 6.283185307179586;
/** Parts of a landmark that are no building: what floats, what is a pier, and what is no more than a fitting. */
const NOT_BUILT = new Set(["boat", "mole", "jetty", "quay", "wheel", "well"]);

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const inBox = ([x, y]: Point, box: Box) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;

/** Whether the bounding box of the points reaches into the box. */
function reaches(points: readonly Point[], box: Box): boolean {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  }
  return x0 <= box.x1 && x1 >= box.x0 && y0 <= box.y1 && y1 >= box.y0;
}

/** The stretches of a line whose segments reach the box, each whole. */
function near(points: readonly Point[], box: Box): Point[][] {
  const runs: Point[][] = [];
  let run: Point[] | null = null;
  for (let i = 1; i < points.length; i++) {
    if (!reaches([points[i - 1], points[i]], box)) run = null;
    else if (run) run.push(points[i]);
    else runs.push((run = [points[i - 1], points[i]]));
  }
  return runs;
}

/** The nearest point of a line, how far along the line it lies and how far off the point is. */
function foot(line: readonly Point[], [x, y]: Point): { away: number; along: number; at: Point } {
  let best = { away: Infinity, along: 0, at: line[0] };
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.sqrt(dx * dx + dy * dy);
    const hit = nearestOnSegment(a, b, x, y);
    if (hit.distance < best.away) best = { away: hit.distance, along: walked + length * hit.t, at: [a[0] + dx * hit.t, a[1] + dy * hit.t] };
    walked += length;
  }
  return best;
}

const lengthOf = (line: readonly Point[]) =>
  line.slice(1).reduce((sum, [x, y], i) => sum + Math.sqrt((x - line[i][0]) * (x - line[i][0]) + (y - line[i][1]) * (y - line[i][1])), 0);

/** The piece of a line between two distances along it. */
function slice(line: readonly Point[], from: number, to: number): Point[] {
  const out: Point[] = [];
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const length = lengthOf([a, b]);
    const at = (s: number): Point => {
      const t = length > 0 ? (s - walked) / length : 0;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    if (walked + length > from && walked < to) {
      if (out.length === 0) out.push(at(Math.max(from, walked)));
      out.push(at(Math.min(to, walked + length)));
    }
    walked += length;
  }
  return out;
}

/** The unbroken stretches of a line whose points all pass, each of two points or more. */
function runsWhere(run: readonly Point[], keep: (point: Point) => boolean): Point[][] {
  const out: Point[][] = [[]];
  for (const point of run) {
    if (keep(point)) out[out.length - 1].push(point);
    else if (out[out.length - 1].length) out.push([]);
  }
  return out.filter((piece) => piece.length > 1);
}

/** The sides of a ring, in order, as lines; null is a side or a stretch left open. Those that touch are one line. */
function chainRing(pieces: readonly (readonly Point[] | null)[]): Point[][] {
  const open = pieces.indexOf(null);
  // Start after an opening, so a line that runs over the ring's seam stays whole.
  const order = open < 0 ? pieces : [...pieces.slice(open + 1), ...pieces.slice(0, open + 1)];
  const out: Point[][] = [];
  let run: Point[] | null = null;
  for (const piece of order) {
    if (!piece) run = null;
    else if (run) run.push(...piece.slice(1));
    else out.push((run = [...piece]));
  }
  return out;
}

/** Pieces of one street, joined wherever one ends where another does. */
function joined(pieces: readonly Point[][]): Point[][] {
  const same = ([ax, ay]: Point, [bx, by]: Point) => ax === bx && ay === by;
  const out: Point[][] = [];
  for (let piece of pieces) {
    for (let i = 0; i < out.length; i++) {
      const held = out[i];
      const ways = [piece, [...piece].reverse()];
      const after = ways.find((way) => same(held[held.length - 1], way[0]));
      const before = ways.find((way) => same(way[way.length - 1], held[0]));
      if (!after && !before) continue;
      piece = after ? [...held, ...after.slice(1)] : [...before!, ...held.slice(1)];
      out.splice(i, 1);
      i = -1;
    }
    out.push(piece);
  }
  return out;
}

/** How far a point is from a ring's ground: nothing inside it. */
function offRing(ring: readonly Point[], [x, y]: Point): number {
  if (pointInRing(ring, x, y)) return 0;
  return Math.min(...ring.map((a, i) => nearestOnSegment(a, ring[(i + 1) % ring.length], x, y).distance));
}

/** A wall's run cut at its gates into wall, arch and wall. A ring broken at its seam is cut on both sides of it. */
function atGates(run: readonly Point[], gates: readonly { at: Point; width: number }[]): { type: "wall" | "arch"; points: Point[] }[] {
  const total = lengthOf(run);
  const [first, last] = [run[0], run[run.length - 1]];
  const closed = first[0] === last[0] && first[1] === last[1];
  const open: [number, number][] = [];
  for (const gate of gates) {
    const hit = foot(run, gate.at);
    if (hit.away > GATE_ON) continue;
    const [from, to] = [hit.along - gate.width / 2, hit.along + gate.width / 2];
    open.push([Math.max(0, from), Math.min(total, to)]);
    if (closed && from < 0) open.push([total + from, total]);
    if (closed && to > total) open.push([0, to - total]);
  }
  open.sort((a, b) => a[0] - b[0]);
  const out: { type: "wall" | "arch"; points: Point[] }[] = [];
  const piece = (type: "wall" | "arch", from: number, to: number) => {
    if (to - from > 0.01) out.push({ type, points: slice(run, from, to) });
  };
  let done = 0;
  for (const [from, to] of open) {
    if (to <= done) continue;
    piece("wall", done, from);
    piece("arch", Math.max(done, from), to);
    done = to;
  }
  piece("wall", done, total);
  return out;
}

/** The middle of a ring's side that is nearest a road, clear of the towers at its corners. */
function sideByRoad(ring: readonly Point[], nearestRoad: (from: Point) => Point | null): Point {
  const sides = ring.map(([x, y], i): { at: Point; away: number } => {
    const [bx, by] = ring[(i + 1) % ring.length];
    const at: Point = [(x + bx) / 2, (y + by) / 2];
    const road = nearestRoad(at);
    return { at, away: road ? (road[0] - at[0]) * (road[0] - at[0]) + (road[1] - at[1]) * (road[1] - at[1]) : 0 };
  });
  return sides.reduce((best, side) => (side.away < best.away ? side : best)).at;
}

/** The width of the road a gate is for, at its widest at `t`. */
function gateWidth(model: TownModel, t: number, gate: Wall["gates"][number]): number {
  const road = model.roads.find((r) => r.id === gate.road);
  const classes = road ? roadRunsAt(road, t).map((run) => ROAD_CLASSES.indexOf(run.roadClass)) : [];
  return Math.max(LEAST_GATE, classes.length > 0 ? ROAD_WIDTHS[Math.max(...classes)] : 0);
}

const closedRing = (ring: readonly Point[]): Point[] => [...ring, ring[0]];

const roundTower = ([x, y]: Point): Point[] =>
  closedRing(
    Array.from({ length: TOWER_SIDES }, (_, i): Point => {
      const [c, s] = direction((i / TOWER_SIDES) * TURN);
      return [x + c * TOWER_RADIUS, y + s * TOWER_RADIUS];
    }),
  );

/** The edge of a ring whose middle is nearest a point; the first when there is none. */
function nearestEdge(ring: readonly Point[], to: Point | null): number {
  if (!to) return 0;
  const away = ring.map(([x, y], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    const [dx, dy] = [(x + bx) / 2 - to[0], (y + by) / 2 - to[1]];
    return dx * dx + dy * dy;
  });
  return away.indexOf(Math.min(...away));
}

/** The last text in force: `townAt` has left one. */
const textOf = (label: Label) => label.texts[label.texts.length - 1].text;

export function cutTown(model: TownModel, t: number, frame: CutFrame, { seed, cornerJitter, pins, decline = "none", cause, scars, unlettered, cliffs = [] }: CutOptions): CutAnswer {
  // What a place was made of goes nameless, as on the kept picture.
  const town = unnamedPlaces(townAt(model, t), pins);
  const [ox, oy] = frameOrigin(frame);
  const side = frame.squares * METRES_PER_SQUARE;
  const square: Box = { x0: ox, y0: oy, x1: ox + side, y1: oy + side };
  const box: Box = { x0: ox - MARGIN, y0: oy - MARGIN, x1: square.x1 + MARGIN, y1: square.y1 + MARGIN };
  const centre: Point = [frame.cx, frame.cy];
  const cell = ([x, y]: Point): CutPoint => [(x - ox) / METRES_PER_SQUARE, (y - oy) / METRES_PER_SQUARE];
  const cells = (points: readonly Point[]) => points.map(cell);
  const wobbled = (ring: readonly Point[]) => cornered(ring, cornerJitter, seed);
  const why = causeOf(decline, cause);
  // From the whole model, as on the drawing, so the frame cannot change what burned.
  const harm = harmOf(model, t, { decline, cause: why, scars });
  const fall = { decline, cause: why, core: why && coreOf(model), harm };
  const flooded = ([x, y]: Point) => !!harm?.flood && harm.depth(x, y) > WET;
  const burned = ([x, y]: Point) => !!harm?.fire && harm.burn(x, y) >= 0.5;

  const surfaces = new Map<string, CutSurface>();
  const surface = (kind: CutSurfaceKind, name: string): CutSurface => {
    let found = surfaces.get(name);
    if (!found) surfaces.set(name, (found = { kind, name, rings: [], strokes: [] }));
    return found;
  };
  /** The stretches of a line above the water: a flooded street is water, and a street surface would lie over it. */
  const dry = (run: Point[]): Point[][] => runsWhere(run, (point) => !flooded(point));
  const stroke = (kind: CutSurfaceKind, name: string, line: readonly Point[], width: number) => {
    const runs = near(subdivide(line, STEP), box);
    for (const run of name === "Bridges" ? runs : runs.flatMap(dry)) {
      // A bridge is built: its edges are ruled, and its sides run along them.
      const give = name === "Bridges" ? 0 : WIDTH_WANDER;
      surface(kind, name).strokes.push({
        points: cells(run),
        widths: run.map(([x, y]) => {
          const wander = valueNoise2(seed, WIDTH_STAGE, x / WIDTH_SWELL, y / WIDTH_SWELL) * 2 - 1;
          return (width * (1 + give * wander)) / METRES_PER_SQUARE;
        }),
      });
    }
  };
  const area = (kind: CutSurfaceKind, name: string, ring: readonly Point[]) => {
    if (ring.length >= 3 && reaches(ring, box)) surface(kind, name).rings.push(cells(ring));
  };

  // The roads as `inkRoads` runs them: a bridge's own road is drawn as its bridge.
  for (const road of town.roads) {
    if (road.kind === "bridge") continue;
    for (const run of roadRunsAt(road, t)) {
      const line = run.points.length > 2 ? chaikin(run.points, 2) : run.points;
      const cls = ROAD_CLASSES.indexOf(run.roadClass);
      const paved = cls >= ROAD_CLASSES.indexOf("street");
      stroke(paved ? "street" : "lane", paved ? "Streets" : "Lanes", line, ROAD_WIDTHS[cls]);
    }
  }
  for (const body of town.water) {
    // The model repeats a ring's first point; the cut's rings are closed without it.
    for (const ring of body.area) area("water", "Water", ring.slice(0, -1));
  }
  for (const field of town.outskirts.fields) area("yard", "Fields", wobbled(field.ring));
  for (const lot of town.lots) if (lot.garden) area("yard", "Yards", wobbled(lot.garden.ring));
  for (const place of town.squares) {
    const now = place.stages[place.stages.length - 1];
    if (now && !(now.kind === "market" && flooded(ringCentroid(now.ring)))) area(now.kind === "market" ? "street" : "yard", now.kind === "market" ? "Market square" : "Green", wobbled(now.ring));
  }

  if (harm?.flood) {
    const strokes = floodRows(harm, [ox, oy], frame.squares);
    if (strokes.length) surface("water", "Floodwater").strokes.push(...strokes);
  }

  const landmarkNames = new Map(town.labels.filter((label) => label.kind === "landmark").map((label) => [label.ref, label]));
  const buildings: CutBuilding[] = [];
  type Kind = Pick<CutBuilding, "landmark" | "ruined">;
  const building = (id: string, name: string, material: CutMaterial, parts: readonly Point[][], door: () => Point | null, kind: Kind = {}) => {
    if (parts.length === 0 || !parts.some((ring) => reaches(ring, square))) return;
    const at = door();
    buildings.push({ id, name, material, rings: parts.map((ring) => cells(wobbled(ring))), door: at && cell(at), ...kind });
  };
  const lines: CutLine[] = [];
  const line = (material: CutMaterial, type: "wall" | "door" | "arch", points: readonly Point[]) => {
    for (const run of near(points, box)) lines.push({ material, type, points: cells(run) });
  };
  /**
   * A fallen building: each part's walls less the edges that fell. A part that lost none of them loses the one
   * nearest its door, so no ruin is a sealed room. Answers whether any wall of it still stands on the square.
   */
  const ruin = (material: CutMaterial, id: (part: number) => string, parts: readonly Point[][], door: Point | null, holds?: number): boolean => {
    let stands = false;
    parts.forEach((ring, part) => {
      const gaps = gapSkips(decline, id(part), ring.length, holds) ?? ring.map((_, i) => i === nearestEdge(ring, door));
      const walls = wobbled(ring);
      walls.forEach((from, i) => {
        if (gaps[i]) return;
        const to = walls[(i + 1) % walls.length];
        line(material, "wall", [from, to]);
        stands ||= reaches([from, to], square);
      });
    });
    return stands;
  };
  const bounds: CutLine[] = [];
  const bound = (type: BoundKind, points: readonly Point[]) => {
    for (const run of near(points, box)) bounds.push({ type, points: cells(run) });
  };
  const roads = new Map<string, Road>(model.roads.map((road) => [road.id, road]));
  for (const bridge of town.bridges) {
    // A ford is the road running into the water, so it needs nothing laid over it.
    if (bridge.stages[bridge.stages.length - 1]?.kind !== "bridge") continue;
    const road = roads.get(bridge.road);
    const classes = road ? roadRunsAt(road, t).map((run) => ROAD_CLASSES.indexOf(run.roadClass)) : [];
    const width = ROAD_WIDTHS[Math.max(1, ...classes)];
    const along = (share: number): Point => [bridge.a[0] + (bridge.b[0] - bridge.a[0]) * share, bridge.a[1] + (bridge.b[1] - bridge.a[1]) * share];
    // A broken bridge is a stub from each bank, the middle gone, as it is drawn.
    const spans = bridgeBroken(fall, bridge.id, along(0.5)) ? [[0, 0.3], [0.7, 1]] : [[0, 1]];
    for (const [from, to] of spans) {
      const [p, q] = [along(from), along(to)];
      stroke("street", "Bridges", [p, q], width);
      // The model does not say what a bridge is made of, so its sides are a pier's: each with the water on its right,
      // the ends open, and nothing that could shut the road.
      const length = lengthOf([p, q]);
      if (length === 0) continue;
      const [nx, ny] = [((p[1] - q[1]) / length) * (width / 2), ((q[0] - p[0]) / length) * (width / 2)];
      bound("pier", [[p[0] + nx, p[1] + ny], [q[0] + nx, q[1] + ny]]);
      bound("pier", [[q[0] - nx, q[1] - ny], [p[0] - nx, p[1] - ny]]);
    }
  }
  const lots = new Map(town.lots.map((lot) => [lot.id, lot]));
  /** The houses that are no shell, by their lot: only their yards are kept up. */
  const lived = new Map<string, Building[]>();
  for (const house of town.buildings) {
    const front = lots.get(house.lot)?.frontage;
    const parts = house.parts.map((part) => part.ring);
    const door: Point | null = front ? [(front[0][0] + front[1][0]) / 2, (front[0][1] + front[1][1]) / 2] : null;
    const name = house.use === "farm" ? "Farmhouse" : "House";
    if (houseState(decline, house.id, houseWhere(fall, house)) !== "shell") {
      lived.set(house.lot, [...(lived.get(house.lot) ?? []), house]);
      building(house.id, name, "timber", parts, () => door);
    } else if (ruin("timber", () => house.id, parts, door)) building(house.id, name, "timber", parts, () => null, { ruined: true });
  }

  // A yard's bound lies on the edge of the yard as it is painted, with a gap on the side toward the street.
  for (const lot of town.lots) {
    const houses = lived.get(lot.id);
    if (!lot.garden || !houses || !reaches(lot.garden.ring, box)) continue;
    const raw = lot.garden.ring;
    const ring = wobbled(raw);
    const middle = (of: readonly Point[], i: number): Point => [(of[i][0] + of[(i + 1) % of.length][0]) / 2, (of[i][1] + of[(i + 1) % of.length][1]) / 2];
    const sides = ring.map((a, i): Point[] | null => {
      const mid = middle(raw, i);
      const walled = houses.some((house) => house.parts.some((part) => offRing(part.ring, mid) <= HOUSE_SIDE));
      return walled || flooded(mid) || burned(mid) ? null : [a, ring[(i + 1) % ring.length]];
    });
    const [front, far] = lot.frontage;
    const street: Point = [(front[0] + far[0]) / 2, (front[1] + far[1]) / 2];
    let gate = -1;
    let away = Infinity;
    sides.forEach((side, i) => {
      if (!side) return;
      const hit = nearestOnSegment(side[0], side[1], street[0], street[1]).distance;
      if (hit < away) [gate, away] = [i, hit];
    });
    const pieces = sides.flatMap((side, i): (Point[] | null)[] => {
      if (!side || i !== gate) return [side];
      const length = lengthOf(side);
      const from = Math.max(0, Math.min(length - YARD_GAP, nearestOnSegment(side[0], side[1], street[0], street[1]).t * length - YARD_GAP / 2));
      const before = slice(side, 0, from);
      const after = slice(side, from + YARD_GAP, length);
      return [...(from > 0.01 ? [before] : []), null, ...(length - from - YARD_GAP > 0.01 ? [after] : [])];
    });
    const [x, y] = ringCentroid(raw);
    const rough = houses.some((house) => house.zone === "farm" || house.zone === "outer");
    const kind = rough && rand01(seed, BOUND_STAGE, quantise(x), quantise(y)) < 0.5 ? "hedge" : "fence";
    for (const run of chainRing(pieces)) bound(kind, run);
  }

  for (const hedge of town.outskirts.hedges) {
    if (hedge.points.length < 2) continue;
    for (const run of runsWhere(subdivide(chaikin(hedge.points, 1), STEP), (point) => !flooded(point) && !burned(point))) bound("hedge", run);
  }
  const dryGround = dryIn(town);
  for (const crest of cliffs) {
    if (!reaches(crest.points, box)) continue;
    for (const run of runsWhere(crest.points, (point) => dryGround(point) && !flooded(point))) bound("cliff", run);
  }

  const inWater = ([x, y]: Point) => town.water.some((body) => body.area.some((ring) => pointInRing(ring, x, y)));
  /** A jetty's sides that stand over water, each run with the water on its right. */
  const pierEdges = (ring: readonly Point[]) => {
    const turning = ring.reduce((sum, [x, y], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * y, 0);
    // Turned so that the outside is on the right of every side.
    const round = turning > 0 ? [...ring].reverse() : ring;
    const sides = round.map((a, i): Point[] | null => {
      const b = round[(i + 1) % round.length];
      const length = lengthOf([a, b]);
      if (length === 0) return null;
      const off = PIER_PROBE / length;
      return inWater([(a[0] + b[0]) / 2 - (b[1] - a[1]) * off, (a[1] + b[1]) / 2 + (b[0] - a[0]) * off]) ? [a, b] : null;
    });
    for (const run of chainRing(sides)) bound("pier", run);
  };

  const standingTowers = (material: CutMaterial, towers: readonly Point[]) => {
    // As `towerFell` on the drawing: under the fire cause stone towers stand.
    for (const tower of towers) if (harm?.cause === "fire" || !towerFalls(decline, tower[0], tower[1])) line(material, "wall", roundTower(tower));
  };
  const props: SiteCut["props"] = [];
  const ways = town.roads.flatMap((road) => roadRunsAt(road, t).map((run) => run.points));
  const nearestRoad = (from: Point): Point | null => {
    let best: ReturnType<typeof foot> | null = null;
    for (const way of ways) {
      const hit = foot(way, from);
      if (!best || hit.away < best.away) best = hit;
    }
    return best?.at ?? null;
  };
  for (const mark of town.landmarks) {
    const now = mark.stages[mark.stages.length - 1];
    if (mark.kind === "well") {
      if (inBox(mark.at, square)) props.push({ kind: "well", at: cell(mark.at) });
      continue;
    }
    const born = now.parts.filter((part) => part.born <= t);
    const parts = born.filter((part) => !NOT_BUILT.has(part.role)).map((part) => part.ring);
    const label = landmarkNames.get(mark.id);
    const name = label ? textOf(label) : mark.kind.charAt(0).toUpperCase() + mark.kind.slice(1);
    // 0.5: how well a fallen landmark's walls hold on the drawing.
    // Fire guts a stone landmark: its walls stand whole, and there is no floor to walk in under.
    const gutted = burned(mark.at);
    for (const part of born) {
      if (part.role === "jetty" && !landmarkFalls(decline, mark.id) && !gutted) {
        const ring = wobbled(part.ring);
        area("pier", "Pier", ring);
        pierEdges(ring);
      }
      // Stone meeting the water, with no edge of its own.
      if ((part.role === "quay" || part.role === "mole") && !flooded(ringCentroid(part.ring))) area("street", "Quay", wobbled(part.ring));
    }
    if (!landmarkFalls(decline, mark.id) && !gutted) building(mark.id, name, "stone", parts, () => nearestRoad(mark.at), { landmark: true });
    else if (ruin("stone", (part) => `landmark:${mark.id}:${part}`, parts, nearestRoad(mark.at), landmarkFalls(decline, mark.id) ? 0.5 : 1)) {
      building(mark.id, name, "stone", parts, () => null, { landmark: true, ruined: true });
    }
    if (now.enclosure) {
      const material = now.enclosure.kind === "curtain" ? "stone" : "timber";
      const gate = { at: sideByRoad(now.enclosure.ring, nearestRoad), width: WARD_GATE };
      for (const piece of atGates(wobbled(closedRing(now.enclosure.ring)), [gate])) line(material, piece.type, piece.points);
      if (material === "stone") standingTowers(material, now.enclosure.towers);
    }
  }
  for (const wall of town.walls) {
    const material = wall.kind === "stone" ? "stone" : "timber";
    const gates = wall.gates.map((gate) => ({ at: gate.at, width: gateWidth(model, t, gate) }));
    for (const run of wallStands(fall, wall) ? wall.runs : breakWall(fall, wall).runs) {
      if (run.length < 2) continue;
      for (const piece of atGates(wobbled(run), gates)) line(material, piece.type, piece.points);
    }
    if (material === "stone") standingTowers(material, wall.towers);
  }

  const trees: SiteCut["trees"] = [];
  const grown = town.outskirts.trees;
  for (let i = 0; i < grown.length; i += 6) {
    const at: Point = [grown[i], grown[i + 1]];
    if (inBox(at, square) && !burned(at)) trees.push({ at: cell(at), radius: grown[i + 2] / METRES_PER_SQUARE, kind: TREE_KINDS[grown[i + 5]] });
  }

  // Only landmarks are lettered on a battle map.
  const labels: SiteCut["labels"] = [];
  const hidden = nameKeys(unlettered);
  for (const mark of town.landmarks) {
    const label = landmarkNames.get(mark.id);
    if (label && !hidden.has(nameKey(textOf(label))) && inBox(mark.at, square)) labels.push({ text: textOf(label), at: cell(mark.at) });
  }

  // One name a street, along its longest stretch on the square.
  const names: SiteCut["names"] = [];
  for (const label of town.labels) {
    if (label.kind !== "street" || hidden.has(nameKey(textOf(label)))) continue;
    const pieces = town.roads
      .filter((road) => road.way === label.ref)
      .flatMap((road) => roadRunsAt(road, t))
      .flatMap((run) => {
        const way = run.points.length > 2 ? chaikin(run.points, 2) : run.points;
        return runsWhere(subdivide(way, STEP), (point) => inBox(point, square) && !flooded(point));
      });
    const [longest] = joined(pieces).sort((a, b) => lengthOf(b) - lengthOf(a) || a[0][0] - b[0][0] || a[0][1] - b[0][1]);
    if (longest) names.push({ text: textOf(label), path: cells(longest) });
  }

  const found = [...surfaces.values()];
  const cut: SiteCut = { size: frame.squares, surfaces: found, buildings, lines: [...lines, ...bounds], trees, props, labels, names };
  const tally = (kind: CutSurfaceKind, of: (s: CutSurface) => number) => found.filter((s) => s.kind === kind).reduce((sum, s) => sum + of(s), 0);
  return {
    cut,
    anchors: anchorsOf(town, square, centre),
    counts: {
      streets: tally("street", (s) => s.strokes.length) + tally("lane", (s) => s.strokes.length),
      water: tally("water", (s) => s.rings.length),
      yards: tally("yard", (s) => s.rings.length),
      buildings: buildings.length,
      lines: lines.length,
      trees: trees.length,
      props: props.length,
      labels: labels.length,
      bounds: bounds.length,
      names: names.length,
    },
  };
}

/** The landmark the centre stands in, then the nearest named street, then every other name in the square. */
function anchorsOf(town: TownModel, square: Box, centre: Point): string[] {
  const named = new Map(town.labels.map((label) => [`${label.kind}:${label.ref}`, textOf(label)]));
  const stood = town.landmarks.flatMap((mark) => {
    const now = mark.stages[mark.stages.length - 1];
    const rings = [...now.parts.map((part) => part.ring), ...(now.enclosure ? [now.enclosure.ring] : [])];
    const name = named.get(`landmark:${mark.id}`);
    return name && rings.some((ring) => pointInRing(ring, centre[0], centre[1])) ? [name] : [];
  });
  const streets = town.roads
    .flatMap((road) => {
      const name = named.get(`street:${road.way}`);
      const runs = name ? near(road.points, square) : [];
      return runs.length > 0 ? [{ name: name as string, away: Math.min(...runs.map((run) => foot(run, centre).away)) }] : [];
    })
    .sort((a, b) => a.away - b.away);
  const marks = town.landmarks.filter((mark) => inBox(mark.at, square)).map((mark) => named.get(`landmark:${mark.id}`));
  const squares = town.squares
    .filter((place) => reaches(place.stages[place.stages.length - 1]?.ring ?? [], square))
    .map((place) => named.get(`square:${place.id}`));
  const all = [...stood, streets[0]?.name, ...marks, ...streets.map((s) => s.name), ...squares];
  return [...new Set(all.filter((name): name is string => !!name))];
}
