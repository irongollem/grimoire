/*
 * The blocks between the streets, through the whole history of the town (#1456). The roads born by a moment
 * cut the ground into faces; a later street splits a block into children. So the finest faces are traced once
 * and then the streets are taken away again, youngest first, merging faces back into their parents.
 *
 * All the geometry is done on a quarter-metre integer lattice, so crossings and touchings are decided exactly
 * and the input order cannot matter.
 */
import { angleOf } from "@/mapwright/lib/trig";
import { ringArea, ringCentroid } from "@/mapwright/lib/town/geom";
import { bornForPopulation, idAt } from "@/mapwright/lib/town/params";
import { NEVER, type Block, type Road } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** Lattice units per metre. */
const FINE = 4;
/** An end this near a segment (lattice units) lies on it. */
const ON = 1;
/** Smaller faces are slivers between streets, not ground to build on. */
const MIN_AREA = 60;
const OUTER = 0;
/** No block stands before the town era (1,000 souls): until then a place has trails and houses, not blocks. */
export const FIRST_BLOCKS = bornForPopulation(1000);

interface Spot {
  x: number;
  y: number;
}

interface Segment {
  a: Spot;
  b: Spot;
  born: number;
}

interface Edge {
  u: number;
  v: number;
  born: number;
}

/** Dart 2e runs u to v of edge e, dart 2e + 1 back again, so a dart's twin is d ^ 1. */
interface Graph {
  points: Point[];
  edges: Edge[];
  /** The darts leaving each node, by angle. */
  leaving: number[][];
  /** Where each dart stands in the list of the node it leaves. */
  slot: number[];
}

type Draft = Omit<Block, "id" | "parent"> & { parent: Draft | null };

const spot = ([x, y]: Point): Spot => ({ x: Math.round(x * FINE) + 0, y: Math.round(y * FINE) + 0 });
const keyOf = (p: Spot) => `${p.x},${p.y}`;
const bySpot = (a: Spot, b: Spot) => a.y - b.y || a.x - b.x;

/** Keeps the earliest birth where two roads run over the same stretch. */
function addSegment(into: Map<string, Segment>, p: Spot, q: Spot, born: number): void {
  if (p.x === q.x && p.y === q.y) return;
  const [a, b] = bySpot(p, q) < 0 ? [p, q] : [q, p];
  const key = `${keyOf(a)} ${keyOf(b)}`;
  const had = into.get(key);
  if (!had) into.set(key, { a, b, born });
  else if (born < had.born) had.born = born;
}

function roadSegments(roads: readonly Road[], firstBlocks: number): Segment[] {
  const found = new Map<string, Segment>();
  for (const road of roads) {
    const trail = road.since[0];
    for (let i = 0; i + 1 < road.points.length; i++) {
      const laid = Math.max(trail[i], trail[i + 1]);
      if (laid >= NEVER) continue;
      // Every older track counts as laid at the start of the town era, so the first blocks appear then, together.
      addSegment(found, spot(road.points[i]), spot(road.points[i + 1]), Math.max(laid, firstBlocks));
    }
  }
  return [...found.values()];
}

const turn = (a: Spot, b: Spot, p: Spot) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

/** Cuts every segment where another crosses it or ends on it. */
function split(segments: Segment[]): Segment[] {
  const left = (s: Segment) => Math.min(s.a.x, s.b.x);
  const right = (s: Segment) => Math.max(s.a.x, s.b.x);
  const sorted = [...segments].sort((s, t) => left(s) - left(t) || bySpot(s.a, t.a) || bySpot(s.b, t.b));
  const cuts: Spot[][] = sorted.map(() => []);

  function touch(i: number, p: Spot): void {
    const { a, b } = sorted[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = (p.x - a.x) * dx + (p.y - a.y) * dy;
    const length2 = dx * dx + dy * dy;
    if (along > 0 && along < length2 && Math.abs(turn(a, b, p)) <= ON * Math.sqrt(length2)) cuts[i].push(p);
  }

  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    for (let j = i + 1; j < sorted.length && left(sorted[j]) <= right(s) + ON; j++) {
      const t = sorted[j];
      touch(i, t.a);
      touch(i, t.b);
      touch(j, s.a);
      touch(j, s.b);
      const ta = turn(s.a, s.b, t.a);
      const tb = turn(s.a, s.b, t.b);
      const sa = turn(t.a, t.b, s.a);
      const sb = turn(t.a, t.b, s.b);
      if (ta * tb >= 0 || sa * sb >= 0) continue;
      const u = sa / (sa - sb);
      const at = { x: Math.round(s.a.x + u * (s.b.x - s.a.x)) + 0, y: Math.round(s.a.y + u * (s.b.y - s.a.y)) + 0 };
      cuts[i].push(at);
      cuts[j].push(at);
    }
  }

  const pieces = new Map<string, Segment>();
  sorted.forEach(({ a, b, born }, i) => {
    const along = (p: Spot) => (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y);
    const stops = [a, ...cuts[i].sort((p, q) => along(p) - along(q) || bySpot(p, q)), b];
    for (let k = 0; k + 1 < stops.length; k++) addSegment(pieces, stops[k], stops[k + 1], born);
  });
  return [...pieces.values()];
}

function buildGraph(segments: Segment[]): Graph {
  const spots = new Map<string, Spot>();
  for (const { a, b } of segments) {
    spots.set(keyOf(a), a);
    spots.set(keyOf(b), b);
  }
  const ordered = [...spots.values()].sort(bySpot);
  const index = new Map(ordered.map((p, i) => [keyOf(p), i]));
  const nodeOf = (p: Spot): number => {
    const i = index.get(keyOf(p));
    if (i === undefined) throw new Error("traceBlocks: unknown node");
    return i;
  };
  const points = ordered.map((p): Point => [p.x / FINE, p.y / FINE]);
  const edges = segments
    .map(({ a, b, born }) => ({ u: nodeOf(a), v: nodeOf(b), born }))
    .sort((e, f) => e.u - f.u || e.v - f.v);
  const leaving: number[][] = points.map(() => []);
  edges.forEach(({ u, v }, e) => {
    leaving[u].push(2 * e);
    leaving[v].push(2 * e + 1);
  });
  const head = (d: number) => (d % 2 ? edges[d >> 1].u : edges[d >> 1].v);
  const slot: number[] = [];
  leaving.forEach((darts, n) => {
    const angle = (d: number) => angleOf(points[head(d)][0] - points[n][0], points[head(d)][1] - points[n][1]);
    darts.sort((a, b) => angle(a) - angle(b) || head(a) - head(b));
    darts.forEach((d, i) => (slot[d] = i));
  });
  return { points, edges, leaving, slot };
}

const tail = (graph: Graph, d: number) => (d % 2 ? graph.edges[d >> 1].v : graph.edges[d >> 1].u);

/** The darts round the face on the left of `start`, taking the leftmost living turn at each node. */
function walk(graph: Graph, start: number, alive: (e: number) => boolean): number[] {
  const out: number[] = [];
  let d = start;
  do {
    out.push(d);
    const back = d ^ 1;
    const darts = graph.leaving[tail(graph, back)];
    let i = graph.slot[back];
    do i = (i + darts.length - 1) % darts.length;
    while (!alive(darts[i] >> 1));
    d = darts[i];
  } while (d !== start);
  return out;
}

/** Drops the out-and-back of every dead end, including one that straddles the start. */
function strip(nodes: number[]): number[] {
  const out: number[] = [];
  for (const n of nodes) {
    if (out.length >= 2 && out[out.length - 2] === n) out.pop();
    else out.push(n);
  }
  let from = 0;
  let to = out.length;
  while (to - from >= 3) {
    if (out[to - 1] === out[from + 1]) from += 2;
    else if (out[to - 2] === out[from]) to -= 2;
    else break;
  }
  return out.slice(from, to);
}

function ringOf(graph: Graph, darts: number[]): Point[] {
  return strip(darts.map((d) => tail(graph, d))).map((n): Point => [...graph.points[n]]);
}

function draft(ring: Point[], gone: number): Draft {
  return { ring, born: NEVER, gone, parent: null, ward: null, locked: false };
}

/** `firstBlocks` is the earliest a block can stand; the tests of the tracing itself turn it off with 0. */
export function traceBlocks(roads: readonly Road[], firstBlocks = FIRST_BLOCKS): Block[] {
  const graph = buildGraph(split(roadSegments(roads, firstBlocks)));
  const faceOf: number[] = [];
  /* Per face, and after merging per class root: its area, its block and the darts of its leaf faces. */
  const area: number[] = [0];
  const block: (Draft | null)[] = [null];
  const darts: number[][] = [[]];
  const all: Draft[] = [];

  for (let start = 0; start < 2 * graph.edges.length; start++) {
    if (faceOf[start] !== undefined) continue;
    const round = walk(graph, start, () => true);
    const size = ringArea(round.map((d) => graph.points[tail(graph, d)]));
    // The walk round the outside of a piece of the network turns the other way, or encloses nothing.
    const face = size > 0 ? area.length : OUTER;
    for (const d of round) faceOf[d] = face;
    if (face === OUTER) {
      darts[OUTER].push(...round);
      continue;
    }
    const leaf = size >= MIN_AREA ? draft(ringOf(graph, round), NEVER) : null;
    if (leaf) all.push(leaf);
    area.push(size);
    block.push(leaf);
    darts.push(round);
  }

  const above = area.map((_, i) => i);
  const find = (i: number): number => {
    while (above[i] !== i) {
      above[i] = above[above[i]];
      i = above[i];
    }
    return i;
  };

  const youngest = graph.edges.map((_, e) => e).sort((e, f) => graph.edges[f].born - graph.edges[e].born || e - f);
  for (let from = 0, to = 0; from < youngest.length; from = to) {
    // Streets of one date go together, or a block would be born and replaced at the same moment.
    const born = graph.edges[youngest[from]].born;
    while (to < youngest.length && graph.edges[youngest[to]].born === born) to++;
    const pairs = youngest.slice(from, to).map((e) => [find(faceOf[2 * e]), find(faceOf[2 * e + 1])]);
    for (const [a, b] of pairs) {
      const one = find(a);
      const two = find(b);
      // The lower id stays on top, so the outside is always its own root.
      if (one !== two) above[Math.max(one, two)] = Math.min(one, two);
    }
    const merged = new Map<number, number[]>();
    for (const old of new Set(pairs.flat())) {
      const root = find(old);
      const members = merged.get(root);
      if (members) members.push(old);
      else merged.set(root, [old]);
    }
    for (const [root, members] of merged) {
      if (members.length < 2) continue;
      const children = members.flatMap((m) => block[m] ?? []);
      if (root === OUTER) {
        for (const child of children) child.born = born;
        continue;
      }
      for (const m of members) {
        if (m === root) continue;
        area[root] += area[m];
        for (const d of darts[m]) darts[root].push(d);
      }
      if (children.length === 1) block[root] = children[0];
      if (children.length === 1 || area[root] < MIN_AREA) continue;

      const alive = (e: number) => graph.edges[e].born < born;
      const seen = new Set<number>();
      let round: number[] = [];
      let largest = 0;
      for (const d of darts[root]) {
        if (seen.has(d) || !alive(d >> 1) || find(faceOf[d ^ 1]) === root) continue;
        const next = walk(graph, d, alive);
        for (const step of next) seen.add(step);
        const size = ringArea(next.map((step) => graph.points[tail(graph, step)]));
        if (size > largest) {
          largest = size;
          round = next;
        }
      }
      const parent = draft(ringOf(graph, round), born);
      for (const child of children) {
        child.born = born;
        child.parent = parent;
      }
      block[root] = parent;
      all.push(parent);
    }
  }

  const sorted = all
    .map((d) => ({ d, at: ringCentroid(d.ring), size: ringArea(d.ring) }))
    .sort(
      (a, b) =>
        a.at[1] - b.at[1] || a.at[0] - b.at[0] || a.d.gone - b.d.gone || a.d.born - b.d.born || a.size - b.size,
    );
  const ids = new Map<Draft, string>();
  const taken = new Map<string, number>();
  for (const { d, at } of sorted) {
    const id = idAt("b", at[0], at[1]);
    const before = taken.get(id);
    ids.set(d, before === undefined ? id : `${id}_${before}`);
    taken.set(id, before === undefined ? 1 : before + 1);
  }
  const idOf = (d: Draft): string => {
    const id = ids.get(d);
    if (id === undefined) throw new Error("traceBlocks: block without an id");
    return id;
  };
  return sorted.map(({ d }) => ({ ...d, id: idOf(d), parent: d.parent ? idOf(d.parent) : null }));
}
