/*
 * Realms and their borders. The seats are the capital and up to two cities farthest from the seats so far; a realm is
 * what its seat reaches most easily (a flood over the grid in which mountains and rivers are dear and the sea dearer
 * than flat land), so a border follows a range or a river where there is one. Borders are the lines between the
 * land nodes two realms hold, chained and smoothed. A realm is lettered where it is widest.
 */
import { NEUTRAL_DIALS, type Dials } from "@/mapwright/lib/land/params";
import { flood, type FloodResult } from "@/mapwright/lib/flood";
import { chamfer } from "@/mapwright/lib/land/grid";
import { realmName } from "@/mapwright/lib/land/names";
import { isLand, nodeOf, nodeX, nodeY, onRiver, onSheet, SHEET_INSET } from "@/mapwright/lib/land/nodes";
import { chaikin } from "@/mapwright/lib/polyline";
import type { LandBorder, LandGrid, LandRealm, LandSettlement } from "@/mapwright/public/land";
import type { Point, Seed } from "@/mapwright/public/types";

/** No realm stands before this year (the canvas's frame 09 draws none); a border waits for the later of its realms. */
export const REALMS_FROM = 0.42;
/** The share of the years left that a realm's founding spreads over, in the order its seat was founded. */
export const REALM_SPREAD = 0.5;
const RIDGE_COST = 15;
const RIVER_COST = 2.5;
const SEA_COST = 2.4;
const DIAGONAL = 1.4142135623730951;
/** What a mountain costs the lettering's place, in nodes of room. */
const LETTER_RIDGE = 30;
/** A border shorter than this many segments is a crumb of coast, not a line. */
const LEAST_SEGMENTS = 4;
const FAR = 1e6;
/** Passes of pulling a border's corners together, and how far, in nodes, a corner may leave the lattice's line. */
const RELAX_PASSES = 8;
const RELAX_REACH = 0.7;

/**
 * The seats: every capital, then the cities farthest from the seats so far, up to the realms dial, which is a ceiling
 * (a land with fewer cities has fewer realms; one with none, because its capital and cities were taken off, has none).
 */
export function seatsOf(settlements: readonly LandSettlement[], dials: Dials = NEUTRAL_DIALS): LandSettlement[] {
  const reachable = settlements.filter((s) => !s.isolated);
  const seats = reachable.filter((s) => s.tier === 3).slice(0, dials.realms);
  if (seats.length === 0) {
    const top = [...reachable].filter((s) => s.tier >= 2).sort((a, b) => b.tier - a.tier || a.born - b.born || (a.id < b.id ? -1 : 1))[0];
    if (top) seats.push(top);
  }
  const cities = reachable.filter((s) => s.tier === 2 && !seats.includes(s));
  while (seats.length < dials.realms && cities.length > 0) {
    let pick = 0;
    let far = -1;
    cities.forEach((city, k) => {
      let near = Infinity;
      for (const seat of seats) near = Math.min(near, (city.x - seat.x) * (city.x - seat.x) + (city.y - seat.y) * (city.y - seat.y));
      if (near > far) {
        far = near;
        pick = k;
      }
    });
    seats.push(cities.splice(pick, 1)[0]);
  }
  return seats;
}

/** What one step between neighbouring nodes costs a realm: its cells are found by the same measure (cells.ts). */
export function stepCost(grid: LandGrid, riverFlow: Float32Array, from: number, to: number): number {
  const diagonal = Math.abs(to - from) !== 1 && Math.abs(to - from) !== grid.cols;
  const weight = isLand(grid, to) ? 1 + grid.ridge[to] * RIDGE_COST + (onRiver(riverFlow, to) ? RIVER_COST : 0) : SEA_COST;
  return (diagonal ? DIAGONAL : 1) * weight;
}

/** Writes the realm each land node belongs to (and -1 for the sea) into `grid.realm`; the flood that found them. */
export function holdLand(grid: LandGrid, seats: readonly LandSettlement[], riverFlow: Float32Array): FloodResult {
  const { cols, rows } = grid;
  const held = flood({
    cols,
    rows,
    seeds: seats.map((seat, k) => ({ index: nodeOf(grid, seat.x, seat.y), cost: 0, label: k })),
    relax: (cost, from, to) => cost + stepCost(grid, riverFlow, from, to),
  });
  for (let i = 0; i < cols * rows; i++) grid.realm[i] = isLand(grid, i) ? held.label[i] : -1;
  return held;
}

interface Dual {
  /** Quad key: the vertex at the centre of four nodes. */
  a: number;
  b: number;
}

/** One unbroken stretch where realms `lo` and `hi` meet: the `n`th of that pair, as the lattice vertices along it. */
export interface BorderChain {
  lo: number;
  hi: number;
  n: number;
  line: number[];
}

/** Where the realms of `realm` meet, by pair. Ids stay under 16; -1 meets nothing. */
export function borderChains(grid: LandGrid, realm: Int8Array): BorderChain[] {
  const { cols, rows } = grid;
  const byPair = new Map<number, Dual[]>();
  const key = (qc: number, qr: number): number => (qr + 1) * cols + qc;
  const meet = (u: number, v: number, a: Dual): void => {
    const ru = realm[u];
    const rv = realm[v];
    if (ru < 0 || rv < 0 || ru === rv) return;
    const pair = Math.min(ru, rv) * 16 + Math.max(ru, rv);
    const list = byPair.get(pair);
    if (list) list.push(a);
    else byPair.set(pair, [a]);
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = r * cols + c;
      if (c < cols - 1) meet(u, u + 1, { a: key(c, r - 1), b: key(c, r) });
      if (r < rows - 1) meet(u, u + cols, { a: key(c - 1, r), b: key(c, r) });
    }
  }
  const chains: BorderChain[] = [];
  for (const pair of [...byPair.keys()].sort((x, y) => x - y)) {
    const lo = pair >> 4;
    const hi = pair & 15;
    chainDuals(byPair.get(pair) as Dual[]).forEach((line, n) => {
      if (line.length - 1 >= LEAST_SEGMENTS) chains.push({ lo, hi, n, line });
    });
  }
  return chains;
}

/** A chain in metres, smoothed. */
export function borderLine(grid: LandGrid, chain: BorderChain): Point[] {
  const { cols } = grid;
  const point = (vertex: number): Point => {
    const qc = vertex % cols;
    const qr = (vertex - qc) / cols - 1;
    return [(grid.ix0 + qc + 0.5) * grid.step, (grid.iy0 + qr + 0.5) * grid.step];
  };
  const closed = chain.line[0] === chain.line[chain.line.length - 1];
  return chaikin(relax(chain.line.map(point), grid.step * RELAX_REACH, closed), 2);
}

/** The lines where two realms meet, in metres, smoothed. */
export function bordersOf(grid: LandGrid, realms: readonly LandRealm[]): LandBorder[] {
  return borderChains(grid, grid.realm).map((chain) => {
    const { lo, hi, n } = chain;
    const born = Math.max(realms[lo]?.born ?? 0, realms[hi]?.born ?? 0);
    return { id: `border-${lo}-${hi}-${n}`, points: borderLine(grid, chain), born, between: [lo, hi] };
  });
}

/**
 * A border read off the lattice is a staircase at the nodes' spacing. Each corner is pulled towards the middle of its
 * neighbours, a few times over, and never further than `reach` from where the lattice put it, so the line stays where
 * the two realms meet. The ends are held where they are, so borders still meet at their junctions and the coast.
 */
function relax(line: readonly Point[], reach: number, closed: boolean): Point[] {
  let points = line.map((p): Point => [p[0], p[1]]);
  const n = points.length;
  for (let pass = 0; pass < RELAX_PASSES; pass++) {
    const next = points.map((p): Point => [p[0], p[1]]);
    for (let i = closed ? 0 : 1; i < n - 1; i++) {
      const before = points[i === 0 ? n - 2 : i - 1];
      const after = points[i + 1];
      const x = 0.5 * points[i][0] + 0.25 * (before[0] + after[0]);
      const y = 0.5 * points[i][1] + 0.25 * (before[1] + after[1]);
      const dx = x - line[i][0];
      const dy = y - line[i][1];
      const away = Math.sqrt(dx * dx + dy * dy);
      const k = away > reach ? reach / away : 1;
      next[i] = [line[i][0] + dx * k, line[i][1] + dy * k];
    }
    if (closed) next[n - 1] = next[0];
    points = next;
  }
  return points;
}

/** Segments joined end to end into lines, from the ends and junctions first, then the rings that are left. */
function chainDuals(segments: readonly Dual[]): number[][] {
  const at = new Map<number, number[]>();
  segments.forEach((s, k) => {
    for (const v of [s.a, s.b]) {
      const list = at.get(v);
      if (list) list.push(k);
      else at.set(v, [k]);
    }
  });
  const used = new Uint8Array(segments.length);
  const lines: number[][] = [];
  const walk = (start: number, first: number): void => {
    const line = [start];
    let here = start;
    let seg = first;
    for (;;) {
      used[seg] = 1;
      const s = segments[seg];
      here = s.a === here ? s.b : s.a;
      line.push(here);
      const next = (at.get(here) ?? []).find((k) => !used[k]);
      if (next === undefined) break;
      seg = next;
    }
    lines.push(line);
  };
  const ends = [...at.keys()].filter((v) => (at.get(v) as number[]).length !== 2).sort((x, y) => x - y);
  for (const v of ends) {
    for (const k of at.get(v) as number[]) if (!used[k]) walk(v, k);
  }
  segments.forEach((s, k) => {
    if (!used[k]) walk(s.a, k);
  });
  return lines;
}

/** `grid.edge`: nodes from the shore or from a border, whichever is nearer; 0 over the sea. */
export function edgeOf(grid: LandGrid): void {
  const { cols, rows, realm } = grid;
  const far = new Float32Array(cols * rows);
  for (let i = 0; i < far.length; i++) far[i] = isLand(grid, i) ? FAR : 0;
  const fence = (u: number, v: number): void => {
    if (realm[u] >= 0 && realm[v] >= 0 && realm[u] !== realm[v]) far[u] = far[v] = 0;
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = r * cols + c;
      if (c < cols - 1) fence(u, u + 1);
      if (r < rows - 1) fence(u, u + cols);
    }
  }
  grid.edge.set(chamfer(far, cols, rows));
}

/**
 * `edgeOf` for the realms of another year, into an array of its own. Dry land is where today's realms are
 * (`grid.realm`), so a frontier with land nobody holds yet counts as a border too.
 */
export function edgeFor(grid: LandGrid, realm: Int8Array): Float32Array {
  const { cols, rows } = grid;
  const dry = grid.realm;
  const far = new Float32Array(cols * rows);
  for (let i = 0; i < far.length; i++) far[i] = dry[i] >= 0 ? FAR : 0;
  const fence = (u: number, v: number): void => {
    if (dry[u] >= 0 && dry[v] >= 0 && realm[u] !== realm[v]) far[u] = far[v] = 0;
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = r * cols + c;
      if (c < cols - 1) fence(u, u + 1);
      if (r < rows - 1) fence(u, u + cols);
    }
  }
  return chamfer(far, cols, rows);
}

/**
 * Where a realm's name is lettered: the node of the realm furthest from shore and border, not in the mountains;
 * `fallback` for a realm with no node on the sheet. `realm` and `edge` are the grid's, or another year's.
 */
export function labelOf(grid: LandGrid, realm: Int8Array, edge: Float32Array, index: number, fallback: Point): Point {
  let best = -1;
  let bestScore = -Infinity;
  for (let i = 0; i < grid.cols * grid.rows; i++) {
    if (realm[i] !== index || !onSheet(grid, i, SHEET_INSET)) continue;
    const score = edge[i] - grid.ridge[i] * LETTER_RIDGE;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best < 0 ? fallback : [nodeX(grid, best), nodeY(grid, best)];
}

export interface Realms {
  realms: LandRealm[];
  borders: LandBorder[];
  /** The flood the realms were found by (parents first in `order`); absent where no realm was laid. */
  reach?: FloodResult;
}

/** Fills `grid.realm` and `grid.edge`, and each settlement's realm; the realms and their borders. */
export function realmsOf(
  grid: LandGrid,
  seed: Seed,
  settlements: LandSettlement[],
  riverFlow: Float32Array,
  dials: Dials = NEUTRAL_DIALS,
): Realms {
  if (settlements.length < 2) return { realms: [], borders: [] };
  const seats = seatsOf(settlements, dials);
  if (seats.length === 0) return { realms: [], borders: [] };
  const reach = holdLand(grid, seats, riverFlow);
  edgeOf(grid);
  const taken = new Set<string>();
  const realms: LandRealm[] = seats.map((seat, id) => ({
    id,
    name: realmName(seed, id, taken),
    seat: seat.id,
    born: REALMS_FROM + REALM_SPREAD * seat.born,
    label: labelOf(grid, grid.realm, grid.edge, id, [seat.x, seat.y]),
  }));
  for (const s of settlements) s.realm = isLand(grid, nodeOf(grid, s.x, s.y)) ? grid.realm[nodeOf(grid, s.x, s.y)] : -1;
  return { realms, borders: bordersOf(grid, realms), reach };
}
