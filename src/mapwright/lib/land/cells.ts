/*
 * Today's realms cut into cells: the land round each settlement, found by one more flood with the realm flood's own
 * costs and held inside today's borders. So a cell's edge runs along a ridge or a river wherever there is one, as a
 * border does, and no cell straddles a border of today. The history of the borders is a script over these cells.
 */
import { flood, type FloodResult } from "@/mapwright/lib/flood";
import { latticeOf, nodeOf, onRiver } from "@/mapwright/lib/land/nodes";
import { passReach } from "@/mapwright/lib/land/passes";
import { stepCost } from "@/mapwright/lib/land/realms";
import type { LandCell, LandGrid, LandPass, LandRealm, LandSettlement } from "@/mapwright/public/land";

/** Nodes two settlements of one realm stand apart for each to have a cell: a march, not a parish. */
export const CELL_APART = 9;
export const MAX_CELLS = 96;
/** Ridge from which the ground between two cells is a natural line to fight over. */
const NATURAL_RIDGE = 0.3;

/** A cell before the story has said who held it. */
export type CellSeed = Omit<LandCell, "held">;

/** Where two cells touch over land, counted in segments (two 4-neighbour nodes, one in each). */
export interface CellLine {
  /** The two cells, `a < b`. */
  a: number;
  b: number;
  shared: number;
  /** Segments on a river, on mountains, or within reach of a pass: where a real border would be fought over. */
  natural: number;
  river: number;
  ridge: number;
  pass: number;
  /** The node pairs, flat: `[u0, v0, u1, v1, …]`. */
  segments: Int32Array;
}

export interface Cells {
  /** Per node: the cell, -1 for water and land no realm holds. */
  cell: Int16Array;
  /** The home cells of the realms first, in realm order. */
  cells: CellSeed[];
  /** Per cell, the node of its settlement. */
  nodes: Int32Array;
  /** Per cell, ascending: the cells it shares a line with, and any it is joined to over the sea. */
  neighbours: number[][];
  /** By `pairKey`; a sea link has no line. */
  lines: Map<number, CellLine>;
}

export function pairKey(a: number, b: number): number {
  return a < b ? a * MAX_CELLS + b : b * MAX_CELLS + a;
}

/** `grid.realm` must be today's, and `reach` the flood that laid it. */
export function cellsOf(
  grid: LandGrid,
  realms: readonly Pick<LandRealm, "seat">[],
  settlements: readonly LandSettlement[],
  reach: FloodResult,
  riverFlow: Float32Array,
  passes: readonly LandPass[],
): Cells {
  const { cells, nodes } = seedsOf(grid, realms, settlements, reach);
  const { cols, rows, realm } = grid;
  const spread = flood({
    cols,
    rows,
    seeds: Array.from(nodes, (index, k) => ({ index, cost: 0, label: k })),
    // Water is -1, so this keeps a cell on land as well as inside its realm.
    relax: (cost, from, to) => (realm[to] === realm[from] ? cost + stepCost(grid, riverFlow, from, to) : Infinity),
  });
  const cell = Int16Array.from(spread.label);

  // An island, or the far side of a lake, joins the cell its realm reached it from.
  const carry = new Int16Array(cell.length).fill(-1);
  for (const i of reach.order) {
    const parent = reach.from[i];
    carry[i] = cell[i] >= 0 ? cell[i] : parent >= 0 ? carry[parent] : -1;
    if (cell[i] < 0 && realm[i] >= 0) cell[i] = carry[i];
  }

  gather(grid, cell, nodes);

  const lines = linesOf(grid, cell, riverFlow, passReach(grid, passes));
  const neighbours: number[][] = cells.map(() => []);
  const join = (a: number, b: number): void => {
    if (!neighbours[a].includes(b)) neighbours[a].push(b);
    if (!neighbours[b].includes(a)) neighbours[b].push(a);
  };
  // Neighbours are cells whose own bodies touch, side or corner (the floods that laid them step diagonally). A scrap
  // lying apart from its cell joins nothing: a realm held together by one would be in pieces on the map.
  const main = bodies(grid, cell, nodes);
  for (let i = 0; i < cell.length; i++) {
    if (!main[i]) continue;
    const c = i % cols;
    for (const to of [c < cols - 1 ? i + 1 : -1, i + cols, c > 0 ? i + cols - 1 : -1, c < cols - 1 ? i + cols + 1 : -1]) {
      if (to >= 0 && to < cell.length && main[to] && cell[i] !== cell[to]) join(cell[i], cell[to]);
    }
  }

  // A cell no land joins to its own realm is joined to where the realm crossed the water to it.
  const lone = cells.map((c, k) => !neighbours[k].some((other) => cells[other].owner === c.owner));
  cells.forEach((_, k) => {
    if (!lone[k]) return;
    for (let i = reach.from[nodes[k]]; i >= 0; i = reach.from[i]) {
      if (realm[i] >= 0 || carry[i] < 0 || carry[i] === k) continue;
      join(k, carry[i]);
      return;
    }
  });
  for (const list of neighbours) list.sort((a, b) => a - b);

  return { cell, cells, nodes, neighbours, lines };
}

/** The up to eight nodes round node `i`. */
function around({ cols, rows }: LandGrid, i: number): number[] {
  const c = i % cols;
  const r = (i - c) / cols;
  const out: number[] = [];
  for (let nr = Math.max(0, r - 1); nr <= Math.min(rows - 1, r + 1); nr++) {
    for (let nc = Math.max(0, c - 1); nc <= Math.min(cols - 1, c + 1); nc++) if (nr !== r || nc !== c) out.push(nr * cols + nc);
  }
  return out;
}

/** 1 for each node of a cell's own body: what lies in one piece with its settlement. */
function bodies(grid: LandGrid, cell: Int16Array, nodes: Int32Array): Uint8Array {
  const main = new Uint8Array(cell.length);
  nodes.forEach((start, own) => {
    if (cell[start] !== own) return;
    main[start] = 1;
    const body = [start];
    for (let k = 0; k < body.length; k++) {
      for (const to of around(grid, body[k])) {
        if (cell[to] !== own || main[to]) continue;
        main[to] = 1;
        body.push(to);
      }
    }
  });
  return main;
}

/**
 * Gives every scrap of a cell that lies apart from its settlement to the cell of the same realm it touches most, so a
 * cell that changes hands never leaves bits of a realm standing alone. A scrap no such cell touches is an island's and
 * stays.
 */
function gather(grid: LandGrid, cell: Int16Array, nodes: Int32Array): void {
  const { realm } = grid;
  for (let moved = true; moved; ) {
    moved = false;
    const seen = new Uint8Array(cell.length);
    for (let start = 0; start < cell.length; start++) {
      const own = cell[start];
      if (own < 0 || seen[start]) continue;
      seen[start] = 1;
      const scrap = [start];
      const touches = new Map<number, number>();
      for (let k = 0; k < scrap.length; k++) {
        for (const to of around(grid, scrap[k])) {
          if (cell[to] === own) {
            if (!seen[to]) scrap.push(to);
            seen[to] = 1;
          } else if (cell[to] >= 0 && realm[to] === realm[start]) touches.set(cell[to], (touches.get(cell[to]) ?? 0) + 1);
        }
      }
      if (touches.size === 0 || scrap.includes(nodes[own])) continue;
      const [to] = [...touches].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
      for (const i of scrap) cell[i] = to;
      moved = true;
    }
  }
}

/** The settlements that get a cell: the seats, then the greatest and oldest of the rest, a march apart. */
function seedsOf(
  grid: LandGrid,
  realms: readonly Pick<LandRealm, "seat">[],
  settlements: readonly LandSettlement[],
  reach: FloodResult,
): { cells: CellSeed[]; nodes: Int32Array } {
  const cells: CellSeed[] = [];
  const nodes: number[] = [];
  const add = (node: number, of: string): void => {
    const [ix, iy] = latticeOf(grid, node);
    cells.push({ id: `c-${ix}-${iy}`, of, owner: grid.realm[node] });
    nodes.push(node);
  };
  const seats = new Set<string>();
  realms.forEach((r, k) => {
    seats.add(r.seat);
    const seat = settlements.find((s) => s.id === r.seat) as LandSettlement;
    let node = nodeOf(grid, seat.x, seat.y);
    // Cell k is the home of realm k whatever the lattice rounds a seat on the shore to.
    if (grid.realm[node] !== k) node = reach.order.find((i) => grid.realm[i] === k) as number;
    add(node, seat.id);
  });
  const rest = settlements
    .filter((s) => !seats.has(s.id))
    .sort((a, b) => b.tier - a.tier || a.born - b.born || (a.id < b.id ? -1 : 1));
  for (const s of rest) {
    if (cells.length >= MAX_CELLS) break;
    const node = nodeOf(grid, s.x, s.y);
    const owner = grid.realm[node];
    if (owner < 0) continue;
    const c = node % grid.cols;
    const r = (node - c) / grid.cols;
    const crowded = nodes.some((other, k) => {
      const dc = (other % grid.cols) - c;
      const dr = (other - (other % grid.cols)) / grid.cols - r;
      return cells[k].owner === owner && dc * dc + dr * dr < CELL_APART * CELL_APART;
    });
    if (!crowded) add(node, s.id);
  }
  return { cells, nodes: Int32Array.from(nodes) };
}

function linesOf(grid: LandGrid, cell: Int16Array, riverFlow: Float32Array, nearPass: Uint8Array): Map<number, CellLine> {
  const { cols, rows, ridge } = grid;
  const found = new Map<number, CellLine & { pairs: number[] }>();
  const meet = (u: number, v: number): void => {
    const cu = cell[u];
    const cv = cell[v];
    if (cu < 0 || cv < 0 || cu === cv) return;
    const key = pairKey(cu, cv);
    let line = found.get(key);
    if (!line) {
      line = { a: Math.min(cu, cv), b: Math.max(cu, cv), shared: 0, natural: 0, river: 0, ridge: 0, pass: 0, segments: new Int32Array(0), pairs: [] };
      found.set(key, line);
    }
    const river = onRiver(riverFlow, u) || onRiver(riverFlow, v);
    const high = Math.max(ridge[u], ridge[v]) >= NATURAL_RIDGE;
    const pass = nearPass[u] === 1 || nearPass[v] === 1;
    line.shared++;
    if (river) line.river++;
    if (high) line.ridge++;
    if (pass) line.pass++;
    if (river || high || pass) line.natural++;
    line.pairs.push(u, v);
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = r * cols + c;
      if (c < cols - 1) meet(u, u + 1);
      if (r < rows - 1) meet(u, u + cols);
    }
  }
  return new Map([...found].map(([key, { pairs, ...line }]) => [key, { ...line, segments: Int32Array.from(pairs) }]));
}
