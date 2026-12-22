/*
 * The lakes of a land: the bowls the drainage fills that are both deep and broad. The priority flood (rivers.ts)
 * leaves each land node with the level its basin fills to (`cost`); a bowl is the nodes under that level. It is a lake,
 * at its spill, when it is `LAKE_SPILL` deep and `LAKE_AREA` wide, or holds standing water of its own (a sea stroke
 * inland); every other bowl is breached (breach.ts cuts its way out into the heights). A bowl too big to be one body
 * of water with an outlet is held as a terminal lake that carries nothing on.
 */
import { NEUTRAL_DIALS, type Dials } from "@/mapwright/lib/land/params";
import { lakeName } from "@/mapwright/lib/land/names";
import { flood } from "@/mapwright/lib/flood";
import { contourLines, smoothLine } from "@/mapwright/lib/land/coast";
import type { LandGrid, LandLake } from "@/mapwright/public/land";
import type { Point, Seed } from "@/mapwright/public/types";

/** Metres the deepest node must lie under the spill for a bowl to hold a lake. */
export const LAKE_SPILL = 80;
/** Square metres under water for a bowl to hold a lake. */
export const LAKE_AREA = 60_000_000;
/** The most of the land's ground the lakes take: the deepest bowls hold them, and the rest are breached. */
export const LAKE_SHARE = 0.026;
/** Nodes at or under the sea's level that make a bowl a lake whatever its depth: less is a speck, and is filled. */
export const LAKE_WATER = 4;
/**
 * Square metres over which a bowl is too big to be filled to its spill. It is held as a terminal lake of this much,
 * its lowest nodes, with no outflow: the rest of the bowl is dry land that drains into it (rivers.ts floods again).
 */
export const LAKE_HUGE = 300_000_000;
/** An island smaller than this share of a node's ground is left under the water. */
const ISLAND = 0.25;
/** Square metres of water a lake needs to carry a name. */
const NAMED_AREA = 220_000_000;
/** Metres a node must lie under the fill level to count as under water at all (the flood's own slack is under this). */
const SUBMERGED = 0.5;

/** `of` while the bowls are found: the nodes of one already walked. */
const SEEN = -2;

/** One bowl of the drainage. */
export interface Basin {
  /** Keyed by where its first node lies on the lattice, so it is the same lake whatever else the land holds. */
  id: string;
  /** The nodes under water, ascending. */
  cells: number[];
  /** Metres: the surface, the height the bowl spills at. */
  level: number;
  terminal: boolean;
  /** The lake node the water leaves by and the node it runs on to; -1 for both when it leaves nowhere a river can follow. */
  exit: number;
  spill: number;
  /** Where the water leaves, on the shore; null with no exit. */
  outflow: Point | null;
}

const hugeOf = (grid: LandGrid): number => Math.max(1, Math.round(LAKE_HUGE / (grid.step * grid.step)));

/** The node a bowl is deepest at. */
function floorOf(grid: LandGrid, cells: readonly number[]): number {
  let floor = cells[0];
  for (const cell of cells) if (grid.height[cell] < grid.height[floor]) floor = cell;
  return floor;
}

/** The nodes a too-big bowl's lake holds: its own share of `LAKE_HUGE`, keyed by its floor, so no two big lakes are one size. */
function capOf(grid: LandGrid, floor: number): number {
  const gx = grid.ix0 + (floor % grid.cols);
  const gy = grid.iy0 + Math.floor(floor / grid.cols);
  const share = 0.45 + (((Math.imul(gx, 73_856_093) ^ Math.imul(gy, 19_349_663)) >>> 0) % 56) / 100;
  return Math.max(1, Math.round(hugeOf(grid) * share));
}

export interface Basins {
  /** The basin each node is under water in; -1 elsewhere. */
  of: Int32Array;
  list: Basin[];
  /** The fill level of each node (the flood's cost). */
  cost: Float64Array;
}

function idOf(grid: LandGrid, first: number): string {
  // (Not `nodes.ts`, which reads rivers.ts, which reads this.)
  return `lake-${grid.ix0 + (first % grid.cols)}-${grid.iy0 + (first - (first % grid.cols)) / grid.cols}`;
}

function xy(grid: LandGrid, i: number): Point {
  return [(grid.ix0 + (i % grid.cols)) * grid.step, (grid.iy0 + (i - (i % grid.cols)) / grid.cols) * grid.step];
}

/**
 * The lakes of a drainage: `cost` is the flood's fill level of every node and `down` where each drains to. A bowl is
 * the nodes that lie under their fill level (or at or below the sea's), joined four ways. Standing water is always a
 * lake; of the other bowls deep and broad enough, the deepest are, while the lakes' share of the land lasts. `skip`
 * nodes are the sinks of a terminal lake already.
 */
export function basinsOf(grid: LandGrid, sea: Uint8Array, cost: Float64Array, down: Int32Array, skip: ReadonlySet<number> = new Set(), dials: Dials = NEUTRAL_DIALS): Basins {
  const { cols, rows, height, step } = grid;
  const size = cols * rows;
  const of = new Int32Array(size).fill(-1);
  const list: Basin[] = [];
  /** The nodes a bowl's lake would hold, and what made it one. */
  const bowls: { cells: number[]; level: number; deepest: number; water: boolean }[] = [];
  const submerged = (i: number): boolean => !sea[i] && !skip.has(i) && Number.isFinite(cost[i]) && (cost[i] - height[i] > SUBMERGED || height[i] <= 0);

  for (let start = 0; start < size; start++) {
    if (of[start] !== -1 || !submerged(start)) continue;
    const cells: number[] = [start];
    // Marked so it is not grown again; only the lakes are marked for good, once every bowl is found.
    of[start] = SEEN;
    let level = cost[start];
    let deepest = 0;
    let water = 0;
    // What is left of a bowl round its terminal lake is no second lake: it is cut through, into that one.
    let rim = false;
    for (let head = 0; head < cells.length; head++) {
      const at = cells[head];
      level = Math.min(level, cost[at]);
      deepest = Math.max(deepest, cost[at] - height[at]);
      if (height[at] <= 0) water++;
      const c = at % cols;
      for (const to of [c > 0 ? at - 1 : -1, c < cols - 1 ? at + 1 : -1, at >= cols ? at - cols : -1, at < size - cols ? at + cols : -1]) {
        if (to >= 0 && skip.has(to)) rim = true;
        if (to < 0 || of[to] !== -1 || !submerged(to)) continue;
        of[to] = SEEN;
        cells.push(to);
      }
    }
    const standing = water >= LAKE_WATER;
    if (!rim && (standing || (deepest >= LAKE_SPILL && cells.length * step * step >= LAKE_AREA))) bowls.push({ cells, level, deepest, water: standing });
  }
  of.fill(-1);
  let land = 0;
  for (let i = 0; i < size; i++) if (!sea[i]) land++;
  let room = LAKE_SHARE * dials.lakes * land - skip.size;
  bowls.sort((a, b) => Number(b.water) - Number(a.water) || b.deepest - a.deepest || a.cells[0] - b.cells[0]);
  for (const bowl of bowls) {
    const takes = bowl.cells.length <= hugeOf(grid) ? bowl.cells.length : capOf(grid, floorOf(grid, bowl.cells));
    if (!bowl.water && takes > room) continue;
    room -= takes;
    for (const cell of bowl.cells) of[cell] = list.length;
    bowl.cells.sort((a, b) => a - b);
    list.push({ id: idOf(grid, bowl.cells[0]), ...exitOf(grid, sea, cost, down, of, bowl.cells, bowl.level) });
  }
  return { of, list, cost };
}

/**
 * The lowest nodes of every bowl over `LAKE_HUGE`, each as one terminal lake: grown from the bowl's floor
 * by rising level, so its shore is the ground's own contour at the level it reaches.
 */
export function terminalsOf(grid: LandGrid, basins: Basins): Basin[] {
  const { height } = grid;
  const most = hugeOf(grid);
  const out: Basin[] = [];
  for (const basin of basins.list) {
    if (basin.cells.length <= most) continue;
    const inside = new Set(basin.cells);
    const floor = floorOf(grid, basin.cells);
    const grown = flood({
      cols: grid.cols,
      rows: grid.rows,
      seeds: [{ index: floor, cost: height[floor] }],
      relax: (cost, _from, to) => (inside.has(to) ? Math.max(height[to], cost) : Infinity),
      diagonals: false,
    });
    const cells = Array.from(grown.order.slice(0, capOf(grid, floor))).sort((a, b) => a - b);
    let level = -Infinity;
    for (const cell of cells) level = Math.max(level, height[cell]);
    out.push({ id: idOf(grid, cells[0]), cells, level, terminal: true, exit: -1, spill: -1, outflow: null });
  }
  return out;
}

/** Where the water of one bowl leaves it: the lowest node whose way down is out of the bowl, onto dry land. */
function exitOf(grid: LandGrid, sea: Uint8Array, cost: Float64Array, down: Int32Array, of: Int32Array, cells: number[], level: number): Omit<Basin, "id"> {
  let exit = -1;
  for (const cell of cells) {
    const next = down[cell];
    if (next < 0 || sea[next] || of[next] >= 0) continue;
    if (exit < 0 || cost[cell] < cost[exit]) exit = cell;
  }
  if (exit < 0) return { cells, level, terminal: false, exit: -1, spill: -1, outflow: null };
  const spill = down[exit];
  const [ax, ay] = xy(grid, exit);
  const [bx, by] = xy(grid, spill);
  const span = grid.height[spill] - grid.height[exit];
  const t = span > 1e-6 ? Math.max(0, Math.min(1, (level - grid.height[exit]) / span)) : 0.5;
  return { cells, level, terminal: false, exit, spill, outflow: [ax + (bx - ax) * t, ay + (by - ay) * t] };
}

/** Where a stream running from `before` to the water node `cell` meets a surface at `level`, and a little past it. */
export function shoreOf(grid: LandGrid, before: number, cell: number, level: number, run: number): Point {
  const [ax, ay] = xy(grid, before);
  const [bx, by] = xy(grid, cell);
  const hb = grid.height[before];
  const hw = grid.height[cell];
  const span = hw - hb;
  const t0 = span < -1e-6 ? (level - hb) / span : 0.5;
  const t = Math.max(0, Math.min(1, t0 + run));
  return [ax + (bx - ax) * t, ay + (by - ay) * t];
}

/** The area inside a closed ring (first point repeated), signed by the way it winds. */
function turnOf(ring: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return sum / 2;
}

/** The outline of one basin: the contour of the ground at the water's level round it, the largest ring, and the rings inside it. */
function ringOf(grid: LandGrid, basin: Basin, basins: Basins, index: number): Pick<LandLake, "ring" | "islands"> {
  const { cols, rows, height } = grid;
  const { of, cost } = basins;
  let c0 = cols;
  let c1 = 0;
  let r0 = rows;
  let r1 = 0;
  for (const cell of basin.cells) {
    const c = cell % cols;
    const r = (cell - c) / cols;
    c0 = Math.min(c0, c);
    c1 = Math.max(c1, c);
    r0 = Math.min(r0, r);
    r1 = Math.max(r1, r);
  }
  c0 = Math.max(0, c0 - 1);
  r0 = Math.max(0, r0 - 1);
  c1 = Math.min(cols - 1, c1 + 1);
  r1 = Math.min(rows - 1, r1 + 1);
  const nc = c1 - c0 + 1;
  const nr = r1 - r0 + 1;
  /** The water's level at a node of the lake: the flood's own, which a big bowl lets rise a little across it; a terminal lake's is flat. */
  const levelAt = (i: number): number => (basin.terminal ? basin.level : cost[i]);
  const values = new Float32Array(nc * nr);
  for (let r = 0; r < nr; r++) {
    for (let c = 0; c < nc; c++) {
      const i = (r0 + r) * cols + c0 + c;
      // Water is how far the ground lies under the water, below zero; any other node is above it: by its own height over
      // the level of the water beside it, or a hair above where there is none.
      if (of[i] === index) {
        values[r * nc + c] = height[i] - levelAt(i);
        continue;
      }
      let level = basin.level;
      for (const to of [c > 0 ? i - 1 : -1, c < nc - 1 ? i + 1 : -1, r > 0 ? i - cols : -1, r < nr - 1 ? i + cols : -1]) {
        if (to >= 0 && of[to] === index) level = Math.min(level, levelAt(to));
      }
      values[r * nc + c] = Math.max(height[i] - level, 0.01);
    }
  }
  const window: LandGrid = { ...grid, ix0: grid.ix0 + c0, iy0: grid.iy0 + r0, cols: nc, rows: nr };
  const lines = contourLines(window, values, 0).map((line) => {
    const smooth = smoothLine(line, 1);
    return { ring: smooth.length > 1 ? smooth.slice(0, -1) : smooth, area: turnOf(smooth) };
  });
  lines.sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
  const shore = lines[0]?.ring ?? [];
  const way = Math.sign(lines[0]?.area ?? 1);
  const least = ISLAND * grid.step * grid.step;
  // The nonzero fill cuts an island out of its lake only if the two wind opposite ways; every shore winds the same way.
  const islands = lines
    .slice(1)
    .filter((line) => Math.abs(line.area) >= least && ringHas(shore, line.ring[0][0], line.ring[0][1]))
    .map((line) => (Math.sign(line.area) === 1 ? [...line.ring].reverse() : line.ring));
  return { ring: way < 0 ? [...shore].reverse() : shore, islands };
}

/** The lakes of a land, keyed by where their first node lies on the lattice. */
export function lakesOf(grid: LandGrid, basins: Basins, seed: Seed, _dials: Dials = NEUTRAL_DIALS): LandLake[] {
  const taken = new Set<string>();
  return basins.list.map((basin, index) => {
    const lake: LandLake = {
      id: basin.id,
      ...ringOf(grid, basin, basins, index),
      level: basin.level,
      outflow: basin.outflow,
      terminal: basin.terminal,
      nodes: basin.cells.length,
    };
    if (basin.cells.length * grid.step * grid.step >= NAMED_AREA) {
      const first = basin.cells[0];
      lake.name = lakeName(seed, grid.ix0 + (first % grid.cols), grid.iy0 + Math.floor(first / grid.cols), taken);
    }
    return lake;
  });
}

/** The grid as the people see it: a lake's nodes are water (below the sea), so no place, road or border is laid on one. */
export function lakesAsWater(grid: LandGrid, basins: Basins): LandGrid {
  if (basins.list.length === 0) return grid;
  const height = grid.height.slice();
  for (let i = 0; i < height.length; i++) if (basins.of[i] >= 0) height[i] = -1;
  return { ...grid, height };
}

/** Whether the point (x, y) lies inside a closed ring (first point not repeated), by the even-odd rule. */
export function ringHas(ring: readonly Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The lakes a point could lie in, by a coarse grid of their outlines' boxes, built once per list. */
interface LakeIndex {
  cell: number;
  boxes: { x0: number; y0: number; x1: number; y1: number }[];
  at: Map<number, number[]>;
}

const INDEX_CELL = 32_768;
const indexes = new WeakMap<readonly LandLake[], LakeIndex>();

function indexOf(lakes: readonly LandLake[]): LakeIndex {
  let known = indexes.get(lakes);
  if (known) return known;
  const index: LakeIndex = { cell: INDEX_CELL, boxes: [], at: new Map() };
  lakes.forEach((lake, k) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const [x, y] of lake.ring) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    index.boxes.push({ x0, y0, x1, y1 });
    for (let cy = Math.floor(y0 / INDEX_CELL); cy <= Math.floor(y1 / INDEX_CELL); cy++) {
      for (let cx = Math.floor(x0 / INDEX_CELL); cx <= Math.floor(x1 / INDEX_CELL); cx++) {
        const key = cy * 65_536 + cx;
        const list = index.at.get(key);
        if (list) list.push(k);
        else index.at.set(key, [k]);
      }
    }
  });
  known = index;
  indexes.set(lakes, known);
  return known;
}

/** Whether the point lies on the water of one lake: inside its shore and off its islands. */
export function onLake(lake: LandLake, x: number, y: number): boolean {
  return ringHas(lake.ring, x, y) && !lake.islands.some((island) => ringHas(island, x, y));
}

/** Whether the point lies on the water of any of `lakes`. */
export function inLake(lakes: readonly LandLake[], x: number, y: number): boolean {
  if (lakes.length === 0) return false;
  const index = indexOf(lakes);
  const near = index.at.get(Math.floor(y / index.cell) * 65_536 + Math.floor(x / index.cell));
  if (!near) return false;
  for (const k of near) {
    const box = index.boxes[k];
    if (x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1 && onLake(lakes[k], x, y)) return true;
  }
  return false;
}
