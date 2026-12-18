/*
 * Drainage and rivers, over the base grid only (a region never makes rivers of its own). A priority flood from the
 * sea gives every land cell the neighbour it drains to; rain is gathered downstream in flood order; a river is a
 * chain of cells whose gathered flow is above a threshold, a brook the same from a lower one, so both are read off
 * one drainage. Vertices are nudged by the position hash and smoothed.
 */
import { flood } from "@/mapwright/lib/flood";
import { heightAt } from "@/mapwright/lib/land/grid";
import { rand01, stage } from "@/mapwright/lib/hash";
import { BIOME_INDEX } from "@/mapwright/lib/land/biome";
import { riverName } from "@/mapwright/lib/land/names";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { LandGrid, LandRiver } from "@/mapwright/public/land";
import type { Point, Seed } from "@/mapwright/public/types";

/** Gathered flow, in the canvas's units (a cell of average rain is about 1): a river from here, a brook from here. */
export const RIVER_FLOW = 70;
export const BROOK_FLOW = 24;
/**
 * Cells a river must run to be kept when it is found as a river, and cells any stream must run to be kept at all,
 * the end that meets the sea or another water counting. The short ones a coast throws up are dropped.
 */
const RIVER_CELLS = 6;
const BROOK_CELLS = 3;
/** How far a vertex may stray from its cell's node, as a fraction of the step, each way. */
const JITTER = 0.35;
/** Passes of corner cutting a river gets (each doubles its points). */
export const SMOOTHING = 3;
/** The rivers that are given a name, the biggest first, and how many cells a river must run to be named. */
const NAMED = 12;
const NAMED_CELLS = 18;
/** Metres of height a sea-side step is walked on to make a flat basin drain, so ties always have a way out. */
const EPSILON = 0.05;
/**
 * A bowl deeper than this (metres below its spill level) holds water the grid has no way to draw: a river that runs
 * into one ends there, and the stream that leaves it begins at the spill. Without this a river would climb out.
 */
export const SINK_DEPTH = 50;
/** How far into the sea a mouth runs past the coast, as a share of the last step. */
const MOUTH_RUN = 0.2;

const JITTER_STAGE = stage("land.river.jitter");
const SLACK_STAGE = stage("land.river.slack");

/** What the grid drains to and what it carries. */
export interface Drainage {
  /** The cell each land cell drains to; -1 where the flood did not reach (a land with no sea). */
  down: Int32Array;
  /** Rain gathered downstream, in order: a cell's own plus everything that drains through it. */
  flow: Float32Array;
  /** Cells in flood order: a cell comes after the one it drains to. */
  order: Int32Array;
  /** 1 on sea cells (height at or below 0). */
  sea: Uint8Array;
  /** Metres a land cell lies below the level its basin fills to before it spills: 0 on the slopes, large in a bowl. */
  depth: Float32Array;
}

/** What one cell's own rain comes to: wetter is more, a desert and the ice are much less. */
function rainOf(grid: LandGrid, i: number): number {
  const base = 0.35 + 1.3 * grid.wetness[i];
  if (grid.biome[i] === BIOME_INDEX.sand) return base * 0.3;
  if (grid.warmth[i] < 0.15) return base * 0.6;
  return base;
}

export function drain(grid: LandGrid, seed: Seed): Drainage {
  const { cols, rows, height, ix0, iy0 } = grid;
  const size = cols * rows;
  const sea = new Uint8Array(size);
  for (let i = 0; i < size; i++) sea[i] = height[i] <= 0 ? 1 : 0;

  const seeds: { index: number; cost: number }[] = [];
  for (let i = 0; i < size; i++) {
    if (!sea[i]) continue;
    const c = i % cols;
    const r = (i - c) / cols;
    let shore = false;
    for (let nr = Math.max(0, r - 1); nr <= Math.min(rows - 1, r + 1) && !shore; nr++) {
      for (let nc = Math.max(0, c - 1); nc <= Math.min(cols - 1, c + 1); nc++) {
        if (!sea[nr * cols + nc]) {
          shore = true;
          break;
        }
      }
    }
    if (shore) seeds.push({ index: i, cost: 0 });
  }

  // A flat basin is filled level, and the way out of it is whichever step is cheapest: with every step costing the
  // same a river would run as a ruled line. A step costs a little more or less by the position hash instead.
  const slack = new Float32Array(size);
  for (let i = 0; i < size; i++) slack[i] = EPSILON * (0.4 + 1.2 * rand01(seed, SLACK_STAGE, ix0 + (i % cols), iy0 + Math.floor(i / cols)));
  const reached = flood({
    cols,
    rows,
    seeds,
    relax: (cost, _from, to) => (sea[to] ? Infinity : Math.max(height[to], cost + slack[to])),
  });

  const flow = new Float32Array(size);
  for (let i = 0; i < size; i++) if (!sea[i]) flow[i] = rainOf(grid, i);
  const { order, from } = reached;
  for (let k = order.length - 1; k >= 0; k--) {
    const cell = order[k];
    const parent = from[cell];
    if (parent >= 0 && !sea[parent]) flow[parent] += flow[cell];
  }
  const depth = new Float32Array(size);
  for (let i = 0; i < size; i++) if (!sea[i] && Number.isFinite(reached.cost[i])) depth[i] = reached.cost[i] - height[i];
  return { down: from, flow, order, sea, depth };
}

/** A chain of cells before it is drawn. */
interface Chain {
  cells: number[];
  /** The river or brook this one ran into; -1 for none. */
  joins: number;
  sea: boolean;
  brook: boolean;
}

/** The cells of every river, longest first, then every brook, each claiming its cells so a tributary joins at one. */
function chainsOf(grid: LandGrid, drainage: Drainage): Chain[] {
  const { cols, rows } = grid;
  const size = cols * rows;
  const { down, flow, sea, depth } = drainage;
  const sunk = (i: number): boolean => !sea[i] && depth[i] > SINK_DEPTH;
  const claimed = new Int32Array(size).fill(-1);
  const chains: Chain[] = [];

  function walk(head: number): Chain {
    const cells: number[] = [];
    let joins = -1;
    let at = head;
    for (;;) {
      cells.push(at);
      if (sea[at]) break;
      if (claimed[at] >= 0 && at !== head) {
        joins = claimed[at];
        break;
      }
      claimed[at] = chains.length;
      const next = down[at];
      if (next < 0 || sunk(next)) break;
      at = next;
    }
    // What a chain is called follows what it carries at its head: a short stub of a big stream is still a river.
    return { cells, joins, sea: sea[cells[cells.length - 1]] === 1, brook: flow[head] <= RIVER_FLOW };
  }

  function release(chain: Chain): void {
    for (const cell of chain.cells) if (claimed[cell] === chains.length) claimed[cell] = -1;
  }

  /** Length to the water, for ordering. */
  function runOf(head: number): number {
    let n = 0;
    for (let at = head; at >= 0 && !sea[at] && !sunk(at); at = down[at]) n++;
    return n;
  }

  // Rivers: the cells above the river flow, heads where nothing above it drains in.
  const fed = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    if (!sea[i] && !sunk(i) && flow[i] > RIVER_FLOW && down[i] >= 0 && !sea[down[i]]) fed[down[i]] = 1;
  }
  const heads: { cell: number; run: number }[] = [];
  for (let i = 0; i < size; i++) {
    if (!sea[i] && !sunk(i) && flow[i] > RIVER_FLOW && !fed[i]) heads.push({ cell: i, run: runOf(i) });
  }
  heads.sort((a, b) => b.run - a.run || a.cell - b.cell);
  for (const head of heads) {
    const chain = walk(head.cell);
    if (chain.cells.length < RIVER_CELLS) release(chain);
    else chains.push(chain);
  }

  // Brooks: the cells above the brook flow that no river took, from the same drainage.
  const brookCell = (i: number): boolean => !sea[i] && !sunk(i) && flow[i] > BROOK_FLOW && claimed[i] < 0;
  const brookFed = new Uint8Array(size);
  for (let i = 0; i < size; i++) if (brookCell(i) && down[i] >= 0 && brookCell(down[i])) brookFed[down[i]] = 1;
  const springs: { cell: number; run: number }[] = [];
  for (let i = 0; i < size; i++) if (brookCell(i) && !brookFed[i]) springs.push({ cell: i, run: runOf(i) });
  springs.sort((a, b) => b.run - a.run || a.cell - b.cell);
  for (const spring of springs) {
    const chain = walk(spring.cell);
    if (chain.cells.length < BROOK_CELLS) release(chain);
    else chains.push(chain);
  }
  return chains;
}

/** Where a river's vertex through `cell` lies: the node, nudged by the position hash. */
export function riverVertex(grid: LandGrid, seed: Seed, cell: number): Point {
  const gx = grid.ix0 + (cell % grid.cols);
  const gy = grid.iy0 + (cell - (cell % grid.cols)) / grid.cols;
  return [
    gx * grid.step + (rand01(seed, JITTER_STAGE, gx, gy, 0) - 0.5) * 2 * JITTER * grid.step,
    gy * grid.step + (rand01(seed, JITTER_STAGE, gx, gy, 1) - 0.5) * 2 * JITTER * grid.step,
  ];
}

/** Corner cutting that carries a number along with each vertex, the ends pinned. */
export function smoothWithFlow(points: Point[], flows: number[], times: number): { points: Point[]; flow: number[] } {
  let p = points;
  let f = flows;
  for (let pass = 0; pass < times && p.length > 1; pass++) {
    const np: Point[] = [p[0]];
    const nf: number[] = [f[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, ay] = p[i];
      const [bx, by] = p[i + 1];
      np.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by], [0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
      nf.push(f[i], f[i + 1]);
    }
    np.push(p[p.length - 1]);
    nf.push(f[f.length - 1]);
    p = np;
    f = nf;
  }
  return { points: p, flow: f };
}

/** (Not `nodes.ts`, which reads this file.) */
function cellX(grid: LandGrid, cell: number): number {
  return (grid.ix0 + (cell % grid.cols)) * grid.step;
}

function cellY(grid: LandGrid, cell: number): number {
  return (grid.iy0 + (cell - (cell % grid.cols)) / grid.cols) * grid.step;
}

/** Where a stream meets the sea: where the height reaches 0 between the last land node and the sea node, and a little past it. */
export function mouthOf(grid: LandGrid, before: number, cell: number): Point {
  const { height } = grid;
  const hb = height[before];
  const hs = height[cell];
  let reach = Math.min(1, hb / (hb - hs) + MOUTH_RUN);
  const at = (t: number): Point => [
    cellX(grid, before) + (cellX(grid, cell) - cellX(grid, before)) * t,
    cellY(grid, before) + (cellY(grid, cell) - cellY(grid, before)) * t,
  ];
  // On a diagonal step the height between the four nodes can still be land: go on until it is water.
  while (reach < 1 && heightAt(grid, at(reach)[0], at(reach)[1]) > 0) reach = Math.min(1, reach + MOUTH_RUN);
  return at(reach);
}

export function riversOf(grid: LandGrid, drainage: Drainage, seed: Seed): LandRiver[] {
  const { flow, sea } = drainage;
  const chains = chainsOf(grid, drainage);
  const rivers: LandRiver[] = [];

  const nodeX = (cell: number): number => cellX(grid, cell);
  const nodeY = (cell: number): number => cellY(grid, cell);
  const idOf = (index: number): string => `${chains[index].brook ? "brook" : "river"}-${index}`;

  chains.forEach((chain, index) => {
    const { cells } = chain;
    const points: Point[] = [];
    const flows: number[] = [];
    let carried = 0;
    for (let k = 0; k < cells.length; k++) {
      const cell = cells[k];
      const last = k === cells.length - 1;
      if (sea[cell]) {
        points.push(mouthOf(grid, cells[k - 1], cell));
        flows.push(carried);
        continue;
      }
      carried = flow[cell];
      let [x, y] = riverVertex(grid, seed, cell);
      // The cell a tributary runs into is its mouth: it ends on the node, and is snapped to the other river below.
      if (last) {
        x = nodeX(cell);
        y = nodeY(cell);
      }
      points.push([x, y]);
      flows.push(carried);
    }
    const smooth = smoothWithFlow(points, flows, SMOOTHING);
    if (chain.joins >= 0) {
      const target = rivers[chain.joins].points;
      const end = smooth.points[smooth.points.length - 1];
      const hit = nearestOnPolyline(target, end[0], end[1]);
      const [ax, ay] = target[hit.segment];
      const [bx, by] = target[hit.segment + 1] ?? target[hit.segment];
      smooth.points[smooth.points.length - 1] = [ax + hit.t * (bx - ax), ay + hit.t * (by - ay)];
    }
    rivers.push({
      id: idOf(index),
      points: smooth.points,
      flow: smooth.flow,
      brook: chain.brook,
      sea: chain.sea,
      ...(chain.joins >= 0 ? { joins: idOf(chain.joins) } : {}),
    });
  });

  nameRivers(rivers, chains, seed, grid);
  return rivers;
}

/** The biggest rivers are named: by what they carry to the water and how far they run, never brooks. */
function nameRivers(rivers: LandRiver[], chains: Chain[], seed: Seed, grid: LandGrid): void {
  const { cols, ix0, iy0 } = grid;
  const big = rivers
    .map((river, index) => ({ river, index, weight: river.flow[river.flow.length - 1] * chains[index].cells.length }))
    .filter(({ river, index }) => !river.brook && chains[index].cells.length >= NAMED_CELLS)
    .sort((a, b) => b.weight - a.weight || a.index - b.index)
    .slice(0, NAMED);
  const taken = new Set<string>();
  for (const { river, index } of big) {
    // Keyed by the head cell's lattice position, so the name does not depend on how many rivers came before.
    const head = chains[index].cells[0];
    river.name = riverName(seed, ix0 + (head % cols), iy0 + (head - (head % cols)) / cols, taken);
  }
}
