/*
 * The lettering of a town (#1456). Every id is keyed by a way or a position and every pick by seed and position,
 * so a name stays put when a slider moves and the order of the input arrays never shows. All `born` in here is
 * on the population clock.
 */
import { rand01, randInt, stage, type StageKey } from "@/mapwright/lib/hash";
import { arcLengths } from "@/mapwright/lib/polyline";
import { segmentHit } from "@/mapwright/lib/town/geom";
import {
  BELT_NAMES,
  DEDICATIONS,
  GUILDS,
  RIVERS,
  TOWN_FIRST,
  TOWN_LAST,
  TRADES,
  WARD_NAMES,
} from "@/mapwright/lib/town/nameParts";
import { idAt, MAX_BORN, quantise } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
import type { Label, Landmark, Road, Square, Wall, Ward, WaterBody } from "@/mapwright/public/town";
import type { Point, Seed } from "@/mapwright/public/types";

const ST_TOWN = stage("town.names.town");
const ST_RIVER = stage("town.names.river");
const ST_STREET = stage("town.names.street");
const ST_TEMPLE = stage("town.names.temple");
const ST_GUILD = stage("town.names.guildhall");
const ST_MILL = stage("town.names.mill");
const ST_WARD = stage("town.names.ward");

/** By road class: what a way is called once it has grown that far. */
const SUFFIXES = ["Track", "Lane", "Street", "Way"] as const;
/** Names the roads out of a crossing carry; kept even when another way has one too. */
const FIXED_STEMS = new Set(["Bridge", "High"]);
/** A way shorter than this, with no name of its own, gets no lettering. */
const NAMED_LENGTH = 140;
const BRIDGEFOOT_BEYOND = 60;
const BRIDGEFOOT_BORN = 0.7;
const BRIDGEFOOT_HALF_SPAN = 40;
/** How far from its seed a ward's name may reach where no neighbour bounds it: half the seed spacing. */
const WARD_REACH = 120;
/** Directions tried for a district's long axis, over half a turn; the first is level. */
const AXES = 16;
/** A span stops this share of the way to the edge. */
const SPAN_INSET = 0.85;
/** Further than any sheet. */
const FAR = 5000;

function pick<T>(list: readonly T[], seed: Seed, st: StageKey, at: Point, extra = 0): T {
  return list[randInt(seed, st, quantise(at[0]), quantise(at[1]), list.length, extra)];
}

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function mean(points: readonly Point[]): Point {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p[0];
    y += p[1];
  }
  return [x / points.length, y / points.length];
}

function label(
  id: string,
  kind: Label["kind"],
  priority: number,
  ref: string,
  texts: Label["texts"],
  at: Point | null,
  along: Point[] | null = null,
  span: Label["span"] = null,
): Label {
  const line = along && along.map(([x, y]): Point => [x, y]);
  return { id, kind, priority, ref, texts, at: at && [at[0], at[1]], along: line, span };
}

interface Way {
  id: string;
  /** The longest road of the way, the lower id on a tie. */
  main: Road;
  length: number;
  /** When the way first reached each class; only the classes it ever reaches. */
  reached: { born: number; highest: number }[];
}

function lengthOf(road: Road): number {
  const lengths = arcLengths(road.points);
  return lengths.length > 0 ? lengths[lengths.length - 1] : 0;
}

/** The ways that ever exist, oldest first, then by id. */
function waysOf(roads: readonly Road[]): Way[] {
  const grouped = new Map<string, Road[]>();
  for (const road of roads) {
    const group = grouped.get(road.way);
    if (group) group.push(road);
    else grouped.set(road.way, [road]);
  }
  const ways: Way[] = [];
  for (const [id, group] of grouped) {
    group.sort((a, b) => byText(a.id, b.id));
    let main = group[0];
    let longest = lengthOf(main);
    let length = 0;
    for (const road of group) {
      const own = lengthOf(road);
      length += own;
      if (own > longest) {
        main = road;
        longest = own;
      }
    }
    const reached: Way["reached"] = [];
    for (let c = 0; c < SUFFIXES.length; c++) {
      let born = Infinity;
      // Above MAX_BORN never happens (NEVER).
      for (const road of group) for (const v of road.since[c]) if (v <= MAX_BORN) born = Math.min(born, v);
      if (born === Infinity) continue;
      // A way that jumps straight to a higher class was never the lower one.
      if (reached.length > 0 && reached[reached.length - 1].born === born) reached.pop();
      reached.push({ born, highest: c });
    }
    if (reached.length > 0) ways.push({ id, main, length, reached });
  }
  return ways.sort((a, b) => a.reached[0].born - b.reached[0].born || byText(a.id, b.id));
}

/** A trade word no earlier way took. `taken` says the given stem is already in use. */
function freshStem(seed: Seed, at: Point, used: ReadonlySet<string>, taken: boolean): string {
  let extra = taken ? 1 : 0;
  let stem: string = pick(TRADES, seed, ST_STREET, at, extra);
  // Bounded: a town with more ways than words has to repeat one.
  while (used.has(stem) && extra < TRADES.length * 4) stem = pick(TRADES, seed, ST_STREET, at, ++extra);
  return stem;
}

function streetLabels(seed: Seed, roads: readonly Road[], stems: ReadonlyMap<string, string | null>): Label[] {
  const used = new Set<string>();
  const out: Label[] = [];
  for (const way of waysOf(roads)) {
    const given = stems.get(way.id) ?? null;
    if (given === null && way.length < NAMED_LENGTH) continue;
    const at = way.main.points[0];
    let stem: string;
    if (given !== null && (FIXED_STEMS.has(given) || !used.has(given))) stem = given;
    else stem = freshStem(seed, at, used, given !== null);
    used.add(stem);
    const texts = way.reached.map(({ born, highest }) => ({ born, text: `${stem} ${SUFFIXES[highest]}` }));
    const highest = way.reached[way.reached.length - 1].highest;
    out.push(label(`street:${way.id}`, "street", 40 + 5 * highest, way.id, texts, null, way.main.points));
  }
  return out;
}

function waterLabels(seed: Seed, water: readonly WaterBody[], riverName: string | undefined): Label[] {
  const rivers = water.flatMap((body) => {
    if (body.kind !== "river" || !body.course || body.course.points.length === 0) return [];
    const { points, halfWidth } = body.course;
    const id = idAt("water:", points[0][0], points[0][1]);
    return [{ id, body: body.id, points, width: Math.max(...halfWidth) }];
  });
  // The site's river name belongs to the widest river only.
  rivers.sort((a, b) => b.width - a.width || byText(a.id, b.id));
  return rivers.map((river, rank) => {
    const text =
      rank === 0 && riverName !== undefined ? riverName : `River ${pick(RIVERS, seed, ST_RIVER, river.points[0])}`;
    return label(river.id, "water", 80, river.body, [{ born: 0, text }], null, river.points);
  });
}

function landmarkText(seed: Seed, landmark: Landmark, form: string): string {
  // A pinned landmark keeps its name when the seed changes: the pin keys it, not the map.
  const [key, at]: [Seed, Point] = landmark.pin === null ? [seed, landmark.at] : [stage(landmark.pin), [0, 0]];
  switch (landmark.kind) {
    case "temple":
      return `${form === "shrine" ? "Shrine" : "Temple"} of ${pick(DEDICATIONS, key, ST_TEMPLE, at)}`;
    case "keep":
      return form === "motte" ? "The Motte" : "The Keep";
    case "mill":
      return `${pick(TOWN_FIRST, key, ST_MILL, at)} Mill`;
    case "hall":
      return "Market Hall";
    case "guildhall":
      return `${pick(GUILDS, key, ST_GUILD, at)} Guildhall`;
    case "docks":
      return "The Quays";
    case "well":
      return "The Well";
  }
}

function landmarkLabels(seed: Seed, landmarks: readonly Landmark[]): Label[] {
  return landmarks.flatMap((landmark) => {
    const texts = landmark.stages
      .filter((s) => s.born <= MAX_BORN)
      .sort((a, b) => a.born - b.born)
      .map((s) => ({ born: s.born, text: landmarkText(seed, landmark, s.form) }));
    if (texts.length === 0) return [];
    const id = idAt(`landmark:${landmark.kind}:`, landmark.at[0], landmark.at[1]);
    return [label(id, "landmark", 60, landmark.id, texts, landmark.at)];
  });
}

function squareLabels(squares: readonly Square[]): Label[] {
  return squares.flatMap((square) => {
    const stages = square.stages.filter((s) => s.born <= MAX_BORN && s.ring.length > 0).sort((a, b) => a.born - b.born);
    if (stages.length === 0) return [];
    const at = mean(stages[0].ring);
    const texts = stages.map((s) => ({ born: s.born, text: s.kind === "green" ? "The Green" : "Market" }));
    return [label(idAt("square:", at[0], at[1]), "square", 55, square.id, texts, at)];
  });
}

type Segment = [Point, Point];

/** The edges of a ring that closes itself from its last point to its first. */
function edgesOf(ring: readonly Point[]): Segment[] {
  return ring.map((p, i): Segment => [p, ring[(i + 1) % ring.length]]);
}

/** Metres from `from` to the first edge along a unit vector, or null when the ray meets none. */
function reach(from: Point, dx: number, dy: number, edges: readonly Segment[]): number | null {
  const to: Point = [from[0] + dx * FAR, from[1] + dy * FAR];
  let least: number | null = null;
  for (const [a, b] of edges) {
    const t = segmentHit(from, to, a, b);
    if (t !== null && (least === null || t * FAR < least)) least = t * FAR;
  }
  return least;
}

/** The two ends in reading order: left to right, and top to bottom when upright. */
function leftToRight(a: Point, b: Point): [Point, Point] {
  const flip = a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
  // Adding 0 turns -0 into 0, which JSON would not keep.
  const clean = ([x, y]: Point): Point => [x + 0, y + 0];
  return flip ? [clean(b), clean(a)] : [clean(a), clean(b)];
}

/** The longest chord through `from` inside the edges, drawn in from both ends. */
function spanThrough(from: Point, edges: readonly Segment[]): [Point, Point] | null {
  let best: [Point, Point] | null = null;
  let longest = 0;
  for (let i = 0; i < AXES; i++) {
    const [dx, dy] = direction((i / AXES) * Math.PI);
    const ahead = reach(from, dx, dy, edges);
    const behind = reach(from, -dx, -dy, edges);
    // A millimetre of margin, so rounding cannot turn a round district off the level.
    if (ahead === null || behind === null || ahead + behind <= longest + 0.001) continue;
    longest = ahead + behind;
    const f = ahead * SPAN_INSET;
    const k = behind * SPAN_INSET;
    best = leftToRight([from[0] - dx * k, from[1] - dy * k], [from[0] + dx * f, from[1] + dy * f]);
  }
  return best;
}

/**
 * The bounds of a ward's name: the halfway lines to the other seeds (the wards are nearest-seed cells), a
 * circle where no neighbour closes the cell, and the river.
 */
function wardEdges(ward: Ward, wards: readonly Ward[], water: readonly WaterBody[]): Segment[] {
  const [x, y] = ward.seed;
  const edges = edgesOf(
    Array.from({ length: 2 * AXES }, (_, i): Point => {
      const [dx, dy] = direction((i / AXES) * Math.PI);
      return [x + dx * WARD_REACH, y + dy * WARD_REACH];
    }),
  );
  for (const other of wards) {
    const dx = other.seed[0] - x;
    const dy = other.seed[1] - y;
    const length = Math.sqrt(dx * dx + dy * dy);
    // Two seeds on one spot share the ground; there is no line between them.
    if (length === 0) continue;
    const mx = x + dx / 2;
    const my = y + dy / 2;
    const ux = (-dy / length) * FAR;
    const uy = (dx / length) * FAR;
    edges.push([
      [mx - ux, my - uy],
      [mx + ux, my + uy],
    ]);
  }
  for (const body of water) {
    if (body.kind !== "river" || !body.course) continue;
    const { points } = body.course;
    for (let i = 1; i < points.length; i++) edges.push([points[i - 1], points[i]]);
  }
  return edges;
}

/** Where the belt between two rings is widest as seen from the centre, and a span along it. */
function beltPlace(
  centre: Point,
  inner: readonly Segment[],
  outer: readonly Segment[],
): { at: Point; span: [Point, Point] } | null {
  const within = (dx: number, dy: number) => {
    const near = reach(centre, dx, dy, inner);
    const far = reach(centre, dx, dy, outer);
    return near === null || far === null || far <= near ? null : { near, far };
  };
  let best: { dx: number; dy: number; near: number; far: number } | null = null;
  for (let i = 0; i < 2 * AXES; i++) {
    const [dx, dy] = direction((i / AXES) * Math.PI);
    const hit = within(dx, dy);
    if (hit && (!best || hit.far - hit.near > best.far - best.near + 0.001)) best = { dx, dy, ...hit };
  }
  if (!best) return null;
  const { dx, dy, near, far } = best;
  const middle = (near + far) / 2;
  const at: Point = [centre[0] + dx * middle + 0, centre[1] + dy * middle + 0];
  // Along the belt is across the ray. Start where a round belt would let it, and shorten until both ends fit.
  const edge = middle + (far - middle) * SPAN_INSET;
  let half = Math.sqrt(edge * edge - middle * middle);
  const fits = (x: number, y: number) => {
    const length = Math.sqrt((x - centre[0]) * (x - centre[0]) + (y - centre[1]) * (y - centre[1]));
    const hit = within((x - centre[0]) / length, (y - centre[1]) / length);
    return hit !== null && length > hit.near && length < hit.far;
  };
  for (let tries = 0; tries < 8; tries++) {
    if (fits(at[0] - dy * half, at[1] + dx * half) && fits(at[0] + dy * half, at[1] - dx * half)) break;
    half *= 0.7;
  }
  return { at, span: leftToRight([at[0] - dy * half, at[1] + dx * half], [at[0] + dy * half, at[1] - dx * half]) };
}

function districtLabels(
  seed: Seed,
  centre: Point,
  crossing: Point | null,
  walls: readonly Wall[],
  wards: readonly Ward[],
  water: readonly WaterBody[],
): Label[] {
  const out: Label[] = [];
  const add = (id: string, born: number, text: string, ref: string, at: Point, span: Label["span"]) => {
    if (born <= MAX_BORN) out.push(label(id, "district", 30, ref, [{ born, text }], at, null, span));
  };

  const rings = [...new Set(walls.map((w) => w.ring))]
    .sort((a, b) => a - b)
    .flatMap((ring) => {
      const own = walls.filter((w) => w.ring === ring).sort((a, b) => byText(a.id, b.id));
      const points = own.flatMap((w) => w.runs.flat());
      if (points.length === 0) return [];
      return [{ ring, id: own[0].id, born: Math.min(...own.map((w) => w.born)), points, edges: edgesOf(points) }];
    });
  rings.forEach((wall, i) => {
    if (i === 0) {
      const at = mean(wall.points);
      add("district:old-town", wall.born, "Old Town", wall.id, at, spanThrough(at, wall.edges));
      return;
    }
    const place = beltPlace(centre, rings[i - 1].edges, wall.edges);
    if (!place) return;
    const text = BELT_NAMES[wall.ring - 1] ?? `Circle ${wall.ring + 1}`;
    add(`district:belt:${wall.ring}`, wall.born, text, wall.id, place.at, place.span);
  });

  if (crossing) {
    const dx = crossing[0] - centre[0];
    const dy = crossing[1] - centre[1];
    const length = Math.sqrt(dx * dx + dy * dy);
    // A centre on the crossing has no far side; dividing by 0 would put NaN in the model.
    if (length > 0) {
      const k = BRIDGEFOOT_BEYOND / length;
      const at: Point = [crossing[0] + dx * k, crossing[1] + dy * k];
      const gap = (w: Ward) => (w.seed[0] - at[0]) * (w.seed[0] - at[0]) + (w.seed[1] - at[1]) * (w.seed[1] - at[1]);
      // It is no ward of its own, so it names a part of the one it lies in.
      const home = [...wards].sort((a, b) => gap(a) - gap(b) || byText(a.id, b.id))[0];
      // Along the bank, across the road over the bridge.
      const hx = (-dy / length) * BRIDGEFOOT_HALF_SPAN;
      const hy = (dx / length) * BRIDGEFOOT_HALF_SPAN;
      if (home) {
        const span = leftToRight([at[0] - hx, at[1] - hy], [at[0] + hx, at[1] + hy]);
        add("district:bridgefoot", BRIDGEFOOT_BORN, "Bridgefoot", home.id, at, span);
      }
    }
  }

  for (const ward of wards) {
    if (ward.kind === "market" || ward.kind === "residential") continue;
    const id = idAt(`district:${ward.kind}:`, ward.seed[0], ward.seed[1]);
    const text = pick<string>(WARD_NAMES[ward.kind], seed, ST_WARD, ward.seed);
    add(id, ward.born, text, ward.id, ward.seed, spanThrough(ward.seed, wardEdges(ward, wards, water)));
  }
  return out;
}

/** A town name keyed by the seed alone, so it holds when the centre moves. */
function townName(seed: Seed): string {
  const first = TOWN_FIRST[Math.floor(rand01(seed, ST_TOWN, 0, 0) * TOWN_FIRST.length)];
  return first + TOWN_LAST[Math.floor(rand01(seed, ST_TOWN, 0, 0, 1) * TOWN_LAST.length)];
}

export function makeLabels(input: {
  seed: Seed;
  siteName?: string;
  riverName?: string;
  overrides?: Record<string, string>;
  centre: Point;
  crossing: Point | null;
  roads: readonly Road[];
  stems: ReadonlyMap<string, string | null>;
  landmarks: readonly Landmark[];
  squares: readonly Square[];
  walls: readonly Wall[];
  wards: readonly Ward[];
  water: readonly WaterBody[];
}): Label[] {
  const { seed, overrides } = input;
  const name = input.siteName ?? townName(seed);
  const labels = [
    label("town", "town", 100, "town", [{ born: 0, text: name }], input.centre),
    ...waterLabels(seed, input.water, input.riverName),
    ...streetLabels(seed, input.roads, input.stems),
    ...landmarkLabels(seed, input.landmarks),
    ...squareLabels(input.squares),
    ...districtLabels(seed, input.centre, input.crossing, input.walls, input.wards, input.water),
  ];
  if (overrides) {
    for (const entry of labels) {
      if (!Object.hasOwn(overrides, entry.id)) continue;
      const own = overrides[entry.id];
      entry.texts = entry.texts.map(({ born }) => ({ born, text: own }));
    }
  }
  return labels.sort((a, b) => byText(a.id, b.id));
}
