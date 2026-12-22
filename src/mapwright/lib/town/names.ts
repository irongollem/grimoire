/*
 * The lettering of a town (#1456). Every id is keyed by a way or a position and every pick by seed and position,
 * so a name stays put when a slider moves and the order of the input arrays never shows. All `born` in here is
 * on the population clock.
 */
import { rand01, randInt, stage, type StageKey } from "@/mapwright/lib/hash";
import { arcLengths } from "@/mapwright/lib/polyline";
import { drawnDistrictLabels } from "@/mapwright/lib/town/drawnDistricts";
import { ringCentroid, segmentHit } from "@/mapwright/lib/town/geom";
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
import { idAt, MAX_BORN, quantise, WALL_RINGS } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
import { lockedNames } from "@/mapwright/lib/town/locks";
import { segmentIndex } from "@/mapwright/lib/town/segmentIndex";
import type { Label, Landmark, Lot, Road, Square, TownModel, TownRecipe, Wall, Ward, WaterBody } from "@/mapwright/public/town";
import type { DrawnDistrict, Point, Seed } from "@/mapwright/public/types";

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

const stemOf = (text: string) => text.slice(0, Math.max(0, text.lastIndexOf(" ")));

/** One pass over the ways: each takes its stem, and a locked way is taken as given. */
function lettered(
  seed: Seed,
  ways: readonly Way[],
  stems: ReadonlyMap<string, string | null>,
  locked: ReadonlyMap<string, Label["texts"]>,
  reserved: ReadonlySet<string>,
): { labels: Label[]; stemOfWay: Map<string, string> } {
  const used = new Set<string>(reserved);
  const labels: Label[] = [];
  const stemOfWay = new Map<string, string>();
  for (const way of ways) {
    const highest = way.reached[way.reached.length - 1].highest;
    const held = locked.get(`street:${way.id}`);
    if (held) {
      // Its own words, in every stage; the stem is spent so that no later way takes it.
      used.add(stemOf(held[held.length - 1].text));
      labels.push(label(`street:${way.id}`, "street", 40 + 5 * highest, way.id, held, null, way.main.points));
      continue;
    }
    const given = stems.get(way.id) ?? null;
    if (given === null && way.length < NAMED_LENGTH) continue;
    const at = way.main.points[0];
    let stem: string;
    if (given !== null && (FIXED_STEMS.has(given) || !used.has(given))) stem = given;
    else stem = freshStem(seed, at, used, given !== null);
    used.add(stem);
    stemOfWay.set(way.id, stem);
    const texts = way.reached.map(({ born, highest: top }) => ({ born, text: `${stem} ${SUFFIXES[top]}` }));
    labels.push(label(`street:${way.id}`, "street", 40 + 5 * highest, way.id, texts, null, way.main.points));
  }
  return { labels, stemOfWay };
}

function streetLabels(
  seed: Seed,
  roads: readonly Road[],
  stems: ReadonlyMap<string, string | null>,
  locked: ReadonlyMap<string, Label["texts"]>,
): Label[] {
  const ways = waysOf(roads);
  if (![...locked.keys()].some((id) => id.startsWith("street:"))) return lettered(seed, ways, stems, locked, new Set()).labels;
  // A locked stem the generator would not have given its way is new to the town: no other way takes it. One the
  // generator gives anyway is left to the pass as it was, so a lock just taken disturbs nothing.
  const base = lettered(seed, ways, stems, new Map(), new Set()).stemOfWay;
  const introduced = new Set<string>();
  for (const [id, texts] of locked) {
    if (!id.startsWith("street:")) continue;
    for (const { text } of texts) if (stemOf(text) !== base.get(id.slice("street:".length))) introduced.add(stemOf(text));
  }
  return lettered(seed, ways, stems, locked, introduced).labels;
}

/** A river the site hands a town: its name, and where it comes onto the sheet, which is where its course starts. */
type SiteRiver = { name?: string; enter: Point };

/** Metres within which a course's end is a site river's own. */
const SAME_END = 1;

function waterLabels(seed: Seed, water: readonly WaterBody[], site: readonly SiteRiver[]): Label[] {
  const rivers = water.flatMap((body) => {
    if (body.kind !== "river" || !body.course || body.course.points.length === 0) return [];
    const { points, halfWidth } = body.course;
    const id = idAt("water:", points[0][0], points[0][1]);
    return [{ id, body: body.id, points, width: Math.max(...halfWidth) }];
  });
  rivers.sort((a, b) => b.width - a.width || byText(a.id, b.id));
  const endsAt = (points: readonly Point[], [x, y]: Point) =>
    [points[0], points[points.length - 1]].some(([px, py]) => (px - x) * (px - x) + (py - y) * (py - y) <= SAME_END * SAME_END);
  const own = rivers.map((river) => site.find((given) => endsAt(river.points, given.enter)));
  // A river painted over the site's takes the main one's name: it is the town's river now.
  const orphaned = site.length > 0 && !own.includes(site[0]) ? site[0].name : undefined;
  return rivers.map((river, rank) => {
    const text = own[rank]?.name ?? (rank === 0 ? orphaned : undefined) ?? `River ${pick(RIVERS, seed, ST_RIVER, river.points[0])}`;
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
      return form === "landing" ? "The Landing" : form === "quay" ? "Fish Quay" : form === "harbour" ? "The Harbour" : "The Quays";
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

/**
 * Only the market place is lettered: the many small open places would fill the map with "The Green". A square a
 * lock holds with a name keeps it, so an older town's market place stays lettered where it was locked.
 */
function squareLabels(squares: readonly Square[], main: string, locked: ReadonlyMap<string, Label["texts"]>): Label[] {
  return squares.flatMap((square) => {
    const stages = square.stages.filter((s) => s.born <= MAX_BORN && s.ring.length > 0).sort((a, b) => a.born - b.born);
    if (stages.length === 0) return [];
    const at = mean(stages[0].ring);
    const id = idAt("square:", at[0], at[1]);
    if (square.id !== main && !locked.has(id)) return [];
    const texts = stages.map((s) => ({ born: s.born, text: s.kind === "green" ? "The Green" : "Market" }));
    return [label(id, "square", 55, square.id, texts, at)];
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
 * circle where no neighbour closes the cell, and the barriers (the river and the walls), which a name never
 * crosses: it stays on its ward's own bank and inside its own wall.
 */
function wardEdges(
  ward: Ward,
  wards: readonly Ward[],
  barriers: readonly Segment[],
): Segment[] {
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
  edges.push(...barriers);
  return edges;
}

/** The river's centreline and banks and every wall, as edges a district's name keeps to one side of. */
function barriersOf(walls: readonly Wall[], water: readonly WaterBody[]): Segment[] {
  const lines: Point[][] = walls.flatMap((w) => w.runs);
  for (const body of water) {
    if (body.kind !== "river") continue;
    if (body.course) lines.push(body.course.points);
    lines.push(...body.banks);
  }
  return lines.flatMap((line) => line.slice(1).map((b, i): Segment => [line[i], b]));
}

/** Whether the straight way from `a` to `b` meets any of the edges. */
function blocked(a: Point, b: Point, edges: readonly Segment[]): boolean {
  return edges.some(([p, q]) => segmentHit(a, b, p, q) !== null);
}

/** Whether a point is within `limit` metres of one of the points, looked up in a grid of cells that size. */
function nearLots(points: readonly Point[], limit: number): (p: Point) => boolean {
  const cells = new Map<string, Point[]>();
  const key = (x: number, y: number) => `${Math.floor(x / limit)},${Math.floor(y / limit)}`;
  for (const p of points) {
    const held = cells.get(key(p[0], p[1]));
    if (held) held.push(p);
    else cells.set(key(p[0], p[1]), [p]);
  }
  return ([x, y]) => {
    const cx = Math.floor(x / limit);
    const cy = Math.floor(y / limit);
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cy - 1; j <= cy + 1; j++) {
        if (cells.get(`${i},${j}`)?.some((p) => (p[0] - x) * (p[0] - x) + (p[1] - y) * (p[1] - y) <= limit * limit)) return true;
      }
    }
    return false;
  };
}

/** A belt's name, and each end of its span, stands within this many metres of a lot: about a block. */
const BELT_NEAR = 45;
/** Along a ray the belt's name is tried at these shares of the way from the inner ring to the outer. */
const BELT_STOPS = [0.5, 0.3, 0.7] as const;

/**
 * Where the belt between two rings is widest as seen from the centre, and a span along it, among the belt's
 * houses: a belt is no uniform ring, and where the town has hardly reached its far bank the widest place is
 * empty fields. `housed` says whether a point is by a lot.
 */
function beltPlace(
  centre: Point,
  inner: readonly Segment[],
  outer: readonly Segment[],
  housed: (p: Point) => boolean,
): { at: Point; span: [Point, Point] } | null {
  let best: { at: Point; span: [Point, Point]; width: number } | null = null;
  for (let i = 0; i < 2 * AXES; i++) {
    const [dx, dy] = direction((i / AXES) * Math.PI);
    const near = reach(centre, dx, dy, inner);
    const far = reach(centre, dx, dy, outer);
    if (near === null || far === null || far <= near) continue;
    const width = far - near;
    // A millimetre of margin, so rounding cannot turn a round belt off the level.
    if (best && width <= best.width + 0.001) continue;
    for (const stop of BELT_STOPS) {
      const middle = near + width * stop;
      const at: Point = [centre[0] + dx * middle + 0, centre[1] + dy * middle + 0];
      if (!housed(at)) continue;
      // Along the belt is across the ray. Start where a round belt would let it, and shorten until both ends
      // fit in the belt and stand by houses.
      const edge = middle + (far - middle) * SPAN_INSET;
      let half = Math.sqrt(edge * edge - middle * middle);
      const inBelt = (x: number, y: number) => {
        const length = Math.sqrt((x - centre[0]) * (x - centre[0]) + (y - centre[1]) * (y - centre[1]));
        const there = reach(centre, (x - centre[0]) / length, (y - centre[1]) / length, inner);
        const out = reach(centre, (x - centre[0]) / length, (y - centre[1]) / length, outer);
        return there !== null && out !== null && length > there && length < out;
      };
      const ends = (): [Point, Point] => [
        [at[0] - dy * half, at[1] + dx * half],
        [at[0] + dy * half, at[1] - dx * half],
      ];
      // A ray a river leaves unclosed meets no ring, so the belt there is taken as it stands; the houses are not.
      const fits = () => ends().every(([x, y]) => inBelt(x, y) && housed([x, y]));
      for (let tries = 0; tries < 8 && !fits(); tries++) half *= 0.7;
      // A span that still has an end in the fields tries the belt farther in or out.
      if (!ends().every(housed)) continue;
      best = {
        at,
        span: leftToRight([at[0] - dy * half, at[1] + dx * half], [at[0] + dy * half, at[1] - dx * half]),
        width,
      };
      break;
    }
  }
  return best && { at: best.at, span: best.span };
}

/** Lots looked at when choosing which bank of the river a ward mostly lies on. */
const ANCHOR_TRIES = 40;
/** The share of its bank's lots that the one carrying a ward's name can see. */
const SEES_MOST = 0.9;
/** A ward's span stops this share of the way out to its outermost lots. */
const LOT_INSET = 0.9;
/** A span shorter than this says nothing, so the ward is named at one point. */
const LEAST_SPAN = 30;

/** The edges that could cut a line between two of the points: those whose box meets the points' own box. */
function edgesAmong(points: readonly Point[], edges: readonly Segment[]): Segment[] {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return edges.filter(
    ([p, q]) =>
      Math.max(p[0], q[0]) >= x0 && Math.min(p[0], q[0]) <= x1 && Math.max(p[1], q[1]) >= y0 && Math.min(p[1], q[1]) <= y1,
  );
}

/**
 * Where a ward's name goes, from the lots that make its ground (a ward's seed is only where its cell began, and
 * the cell is not what got built): the lots on the bank most of them are on, the name on the one nearest their
 * mean and a span along their long axis out to the outermost of them. Null when the ward has no lots.
 */
function placeFromLots(
  centroids: readonly Point[],
  everyBarrier: readonly Segment[],
): { at: Point; span: Label["span"] } | null {
  if (centroids.length === 0) return null;
  // Every line tested below runs between points inside the lots' own box.
  const barriers = edgesAmong(centroids, everyBarrier);
  // A whole city's lots against its thousands of barriers: only the barriers a line passes are tested (segmentIndex.ts).
  const { blocked } = segmentIndex(barriers);
  const sorted = [...centroids].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const every = Math.max(1, Math.floor(sorted.length / ANCHOR_TRIES));
  let anchor = sorted[0];
  let most = -1;
  for (let i = 0; i < sorted.length; i += every) {
    const reachable = sorted.filter((q) => !blocked(sorted[i], q)).length;
    if (reachable > most) {
      most = reachable;
      anchor = sorted[i];
    }
  }
  const side = sorted.filter((q) => !blocked(anchor, q));
  const [mx, my] = mean(side);
  // Being seen from the anchor is not enough: behind the corner of a wall a lot sees much less of the ward than
  // the anchor does, so the name takes the first lot out from the mean that sees nearly all of it.
  const gap = ([x, y]: Point) => (x - mx) * (x - mx) + (y - my) * (y - my);
  const outward = [...side].sort((a, b) => gap(a) - gap(b));
  const open = (from: Point) => side.filter((q) => !blocked(from, q)).length >= SEES_MOST * side.length;
  const at = outward.slice(0, ANCHOR_TRIES).find(open) ?? outward[0];
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const [x, y] of side) {
    sxx += (x - mx) * (x - mx);
    sxy += (x - mx) * (y - my);
    syy += (y - my) * (y - my);
  }
  // The long axis of a 2 by 2 spread: the eigenvector of the larger root, level when there is no spread.
  const half = (sxx - syy) / 2;
  const big = (sxx + syy) / 2 + Math.sqrt(half * half + sxy * sxy);
  let ax = sxy !== 0 ? sxy : sxx >= syy ? 1 : 0;
  let ay = sxy !== 0 ? big - sxx : sxx >= syy ? 0 : 1;
  const length = Math.sqrt(ax * ax + ay * ay);
  if (length === 0) return { at: [at[0], at[1]], span: null };
  ax /= length;
  ay /= length;
  let lo = at;
  let hi = at;
  let low = 0;
  let high = 0;
  for (const q of side) {
    const t = (q[0] - at[0]) * ax + (q[1] - at[1]) * ay;
    if (t < low) {
      low = t;
      lo = q;
    }
    if (t > high) {
      high = t;
      hi = q;
    }
  }
  if (high - low < LEAST_SPAN) return { at: [at[0], at[1]], span: null };
  // Each end a little in from the outermost lot, shortened until it is not cut off from the name's own point.
  let ends: [Point, Point] = [lo, hi];
  let share = LOT_INSET;
  for (let tries = 0; tries < 8; tries++) {
    ends = [lo, hi].map((q): Point => [at[0] + (q[0] - at[0]) * share, at[1] + (q[1] - at[1]) * share]) as [Point, Point];
    if (!ends.some((end) => blocked(at, end))) break;
    share *= 0.7;
  }
  return { at: [at[0], at[1]], span: leftToRight(ends[0], ends[1]) };
}

function districtLabels(
  seed: Seed,
  centre: Point,
  crossing: Point | null,
  walls: readonly Wall[],
  wards: readonly Ward[],
  water: readonly WaterBody[],
  lots: readonly Lot[],
  districts: readonly DrawnDistrict[],
): Label[] {
  const out: Label[] = [];
  const barriers = barriersOf(walls, water);
  const add = (id: string, born: number, text: string, ref: string, at: Point, span: Label["span"]) => {
    if (born <= MAX_BORN) out.push(label(id, "district", 30, ref, [{ born, text }], at, null, span));
  };

  const housed = nearLots(lots.map((lot) => ringCentroid(lot.ring)), BELT_NEAR);
  // The rings the generator raised: a drawn stretch beside one is not a circle of its own.
  const rings = [...new Set(walls.filter((w) => w.ring < WALL_RINGS.length).map((w) => w.ring))]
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
    const place = beltPlace(centre, rings[i - 1].edges, wall.edges, housed);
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
      // The nearest on its own side of the river and inside the same wall, else simply the nearest.
      const byGap = [...wards].sort((a, b) => gap(a) - gap(b) || byText(a.id, b.id));
      const home = byGap.find((w) => !blocked(w.seed, at, barriers)) ?? byGap[0];
      // Along the bank, across the road over the bridge.
      const hx = (-dy / length) * BRIDGEFOOT_HALF_SPAN;
      const hy = (dx / length) * BRIDGEFOOT_HALF_SPAN;
      if (home) {
        // Shortened until neither end is cut off from the name's own point by the river or a wall.
        let reach = 1;
        for (let tries = 0; tries < 8; tries++) {
          const ends: Point[] = [[at[0] - hx * reach, at[1] - hy * reach], [at[0] + hx * reach, at[1] + hy * reach]];
          if (!ends.some((end) => blocked(at, end, barriers) || blocked(home.seed, end, barriers))) break;
          reach *= 0.6;
        }
        const span = leftToRight([at[0] - hx * reach, at[1] - hy * reach], [at[0] + hx * reach, at[1] + hy * reach]);
        add("district:bridgefoot", BRIDGEFOOT_BORN, "Bridgefoot", home.id, at, span);
      }
    }
  }

  // No name is printed twice. Oldest first, so a later ward never renames an earlier one; a kind with no
  // name left goes unnamed.
  // The DM's own district names come first: a generated ward that would print one takes the next name.
  const drawn = drawnDistrictLabels(districts, wards, lots, (centroids) => placeFromLots(centroids, barriers));
  for (const entry of drawn.labels) add(entry.id, entry.born, entry.text, entry.ref, entry.at, entry.span);
  const used = drawn.used;
  for (const ward of [...wards].sort((a, b) => a.born - b.born || byText(a.id, b.id))) {
    if (ward.kind === "market" || ward.kind === "residential") continue;
    const id = idAt(`district:${ward.kind}:`, ward.seed[0], ward.seed[1]);
    const names: readonly string[] = WARD_NAMES[ward.kind];
    const first = names.indexOf(pick<string>(names, seed, ST_WARD, ward.seed));
    const text = names.map((_, k) => names[(first + k) % names.length]).find((name) => !used.has(name.toLowerCase()));
    if (text === undefined) continue;
    used.add(text.toLowerCase());
    const own = lots.filter((lot) => lot.ward === ward.id).map((lot) => ringCentroid(lot.ring));
    const placed = placeFromLots(own, barriers);
    if (placed) add(id, ward.born, text, ward.id, placed.at, placed.span);
    else add(id, ward.born, text, ward.id, ward.seed, spanThrough(ward.seed, wardEdges(ward, wards, barriers)));
  }
  return out;
}

/** A town name keyed by the seed alone, so it holds when the centre moves. */
function townName(seed: Seed): string {
  const first = TOWN_FIRST[Math.floor(rand01(seed, ST_TOWN, 0, 0) * TOWN_FIRST.length)];
  return first + TOWN_LAST[Math.floor(rand01(seed, ST_TOWN, 0, 0, 1) * TOWN_LAST.length)];
}

const townLabel = (seed: Seed, siteName: string | undefined, centre: Point): Label =>
  label("town", "town", 100, "town", [{ born: 0, text: siteName ?? townName(seed) }], centre);

/** What the DM holds a name to: a lock's over the generated text, the recipe's own over both. */
function holdName(entry: Label, locked: ReadonlyMap<string, Label["texts"]>, overrides: Record<string, string> | undefined): void {
  const held = locked.get(entry.id);
  if (held) entry.texts = held.map(({ born, text }) => ({ born, text }));
  if (!overrides || !Object.hasOwn(overrides, entry.id)) return;
  const own = overrides[entry.id];
  entry.texts = entry.texts.map(({ born }) => ({ born, text: own }));
}

/**
 * A model grown under another site name, as this recipe would have grown it: the name reaches the town's own label
 * and nothing else. The model is left as it was, since a drawing may still be reading it.
 */
export function relabelTown(model: TownModel, recipe: TownRecipe): TownModel {
  const entry = townLabel(recipe.seed, recipe.site?.name, model.centre);
  holdName(entry, lockedNames(recipe.locks), recipe.names);
  const same = (held: Label) => held.id !== entry.id || JSON.stringify(held.texts) === JSON.stringify(entry.texts);
  if (model.labels.every(same)) return model;
  return { ...model, labels: model.labels.map((held) => (held.id === entry.id ? { ...held, texts: entry.texts } : held)) };
}

export function makeLabels(input: {
  seed: Seed;
  siteName?: string;
  siteRivers?: readonly SiteRiver[];
  overrides?: Record<string, string>;
  /** The names locks hold, by label id (lockedNames). Under overrides, over generated text. */
  locked?: ReadonlyMap<string, Label["texts"]>;
  centre: Point;
  crossing: Point | null;
  roads: readonly Road[];
  stems: ReadonlyMap<string, string | null>;
  landmarks: readonly Landmark[];
  squares: readonly Square[];
  /** The id of the market place's square, the one that is lettered. */
  mainSquare: string;
  walls: readonly Wall[];
  wards: readonly Ward[];
  water: readonly WaterBody[];
  /** The final lots, so a ward is named where it was built. */
  lots: readonly Lot[];
  /** The districts the DM drew, whose names beat the generated ones. */
  districts?: readonly DrawnDistrict[];
}): Label[] {
  const { seed, overrides } = input;
  const locked = input.locked ?? new Map<string, Label["texts"]>();
  const labels = [
    townLabel(seed, input.siteName, input.centre),
    ...waterLabels(seed, input.water, input.siteRivers ?? []),
    ...streetLabels(seed, input.roads, input.stems, locked),
    ...landmarkLabels(seed, input.landmarks),
    ...squareLabels(input.squares, input.mainSquare, locked),
    ...districtLabels(seed, input.centre, input.crossing, input.walls, input.wards, input.water, input.lots, input.districts ?? []),
  ];
  for (const entry of labels) holdName(entry, locked, overrides);
  return labels.sort((a, b) => byText(a.id, b.id));
}
