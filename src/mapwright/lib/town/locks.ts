/*
 * Locked blocks (#1456): a snapshot of everything inside a block's ring that holds whatever the sliders and the
 * seed do. The town is generated as if there were no locks, so a lock never disturbs what grows around it; the
 * snapshots are then laid over the finished town. An item that comes out as it was locked changes nothing, so a
 * lock just taken gives back the same model.
 */
import { nearestOnPolyline, nearestOnSegment } from "@/mapwright/lib/polyline";
import { pointInRing, ringCentroid, segmentHit } from "@/mapwright/lib/town/geom";
import { idAt } from "@/mapwright/lib/town/params";
import { isHouseLock } from "@/mapwright/lib/town/pinnedHouses";
import { DRY_GAP, routeOnGround } from "@/mapwright/lib/town/routes";
import { servedOf } from "@/mapwright/lib/town/served";
import type { Claims, Frame, Ground, RawLandmark } from "@/mapwright/lib/town/stageTypes";
import {
  NEVER,
  type Bridge,
  type Building,
  type Landmark,
  type Gate,
  type HeldDates,
  type Label,
  type Lot,
  type Road,
  type Square,
  type TownLock,
  type TownModel,
  type TownNote,
  type Wall,
} from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** A road this near a block's ring runs on it. */
const ON_RING = 0.5;
/** A shorter part of a segment is a touch, not a stretch of road. */
const SLIVER = 0.01;
/** Footprints may share this much of a wall, as the houses of one street do. */
const TOUCH = 0.5;
/** A house keeps this far from the line of a road laid over the town. */
const ROAD_CLEAR = 2.7;
/** A lot's front is never further than this from its own road. */
const FRONTAGE = 20;
/** A gate or a bridge is on its road when this near it. */
const ON_ROAD = 1;
/** How many of the nearest road ends a lane to a cut-off block tries. */
const LANE_TRIES = 6;

type Dates = [trail: number, lane: number, street: number, avenue: number];
type LockRoad = TownLock["roads"][number];

/** Models and locks are JSON by contract, and unlike structuredClone this also copies a reactive proxy. */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const inOrder = (locks: readonly TownLock[]) => [...locks].sort(byId);
/** The generator's own id of a road, without what cutting or locking added to it. */
const originOf = (id: string) => id.replace(/(@lock|~).*$/, "");
const pointKey = ([x, y]: Point) => `${x},${y}`;
function segmentKey(a: Point, b: Point): string {
  const one = pointKey(a);
  const two = pointKey(b);
  return one < two ? `${one} ${two}` : `${two} ${one}`;
}

function between(a: Point, b: Point, t: number): Point {
  if (t === 0) return a;
  if (t === 1) return b;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function distance(a: Point, b: Point): number {
  return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
}

/**
 * The parts of a-b (as fractions of it) that belong to a block: all of a segment that never leaves the ring or
 * its edge, else what is strictly inside. lockBlock takes a segment by the same rule the overlay cuts it by.
 */
function inside(a: Point, b: Point, ring: readonly Point[]): [from: number, to: number][] {
  const length = distance(a, b);
  if (length === 0) return [];
  const closed = [...ring, ring[0]];
  const cuts = [0, 1];
  for (let i = 0; i < ring.length; i++) {
    const t = segmentHit(a, b, closed[i], closed[i + 1]);
    if (t !== null && t < 1) cuts.push(t);
  }
  cuts.sort((x, y) => x - y);
  const spans = cuts.slice(1).flatMap((to, i) => {
    const from = cuts[i];
    if ((to - from) * length <= SLIVER) return [];
    const [x, y] = between(a, b, (from + to) / 2);
    const onEdge = nearestOnPolyline(closed, x, y).distance <= ON_RING;
    return [{ from, to, onEdge, within: onEdge || pointInRing(ring, x, y) }];
  });
  const near = ([x, y]: Point) => pointInRing(ring, x, y) || nearestOnPolyline(closed, x, y).distance <= ON_RING;
  if (spans.every((s) => s.within) && near(a) && near(b)) return [[0, 1]];
  return spans.filter((s) => s.within && !s.onEdge).map((s) => [s.from, s.to]);
}

/** The runs of a road's vertices (first, last) that belong to the block. */
function spansOf(road: Road, ring: readonly Point[]): [from: number, to: number][] {
  const { points } = road;
  const spans: [from: number, to: number][] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    if (inside(points[i], points[i + 1], ring).length === 0) continue;
    const last = spans[spans.length - 1];
    if (last && last[1] === i) last[1] = i + 1;
    else spans.push([i, i + 1]);
  }
  return spans;
}

/** The stretches of a road that belong to the block, cut at its vertices, with the dates it is drawn by. */
function stretches(road: Road, ring: readonly Point[], served: ReturnType<typeof servedOf>): LockRoad[] {
  const { id, way, kind, points, since } = road;
  const drawn = served.roads.get(road) as Float64Array;
  // The street's name is the way's own date in the town it was locked from, not that of the stretch alone.
  const named = served.streetNames.get(way) ?? NEVER;
  return spansOf(road, ring).map(([from, to]) => {
    const cut = (values: number[]) => values.slice(from, to + 1);
    return {
      id,
      way,
      kind,
      points: points.slice(from, to + 1),
      since: [cut(since[0]), cut(since[1]), cut(since[2]), cut(since[3])],
      drawn: Array.from(drawn.slice(from, to), (date): HeldDates => ({ from: date, named })),
    };
  });
}

export function lockBlock(model: TownModel, blockId: string): TownLock {
  const block = model.blocks.find((b) => b.id === blockId);
  if (!block) throw new Error(`lockBlock: no block ${blockId}`);
  return lockRing(model, blockId, block.ring);
}

/** Everything the town has inside a ring, as a lock: a block's ring, or one a DM drew. */
export function lockRing(model: TownModel, id: string, ring: Point[]): TownLock {
  const served = servedOf(model);
  const holds = ([x, y]: Point) => pointInRing(ring, x, y);
  const centred = (of: readonly Point[]) => holds(ringCentroid(of));
  const lotsById = new Map(model.lots.map((lot) => [lot.id, lot]));
  const buildings = model.buildings.filter((b) => {
    const lot = lotsById.get(b.lot);
    return centred(b.parts[0].ring) || (lot !== undefined && centred(lot.ring));
  });
  const lotIds = new Set(buildings.map((b) => b.lot));
  const { trees } = model.outskirts;
  const grown: number[] = [];
  for (let i = 0; i < trees.length; i += 6) {
    if (holds([trees[i], trees[i + 1]])) grown.push(...trees.slice(i, i + 6));
  }
  return copy({
    id,
    ring,
    roads: model.roads.flatMap((road) => stretches(road, ring, served)),
    lots: model.lots.filter((lot) => lotIds.has(lot.id)),
    buildings,
    landmarks: model.landmarks.filter((mark) => holds(mark.at)),
    squares: model.squares.filter((square) => centred(square.stages[square.stages.length - 1].ring)),
    trees: grown,
    names: namesIn(model, ring),
    walls: wallsIn(model.walls, ring),
  });
}

/** Round to a centimetre, so a clip point is the same whether the model or the town being laid over is clipped. */
const cm = (v: number) => Math.round(v * 100) / 100 + 0;

/** Whether a point is inside the ring or on its edge. */
function holdsPoint(ring: readonly Point[], [x, y]: Point): boolean {
  return pointInRing(ring, x, y) || nearestOnPolyline([...ring, ring[0]], x, y).distance <= ON_RING;
}

/**
 * Pieces of a polyline: for each segment, the given spans of it, joined where one runs on into the next.
 * `spansOf` says which parts of segment i are wanted.
 */
function piecesOf(run: readonly Point[], spansOf: (a: Point, b: Point) => [number, number][]): Point[][] {
  const out: Point[][] = [];
  let open: Point[] | null = null;
  for (let i = 0; i + 1 < run.length; i++) {
    const [a, b] = [run[i], run[i + 1]];
    let ended = true;
    for (const [from, to] of spansOf(a, b)) {
      const start: Point = from === 0 ? a : ([cm(between(a, b, from)[0]), cm(between(a, b, from)[1])] as Point);
      const end: Point = to === 1 ? b : ([cm(between(a, b, to)[0]), cm(between(a, b, to)[1])] as Point);
      if (!open || from > 0) {
        open = [start];
        out.push(open);
      }
      open.push(end);
      ended = to < 1;
    }
    if (ended) open = null;
  }
  return out;
}

/** The parts of a run inside the ring, and the parts outside it, each as polylines. */
function splitRun(run: readonly Point[], ring: readonly Point[]): { within: Point[][]; outside: Point[][] } {
  const within = piecesOf(run, (a, b) => inside(a, b, ring).sort((x, y) => x[0] - y[0]));
  const outside = piecesOf(run, (a, b) => {
    const gone = inside(a, b, ring).sort((x, y) => x[0] - y[0]);
    const length = distance(a, b);
    if (gone.length === 0) return [[0, 1]];
    const left: [number, number][] = [];
    let at = 0;
    for (const [from, to] of gone) {
      if ((from - at) * length > SLIVER) left.push([at, from]);
      at = Math.max(at, to);
    }
    if ((1 - at) * length > SLIVER) left.push([at, 1]);
    return left;
  });
  return { within, outside };
}

type LockWall = TownLock["walls"][number];

/** A wall's gates as the generator lists them, so a gate put back from a lock stands where it stood in the list. */
const inPlaceOrder = <T extends Pick<Gate, "at">>(gates: readonly T[]): T[] =>
  [...gates].sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1]);

/** What a wall has inside a ring: its run pieces, its gates and its towers. */
function clipWall(wall: Wall, ring: readonly Point[]): Pick<LockWall, "runs" | "gates" | "towers"> {
  return {
    runs: wall.runs.flatMap((run) => splitRun(run, ring).within),
    gates: wall.gates.filter((gate) => holdsPoint(ring, gate.at)),
    towers: wall.towers.filter((tower) => holdsPoint(ring, tower)),
  };
}

export function wallsIn(walls: readonly Wall[], ring: readonly Point[]): LockWall[] {
  return walls.flatMap((wall) => {
    const own = clipWall(wall, ring);
    if (own.runs.length === 0 && own.gates.length === 0 && own.towers.length === 0) return [];
    return [{ ring: wall.ring, kind: wall.kind, born: wall.born, ...own }];
  });
}

/** The label texts of everything the ring holds, by label id: landmarks, squares and street ways. */
export function namesIn(model: TownModel, ring: readonly Point[]): TownLock["names"] {
  const holds = ([x, y]: Point) => pointInRing(ring, x, y);
  const refs = new Set<string>();
  for (const mark of model.landmarks) if (holds(mark.at)) refs.add(`landmark:${mark.id}`);
  for (const square of model.squares) {
    if (holds(ringCentroid(square.stages[square.stages.length - 1].ring))) refs.add(`square:${square.id}`);
  }
  for (const road of model.roads) if (spansOf(road, ring).length > 0) refs.add(`street:${road.way}`);
  const names: TownLock["names"] = {};
  for (const label of model.labels) {
    if (label.kind !== "landmark" && label.kind !== "square" && label.kind !== "street") continue;
    if (refs.has(`${label.kind}:${label.ref}`)) names[label.id] = label.texts;
  }
  return names;
}

/** The locked names of all locks by label id; where two locks name one thing, the lower lock id wins. */
export function lockedNames(locks: readonly TownLock[]): Map<string, Label["texts"]> {
  const out = new Map<string, Label["texts"]>();
  for (const lock of copy(inOrder(locks))) {
    for (const [id, texts] of Object.entries(lock.names)) if (!out.has(id)) out.set(id, texts);
  }
  return out;
}

const sameGate = (a: Gate, b: Gate) => a.angle === b.angle && a.pin === b.pin && pointKey(a.at) === pointKey(b.at);
/** Whether the pieces a wall has in a ring are the ones the lock holds (a gate's road is renamed later). */
function sameWall(one: Pick<LockWall, "runs" | "gates" | "towers">, two: Pick<LockWall, "runs" | "gates" | "towers">) {
  return (
    JSON.stringify(one.runs) === JSON.stringify(two.runs) &&
    JSON.stringify(one.towers) === JSON.stringify(two.towers) &&
    one.gates.length === two.gates.length &&
    one.gates.every((gate, i) => sameGate(gate, two.gates[i]))
  );
}

/** Runs end to end where they meet exactly, so a locked piece continues the wall it was cut from. */
function joined(runs: Point[][]): Point[][] {
  const out = runs.map((run) => [...run]);
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < out.length && !again; i++) {
      for (let j = 0; j < out.length && !again; j++) {
        if (i === j || out[i].length < 2 || out[j].length < 2) continue;
        const last = out[i][out[i].length - 1];
        if (pointKey(last) !== pointKey(out[j][0])) continue;
        // A run that closes on itself is left whole.
        if (pointKey(out[i][0]) === pointKey(last)) continue;
        out[i].push(...out[j].slice(1));
        out.splice(j, 1);
        again = true;
      }
    }
  }
  return out;
}

/**
 * The locked wall pieces laid over the town's walls: what a wall has inside a lock ring is cut away and the
 * locked pieces put in, unless they are the same. A wall of a ring the town lacks, or of another kind or date,
 * stands as a wall of its own.
 */
function layWalls(walls: Wall[], locks: readonly TownLock[]): Wall[] {
  let out = walls;
  for (const lock of locks) {
    const matched = new Set<LockWall>();
    out = out.map((wall) => {
      const mine = lock.walls.find((w) => w.ring === wall.ring && w.kind === wall.kind && w.born === wall.born);
      const generated = clipWall(wall, lock.ring);
      const none = generated.runs.length === 0 && generated.gates.length === 0 && generated.towers.length === 0;
      if (mine) matched.add(mine);
      if (mine ? sameWall(generated, mine) : none) return wall;
      const kept = wall.runs.flatMap((run) => splitRun(run, lock.ring).outside);
      return {
        ...wall,
        runs: joined([...kept, ...(mine?.runs ?? [])]),
        gates: inPlaceOrder([...wall.gates.filter((g) => !holdsPoint(lock.ring, g.at)), ...(mine?.gates ?? [])]),
        towers: [...wall.towers.filter((t) => !holdsPoint(lock.ring, t)), ...(mine?.towers ?? [])],
      };
    });
    for (const piece of lock.walls) {
      if (matched.has(piece)) continue;
      const own = out.find((w) => w.id.includes("@lock") && w.ring === piece.ring && w.kind === piece.kind && w.born === piece.born);
      if (own) {
        // Another lock put the same wall here already.
        out = out.map((w) =>
          w === own ? { ...w, runs: joined([...w.runs, ...piece.runs]), gates: inPlaceOrder([...w.gates, ...piece.gates]), towers: [...w.towers, ...piece.towers] } : w,
        );
        continue;
      }
      const taken = out.filter((w) => w.ring === piece.ring).length;
      const id = taken === 0 ? `w${piece.ring}` : `w${piece.ring}@lock${taken}`;
      out = [...out, { id, ring: piece.ring, kind: piece.kind, born: piece.born, runs: joined(piece.runs), gates: inPlaceOrder(piece.gates), towers: [...piece.towers] }];
    }
  }
  return out;
}

/** The ground locked things stand on, which later stages keep out of. */
export function lockedThings(locks: readonly TownLock[]): {
  rings: Point[][];
  discs: { x: number; y: number; r: number }[];
} {
  const held = copy(inOrder(locks));
  return {
    rings: held.flatMap((lock) => lock.buildings.flatMap((b) => b.parts.map((part) => part.ring))),
    discs: held.flatMap((lock) => lock.landmarks.map(({ at, radius }) => ({ x: at[0], y: at[1], r: radius }))),
  };
}

/**
 * The claims with each locked landmark in place of the generated one of its id, or else of its kind, so that
 * streets and houses keep off the ground it really stands on. A pin's own claim gives way only to its own lock.
 * The dates stay the claim's: the locked ones are laid over at the end.
 */
export function holdClaims(claims: Claims, locks: readonly TownLock[], frame: Frame): Claims {
  const landmarks = [...claims.landmarks];
  const reserves = [...claims.reserves];
  const taken = new Set<number>();
  const held = copy(inOrder(locks).flatMap((lock) => lock.landmarks));
  for (const mark of held) {
    const free = (test: (claim: RawLandmark) => boolean) => landmarks.findIndex((c, i) => !taken.has(i) && test(c));
    let at = free((c) => c.id === mark.id);
    if (at < 0) at = free((c) => c.kind === mark.kind && (c.pin === null || c.pin === mark.pin));
    const old = at < 0 ? null : landmarks[at];
    if (old === null) at = landmarks.length;
    taken.add(at);
    landmarks[at] = {
      ...mark,
      stages: mark.stages.map((stage, i) => {
        const born = old?.stages[Math.min(i, old.stages.length - 1)].born ?? frame.sAt(mark.at[0], mark.at[1]);
        return { ...stage, born, parts: stage.parts.map((part) => ({ ...part, born })) };
      }),
    };
    const reserve = old === null ? -1 : reserves.findIndex((r) => r.x === old.at[0] && r.y === old.at[1] && r.r === old.radius);
    const own = { x: mark.at[0], y: mark.at[1], r: mark.radius };
    if (reserve < 0) reserves.push(own);
    else reserves[reserve] = own;
  }
  return { ...claims, landmarks, reserves };
}

/** The generated trees outside the lock rings, and the locked ones inside them. */
export function lockedTrees(trees: readonly number[], locks: readonly TownLock[]): number[] {
  if (locks.length === 0) return [...trees];
  const out: number[][] = [];
  for (let i = 0; i < trees.length; i += 6) {
    if (!locks.some((lock) => pointInRing(lock.ring, trees[i], trees[i + 1]))) out.push(trees.slice(i, i + 6));
  }
  const held = new Map<string, number[]>();
  for (const lock of inOrder(locks)) {
    for (let i = 0; i < lock.trees.length; i += 6) {
      const tree = lock.trees.slice(i, i + 6);
      held.set(tree.join(), tree);
    }
  }
  out.push(...held.values());
  // The order outskirts.ts plants in: south, then east.
  out.sort((a, b) => a[1] - b[1] || a[0] - b[0] || a[2] - b[2] || a[3] - b[3] || a[4] - b[4] || a[5] - b[5]);
  return out.flat();
}

/** The parts of a town that locks are laid over. */
export interface Built {
  roads: Road[];
  bridges: Bridge[];
  lots: Lot[];
  buildings: Building[];
  landmarks: Landmark[];
  squares: Square[];
  walls: Wall[];
}

interface Segment {
  a: Point;
  b: Point;
  from: Dates;
  to: Dates;
  way: string;
  kind: Road["kind"];
  origin: string;
  /** The earliest locked house of the lock it came with. */
  born: number;
  /** When it was drawn and named in the town it was locked from. */
  drawn: HeldDates | null;
}

const datesAt = (since: Road["since"], i: number): Dates => [since[0][i], since[1][i], since[2][i], since[3][i]];
const later = (a: Dates, b: Dates): Dates => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
];

function roadOf(id: string, way: string, kind: Road["kind"], points: Point[], dates: Dates[], drawn?: (HeldDates | null)[]): Road {
  const column = (c: number) => dates.map((d) => d[c]);
  const road: Road = { id, way, kind, points, since: [column(0), column(1), column(2), column(3)] };
  return drawn?.some((held) => held !== null) ? { ...road, drawn } : road;
}

/** Every segment the locks hold, once: neighbouring locks both keep the road between them. */
function lockedSegments(locks: readonly TownLock[]): Segment[] {
  const vertices = new Map<string, Map<string, { point: Point; dates: Dates }>>();
  for (const lock of locks) {
    for (const road of lock.roads) {
      const origin = originOf(road.id);
      let own = vertices.get(origin);
      if (!own) vertices.set(origin, (own = new Map()));
      road.points.forEach((point, i) => {
        if (!own.has(pointKey(point))) own.set(pointKey(point), { point, dates: datesAt(road.since, i) });
      });
    }
  }
  const found = new Map<string, Segment>();
  for (const lock of locks) {
    const born = lock.buildings.reduce((least, b) => Math.min(least, b.born), NEVER);
    for (const road of lock.roads) {
      const origin = originOf(road.id);
      const own = vertices.get(origin);
      if (!own) continue;
      for (let i = 0; i + 1 < road.points.length; i++) {
        const [a, b] = [road.points[i], road.points[i + 1]];
        // One lock may have a junction on this segment that the other does not.
        const cuts = [...own.values()]
          .map((v) => ({ ...v, ...nearestOnSegment(a, b, v.point[0], v.point[1]) }))
          .filter((v) => v.distance <= SLIVER && distance(v.point, a) > SLIVER && distance(v.point, b) > SLIVER)
          .sort((x, y) => x.t - y.t);
        const line = [{ point: a, dates: datesAt(road.since, i) }, ...cuts, { point: b, dates: datesAt(road.since, i + 1) }];
        for (let k = 0; k + 1 < line.length; k++) {
          const key = segmentKey(line[k].point, line[k + 1].point);
          if (found.has(key)) continue;
          found.set(key, {
            a: line[k].point,
            b: line[k + 1].point,
            from: line[k].dates,
            to: line[k + 1].dates,
            way: road.way,
            kind: road.kind,
            origin,
            born: born < NEVER ? born : 0,
            drawn: road.drawn[i],
          });
        }
      }
    }
  }
  return [...found.values()];
}

/** The segments of one origin end to end, as roads. */
function chained(segments: readonly Segment[]): Road[] {
  const origins = new Map<string, Segment[]>();
  for (const segment of segments) {
    const held = origins.get(segment.origin);
    if (held) held.push(segment);
    else origins.set(segment.origin, [segment]);
  }
  const out: Road[] = [];
  for (const [origin, own] of origins) {
    const starting = new Map<string, Segment[]>();
    const ends = new Set(own.map((s) => pointKey(s.b)));
    for (const s of own) starting.set(pointKey(s.a), [...(starting.get(pointKey(s.a)) ?? []), s]);
    const used = new Set<Segment>();
    const lines: Segment[][] = [];
    // Heads first; what is left after them is a ring.
    for (const head of [...own.filter((s) => !ends.has(pointKey(s.a))), ...own]) {
      const line: Segment[] = [];
      for (let next: Segment | undefined = head; next && !used.has(next); ) {
        used.add(next);
        line.push(next);
        next = starting.get(pointKey(next.b))?.find((s) => !used.has(s));
      }
      if (line.length > 0) lines.push(line);
    }
    for (const line of lines) {
      const [first] = line;
      const id = lines.length === 1 ? `${origin}@lock` : idAt(`${origin}@lock_`, first.a[0], first.a[1]);
      const points = [first.a, ...line.map((s) => s.b)];
      out.push(roadOf(id, first.way, first.kind, points, [first.from, ...line.map((s) => s.to)], line.map((s) => s.drawn)));
    }
  }
  return out;
}

/** What is left of a generated road outside the lock rings, keeping the segments a lock holds as they are. */
function cutRoad(road: Road, rings: readonly Point[][], kept: ReadonlySet<string>): Road[] | null {
  const pieces: { points: Point[]; dates: Dates[]; drawn: (HeldDates | null)[] }[] = [];
  let open: { points: Point[]; dates: Dates[]; drawn: (HeldDates | null)[] } | null = null;
  let touched = false;
  for (let i = 0; i + 1 < road.points.length; i++) {
    const [a, b] = [road.points[i], road.points[i + 1]];
    const gone = kept.has(segmentKey(a, b))
      ? []
      : rings.flatMap((ring) => inside(a, b, ring)).sort((x, y) => x[0] - y[0]);
    if (gone.length > 0) touched = true;
    const length = distance(a, b);
    const left: [number, number][] = [];
    let at = 0;
    for (const [from, to] of gone) {
      if ((from - at) * length > SLIVER) left.push([at, from]);
      at = Math.max(at, to);
    }
    if (gone.length === 0) left.push([0, 1]);
    else if ((1 - at) * length > SLIVER) left.push([at, 1]);
    const ends = later(datesAt(road.since, i), datesAt(road.since, i + 1));
    const dates = (t: number) => (t === 0 ? datesAt(road.since, i) : t === 1 ? datesAt(road.since, i + 1) : ends);
    for (const [from, to] of left) {
      if (!open || from > 0) {
        open = { points: [between(a, b, from)], dates: [dates(from)], drawn: [] };
        pieces.push(open);
      }
      open.points.push(between(a, b, to));
      open.dates.push(dates(to));
      // Only a whole segment kept as it is has its held dates; a stretch cut from one is the town's own.
      open.drawn.push(gone.length === 0 ? road.drawn?.[i] ?? null : null);
      if (to < 1) open = null;
    }
    if (left.length === 0 || left[left.length - 1][1] < 1) open = null;
  }
  if (!touched) return null;
  return pieces.map(({ points, dates, drawn }, n) => {
    const id = n === 0 ? road.id : idAt(`${road.id}~`, points[0][0], points[0][1]);
    return roadOf(id, road.way, road.kind, points, dates, drawn);
  });
}

function hits(ring: readonly Point[], a: Point, b: Point, margin: number): boolean {
  if (pointInRing(ring, a[0], a[1]) || pointInRing(ring, b[0], b[1])) return true;
  return ring.some(
    (p, i) =>
      segmentHit(a, b, p, ring[(i + 1) % ring.length]) !== null || nearestOnSegment(a, b, p[0], p[1]).distance < margin,
  );
}

/** Separating axes, for the lots, crofts and house parts, which are all rectangles. */
function overlaps(one: readonly Point[], two: readonly Point[]): boolean {
  return [one, two].every((ring) =>
    ring.every(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length];
      const length = distance([ax, ay], [bx, by]);
      if (length === 0) return true;
      const span = (of: readonly Point[]) => of.map(([x, y]) => ((y - ay) * (bx - ax) - (x - ax) * (by - ay)) / length);
      const first = span(one);
      const second = span(two);
      return Math.min(Math.max(...first), Math.max(...second)) - Math.max(Math.min(...first), Math.min(...second)) > TOUCH;
    }),
  );
}

/** A house's own walls and croft. */
function footprint(building: Building, lot: Lot | undefined): Point[][] {
  const parts = building.parts.map((part) => part.ring);
  return lot?.garden ? [...parts, lot.garden.ring] : parts;
}

/** Where a lock's segments that the new town does not have are cut off from it, one lane back to it each. */
function lanes(
  segments: readonly Segment[],
  added: ReadonlySet<Segment>,
  roads: readonly Road[],
  ground: Ground,
  locks: readonly TownLock[],
  notes: TownNote[],
): Road[] {
  if (added.size === 0) return [];
  const locked = new Set(segments.map((s) => segmentKey(s.a, s.b)));
  const outside = roads.flatMap((road) =>
    road.kind === "bridge"
      ? []
      : road.points.slice(1).flatMap((b, i) => {
          const a = road.points[i];
          return locked.has(segmentKey(a, b)) ? [] : [{ a, b }];
        }),
  );
  const ends = outside.flatMap(({ a, b }) => [a, b]);
  const atVertex = new Set(ends.map(pointKey));
  const meets = ([x, y]: Point) =>
    atVertex.has(pointKey([x, y])) || outside.some(({ a, b }) => nearestOnSegment(a, b, x, y).distance <= ON_RING);

  const at = new Map<string, Segment[]>();
  for (const s of segments) {
    for (const key of [pointKey(s.a), pointKey(s.b)]) at.set(key, [...(at.get(key) ?? []), s]);
  }
  const { rings, discs } = lockedThings(locks);
  const blocked = (x: number, y: number) =>
    rings.some((ring) => pointInRing(ring, x, y)) || discs.some((d) => distance([d.x, d.y], [x, y]) < d.r);
  const open = ([x, y]: Point) => ground.waterGap(x, y) >= DRY_GAP && !blocked(x, y);

  const seen = new Set<Segment>();
  const out: Road[] = [];
  for (const first of segments) {
    if (seen.has(first)) continue;
    seen.add(first);
    const group = [first];
    for (let i = 0; i < group.length; i++) {
      for (const key of [pointKey(group[i].a), pointKey(group[i].b)]) {
        for (const next of at.get(key) ?? []) {
          if (seen.has(next)) continue;
          seen.add(next);
          group.push(next);
        }
      }
    }
    // A group the new town has all of is as it was generated.
    if (!group.some((s) => added.has(s))) continue;
    const points = group.flatMap((s) => [s.a, s.b]);
    if (points.some(meets)) continue;

    const starts = points.filter(open);
    const pairs = ends
      .filter(open)
      .flatMap((to) => {
        let from: Point | null = null;
        for (const p of starts) if (!from || distance(p, to) < distance(from, to)) from = p;
        if (!from || ground.side(from[0], from[1]) !== ground.side(to[0], to[1])) return [];
        return [{ from, to, length: distance(from, to) }];
      })
      .sort((x, y) => x.length - y.length || x.to[0] - y.to[0] || x.to[1] - y.to[1]);
    let path: Point[] | null = null;
    for (const { from, to } of pairs.slice(0, LANE_TRIES)) {
      path = routeOnGround({ ground, from, to, lod: 3, blocked });
      if (path) break;
    }
    const born = Math.min(...group.map((s) => s.born));
    if (!path) {
      const lock = locks.find((l) => l.roads.some((r) => r.points.some((p) => pointKey(p) === pointKey(first.a))));
      notes.push({ kind: "road-dropped", ref: lock ? lock.id : first.origin });
      continue;
    }
    const id = idAt("lane", path[0][0], path[0][1]);
    out.push(roadOf(id, id, "spur", path, path.map((): Dates => [born, born, NEVER, NEVER])));
  }
  return out;
}

/** The locks laid over the finished town. Where the town already is as locked, nothing changes. */
export function layLocks(input: { locks: readonly TownLock[]; ground: Ground; town: Built }): {
  town: Built;
  notes: TownNote[];
} {
  const locks = copy(inOrder(input.locks));
  const { town, ground } = input;
  const notes: TownNote[] = [];
  if (locks.length === 0) return { town, notes };
  const rings = locks.map((lock) => lock.ring);
  const within = (ring: readonly Point[]) => {
    const [x, y] = ringCentroid(ring);
    return rings.some((r) => pointInRing(r, x, y));
  };

  // Roads: what the new town has of a locked stretch stays where it is, with the locked dates.
  const segments = lockedSegments(locks);
  const held = new Map(segments.map((s) => [segmentKey(s.a, s.b), s]));
  const found = new Set<Segment>();
  for (const road of town.roads) {
    for (let i = 0; i + 1 < road.points.length; i++) {
      const segment = held.get(segmentKey(road.points[i], road.points[i + 1]));
      if (!segment) continue;
      found.add(segment);
      const forward = pointKey(segment.a) === pointKey(road.points[i]);
      const [one, two] = forward ? [segment.from, segment.to] : [segment.to, segment.from];
      road.since.forEach((dates, c) => {
        dates[i] = one[c];
        dates[i + 1] = two[c];
      });
      road.drawn ??= road.points.slice(1).map(() => null);
      road.drawn[i] = segment.drawn;
    }
  }
  const whole = new Set<Road>();
  const roads = town.roads.flatMap((road) => {
    const pieces = cutRoad(road, rings, new Set(held.keys()));
    if (pieces) return pieces;
    whole.add(road);
    return [road];
  });
  const added = new Set(segments.filter((s) => !found.has(s)));
  const locked = chained([...added]);
  const ways = lanes(segments, added, [...roads, ...locked], ground, locks, notes);
  roads.push(...locked, ...ways);
  const laid = [...[...added].map((s) => [s.a, s.b]), ...ways.flatMap((r) => r.points.slice(1).map((b, i) => [r.points[i], b]))];

  // Houses: a locked one replaces the generated one of its id, and what is in its way goes.
  const lockedLots = new Map(locks.flatMap((lock) => lock.lots).map((lot) => [lot.id, lot]));
  const lockedHouses = new Map(locks.flatMap((lock) => lock.buildings).map((b) => [b.id, b]));
  const generatedLots = new Map(town.lots.map((lot) => [lot.id, lot]));
  const generatedHouses = new Map(town.buildings.map((b) => [b.id, b]));
  const changed: Point[][] = [];
  // A pinned house takes the ground of its own roofs and no more: the towns it stands in lay lots against each other's crofts.
  const pinnedHouses = new Set(locks.filter(isHouseLock).flatMap((lock) => lock.buildings.map((b) => b.id)));
  const pinnedLots = new Set(locks.filter(isHouseLock).flatMap((lock) => lock.lots.map((lot) => lot.id)));
  for (const house of lockedHouses.values()) {
    const lot = lockedLots.get(house.lot);
    const old = generatedHouses.get(house.id);
    const oldLot = old && generatedLots.get(old.lot);
    const shape = (b: Building, l: Lot | undefined) => JSON.stringify([footprint(b, l), l?.ring]);
    if (old && shape(old, oldLot) === shape(house, lot)) continue;
    if (pinnedHouses.has(house.id)) {
      changed.push(...house.parts.map((part) => part.ring));
      continue;
    }
    changed.push(...footprint(house, lot));
    if (lot) changed.push(lot.ring);
  }
  const takenLots = new Set([...lockedHouses.values()].map((b) => b.lot));
  const dropped = new Set<string>();
  for (const house of town.buildings) {
    if (lockedHouses.has(house.id)) continue;
    const lot = generatedLots.get(house.lot);
    const own = footprint(house, lot);
    const inTheWay =
      takenLots.has(house.lot) ||
      within(house.parts[0].ring) ||
      (lot !== undefined && within(lot.ring)) ||
      own.some((ring) => changed.some((other) => overlaps(ring, other))) ||
      house.parts.some((part) => laid.some(([a, b]) => hits(part.ring, a, b, ROAD_CLEAR)));
    if (inTheWay) dropped.add(house.id);
  }
  const buildings = town.buildings
    .filter((b) => !dropped.has(b.id))
    .map((b) => lockedHouses.get(b.id) ?? b);
  buildings.push(...[...lockedHouses.values()].filter((b) => !generatedHouses.has(b.id)));
  const housed = new Set(buildings.map((b) => b.lot));
  const lots = town.lots.filter((lot) => housed.has(lot.id)).map((lot) => lockedLots.get(lot.id) ?? lot);
  lots.push(...[...lockedLots.values()].filter((lot) => housed.has(lot.id) && !generatedLots.has(lot.id)));

  // Whatever named a road that was cut or is gone names the road it is on now.
  const named = new Map(roads.map((road) => [road.id, road]));
  const nearest = (of: readonly Road[], [x, y]: Point) => {
    let best: { road: Road; distance: number } | null = null;
    for (const road of of) {
      const away = nearestOnPolyline(road.points, x, y).distance;
      if (!best || away < best.distance) best = { road, distance: away };
    }
    return best;
  };
  const rehomed = lots.map((lot) => {
    const own = named.get(lot.road);
    const old = generatedLots.get(lot.id);
    if (own && whole.has(own) && old?.road === lot.road && JSON.stringify(old.ring) === JSON.stringify(lot.ring)) {
      return lot;
    }
    const [a, b] = lot.frontage;
    const front = between(a, b, 0.5);
    const origin = originOf(lot.road);
    const same = nearest(roads.filter((r) => originOf(r.id) === origin), front);
    const best = same && same.distance <= FRONTAGE ? same : nearest(roads, front);
    // A pinned house far from every street fronts none: a road is drawn for the houses that front it (served.ts).
    if (best && best.distance > FRONTAGE && pinnedLots.has(lot.id)) return lot;
    return best ? { ...lot, road: best.road.id } : lot;
  });
  /** The road a point that was on road `id` is on now, or null when none passes there. */
  const onRoad = (id: string, point: Point): string | null => {
    const own = named.get(id);
    if (own && (whole.has(own) || nearestOnPolyline(own.points, point[0], point[1]).distance <= ON_ROAD)) return id;
    const best = nearest(roads, point);
    return best && best.distance <= ON_ROAD ? best.road.id : null;
  };
  const bridges = town.bridges.flatMap((bridge) => {
    const road = onRoad(bridge.road, between(bridge.a, bridge.b, 0.5));
    return road === null ? [] : [{ ...bridge, road }];
  });
  const walls = layWalls(town.walls, locks).map((wall) => ({
    ...wall,
    gates: wall.gates.map((gate) => {
      const road = onRoad(gate.road, gate.at) ?? nearest(roads, gate.at)?.road.id;
      return road === undefined ? gate : { ...gate, road };
    }),
  }));

  // A generated landmark or square standing in a lock ring that the lock does not hold has no place there.
  const replace = <T extends { id: string }>(generated: readonly T[], kept: readonly T[], at: (item: T) => Point) => {
    const by = new Map(kept.map((item) => [item.id, item]));
    const out = generated.flatMap((item) => {
      const own = by.get(item.id);
      if (own) return [own];
      const [x, y] = at(item);
      return rings.some((ring) => pointInRing(ring, x, y)) ? [] : [item];
    });
    const there = new Set(generated.map((item) => item.id));
    return [...out, ...[...by.values()].filter((item) => !there.has(item.id))];
  };

  for (const lock of locks) {
    const wet = lock.buildings.some((b) => b.parts.some((p) => p.ring.some(([x, y]) => ground.waterGap(x, y) <= 0)));
    if (wet) notes.push({ kind: "lock-in-water", ref: lock.id });
  }

  return {
    town: {
      roads,
      bridges,
      lots: rehomed,
      buildings,
      landmarks: replace(town.landmarks, locks.flatMap((lock) => lock.landmarks), (mark) => mark.at),
      squares: replace(town.squares, locks.flatMap((lock) => lock.squares), (square) =>
        ringCentroid(square.stages[square.stages.length - 1].ring),
      ),
      walls,
    },
    notes,
  };
}
