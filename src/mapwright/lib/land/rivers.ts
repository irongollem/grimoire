/*
 * Drainage and rivers, over the base grid only (a region never makes rivers of its own). A priority flood from the
 * sea gives every land cell the neighbour it drains to; rain is gathered downstream in flood order; a river is a
 * chain of cells whose gathered flow is above a threshold, a brook the same from a lower one, so both are read off
 * one drainage. Only the ocean is the sea: a bowl the flood fills is a lake (lakes.ts), a stream ends in it, and the
 * river that leaves it starts at its spill. Every stream thus ends at the ocean, in a lake or on another stream, and
 * none climbs out of a bowl. Vertices are nudged by the position hash and smoothed.
 */
import { flood } from "@/mapwright/lib/flood";
import { heightAt } from "@/mapwright/lib/land/grid";
import { basinsOf, shoreOf, terminalsOf, type Basin, type Basins } from "@/mapwright/lib/land/lakes";
import { seaOf } from "@/mapwright/lib/land/ocean";
import { stemsOf } from "@/mapwright/lib/land/stems";
import { rand01, stage } from "@/mapwright/lib/hash";
import { BIOME_INDEX } from "@/mapwright/lib/land/biome";
import { riverName } from "@/mapwright/lib/land/names";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { stepOf } from "@/mapwright/lib/lattice";
import { BASE_LOD, NEUTRAL_DIALS, type Dials } from "@/mapwright/lib/land/params";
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
/** Metres of height a nudged vertex may stand above its node (see `riverVertex`). */
const RISE = 3;
/** Passes of corner cutting a river gets (each doubles its points). */
export const SMOOTHING = 3;
/** The rivers that are given a name, the biggest first, and how many cells a river must run to be named. */
const NAMED = 12;
export const NAMED_CELLS = 12;
/** Metres of height a sea-side step is walked on to make a flat basin drain, so ties always have a way out. */
const EPSILON = 0.05;
/** How far into the sea or a lake a mouth runs past the shore, as a share of the last step. */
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
  /** 1 on the ocean's cells (the water that joins the sheet's rim: `seaOf`), never on a lake. */
  sea: Uint8Array;
  /** Metres a land cell lies below the level its basin fills to before it spills: 0 on the slopes, large in a bowl. */
  depth: Float32Array;
  /** The lakes: every bowl the flood fills, and the cells under their water. */
  basins: Basins;
}

/** What one cell's own rain comes to: wetter is more, a desert and the ice are much less. */
function rainOf(grid: LandGrid, i: number, dials: Dials = NEUTRAL_DIALS): number {
  // By area, so a coarser lattice (a draft's) gathers the same rivers.
  const share = (grid.step / stepOf(BASE_LOD)) * (grid.step / stepOf(BASE_LOD));
  const base = share * (0.35 + 1.3 * grid.wetness[i]) * dials.rain;
  if (grid.biome[i] === BIOME_INDEX.sand) return base * 0.3;
  if (grid.warmth[i] < 0.15) return base * 0.6;
  return base;
}

export function drain(grid: LandGrid, seed: Seed, dials: Dials = NEUTRAL_DIALS): Drainage {
  const { cols, rows, height, ix0, iy0 } = grid;
  const size = cols * rows;
  const sea = seaOf(grid);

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
  const fill = (sinks: ReadonlySet<number>) =>
    flood({
      cols,
      rows,
      seeds: [...seeds, ...[...sinks].sort((a, b) => a - b).map((index) => ({ index, cost: height[index] }))],
      relax: (cost, _from, to) => (sea[to] || sinks.has(to) ? Infinity : Math.max(height[to], cost + slack[to])),
      // Four ways, so a river steps node to node along the lattice's edges and a diagonal never squeezes between two
      // higher nodes (a river through there would read as climbing).
      diagonals: false,
    });
  let reached = fill(new Set());
  let basins = basinsOf(grid, sea, reached.cost, reached.from, new Set(), dials);
  // A bowl too big for one lake with an outlet is a terminal lake of its lowest nodes, and the land round it drains in.
  // Flooding again can show another such bowl, so it is done until there is none.
  const held: Basin[] = [];
  const sinks = new Set<number>();
  for (let more = terminalsOf(grid, basins); more.length > 0; more = terminalsOf(grid, basins)) {
    held.push(...more);
    for (const basin of more) for (const cell of basin.cells) sinks.add(cell);
    reached = fill(sinks);
    basins = basinsOf(grid, sea, reached.cost, reached.from, sinks, dials);
  }
  for (const basin of held) {
    for (const cell of basin.cells) basins.of[cell] = basins.list.length;
    basins.list.push(basin);
  }

  const flow = new Float32Array(size);
  for (let i = 0; i < size; i++) if (!sea[i]) flow[i] = rainOf(grid, i, dials);
  const { order, from } = reached;
  for (let k = order.length - 1; k >= 0; k--) {
    const cell = order[k];
    const parent = from[cell];
    if (parent >= 0 && !sea[parent]) flow[parent] += flow[cell];
  }
  const depth = new Float32Array(size);
  for (let i = 0; i < size; i++) if (!sea[i] && Number.isFinite(reached.cost[i])) depth[i] = reached.cost[i] - height[i];
  return { down: from, flow, order, sea, depth, basins };
}

/** A chain of cells before it is drawn. */
export interface Chain {
  cells: number[];
  /** The river or brook this one ran into; -1 for none. */
  joins: number;
  sea: boolean;
  /** The basin it ends in (an index of `drainage.basins.list`), -1 for none. */
  lake: number;
  brook: boolean;
}

/** The cells of every river, longest first, then every brook, each claiming its cells so a tributary joins at one. */
export function chainsOf(grid: LandGrid, drainage: Drainage): Chain[] {
  const { cols, rows } = grid;
  const size = cols * rows;
  const { down, flow, sea, basins } = drainage;
  /** The ocean and the lakes: where a stream ends. */
  const water = (i: number): boolean => sea[i] === 1 || basins.of[i] >= 0;
  const claimed = new Int32Array(size).fill(-1);
  const chains: Chain[] = [];

  function walk(head: number): Chain {
    const cells: number[] = [];
    let joins = -1;
    let at = head;
    for (;;) {
      cells.push(at);
      if (water(at)) break;
      if (claimed[at] >= 0 && at !== head) {
        joins = claimed[at];
        break;
      }
      claimed[at] = chains.length;
      const next = down[at];
      if (next < 0) break;
      at = next;
    }
    // What a chain is called follows what it carries at its head: a short stub of a big stream is still a river.
    const last = cells[cells.length - 1];
    return { cells, joins, sea: sea[last] === 1, lake: basins.of[last], brook: flow[head] <= RIVER_FLOW };
  }

  function release(chain: Chain): void {
    for (const cell of chain.cells) if (claimed[cell] === chains.length) claimed[cell] = -1;
  }

  /** Length to the water, for ordering. */
  function runOf(head: number): number {
    let n = 0;
    for (let at = head; at >= 0 && !water(at); at = down[at]) n++;
    return n;
  }

  // Rivers: the cells above the river flow, heads where nothing above it drains in.
  const fed = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    if (!water(i) && flow[i] > RIVER_FLOW && down[i] >= 0 && !water(down[i])) fed[down[i]] = 1;
  }
  const heads: { cell: number; run: number }[] = [];
  for (let i = 0; i < size; i++) {
    if (!water(i) && flow[i] > RIVER_FLOW && !fed[i]) heads.push({ cell: i, run: runOf(i) });
  }
  heads.sort((a, b) => b.run - a.run || a.cell - b.cell);
  for (const head of heads) {
    const chain = walk(head.cell);
    if (chain.cells.length < RIVER_CELLS) release(chain);
    else chains.push(chain);
  }

  // Brooks: the cells above the brook flow that no river took, from the same drainage.
  const brookCell = (i: number): boolean => !water(i) && flow[i] > BROOK_FLOW && claimed[i] < 0;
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

/**
 * Where a river's vertex through `cell` lies: the node, nudged by the position hash along the ground's contour and
 * never up or down its slope, and by less the steeper the ground is (a vertex may stand at most `RISE` metres higher
 * than the node), so a river that runs down node by node never reads as climbing between them.
 */
export function riverVertex(grid: LandGrid, seed: Seed, cell: number): Point {
  const { cols, rows, height, step } = grid;
  const gx = grid.ix0 + (cell % cols);
  const gy = grid.iy0 + (cell - (cell % cols)) / cols;
  let jx = (rand01(seed, JITTER_STAGE, gx, gy, 0) - 0.5) * 2 * JITTER * step;
  let jy = (rand01(seed, JITTER_STAGE, gx, gy, 1) - 0.5) * 2 * JITTER * step;
  const c = cell % cols;
  const r = (cell - c) / cols;
  const dx = height[r * cols + Math.min(cols - 1, c + 1)] - height[r * cols + Math.max(0, c - 1)];
  const dy = height[Math.min(rows - 1, r + 1) * cols + c] - height[Math.max(0, r - 1) * cols + c];
  const norm = dx * dx + dy * dy;
  if (norm > 0) {
    const along = (jx * dx + jy * dy) / norm;
    jx -= along * dx;
    jy -= along * dy;
  }
  // The steepest way off the node, in metres of rise a metre across; the nudge is held to what keeps the vertex within RISE of it.
  const here = height[cell];
  const rise = Math.max(
    Math.abs(height[r * cols + Math.min(cols - 1, c + 1)] - here),
    Math.abs(height[r * cols + Math.max(0, c - 1)] - here),
    Math.abs(height[Math.min(rows - 1, r + 1) * cols + c] - here),
    Math.abs(height[Math.max(0, r - 1) * cols + c] - here),
  );
  const reach = Math.sqrt(jx * jx + jy * jy);
  const slope = rise / step;
  if (reach * slope > RISE) {
    const keep = RISE / (reach * slope);
    jx *= keep;
    jy *= keep;
  }
  return [gx * step + jx, gy * step + jy];
}

/** Metres the ground between two nodes may stand above the upper one for a stream to cross it on the diagonal. */
const DIAGONAL_RISE = 1;

/**
 * The chain without the corners of its staircases. The drainage steps four ways, so across a flat a stream turns at
 * right angles; where the ground between the node before a corner and the node after it is no higher than the stream,
 * it runs straight across.
 */
export function slanted(grid: LandGrid, cells: readonly number[]): number[] {
  const { cols, height } = grid;
  const out = cells.length > 0 ? [cells[0]] : [];
  for (let k = 1; k < cells.length; k++) {
    const corner = cells[k];
    const next = cells[k + 1];
    if (next !== undefined) {
      const from = out[out.length - 1];
      const across = next - from;
      if (Math.abs(across) === cols + 1 || Math.abs(across) === cols - 1) {
        // The two nodes beside the diagonal: bilinear ground along it never climbs while their mean is no higher than the start.
        const beside = (height[corner] + height[from + next - corner]) / 2;
        if (beside <= height[from] + DIAGONAL_RISE && height[next] <= height[from] + DIAGONAL_RISE) {
          out.push(next);
          k++;
          continue;
        }
      }
    }
    out.push(corner);
  }
  // A short stream keeps its corners: cut, it would be a speck under the length a stream must have.
  return out.length < 3 ? [...cells] : out;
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

/** Where a stream's last land cell `before` meets the water node `cell`: the ocean's mouth, or a lake's shore at its level. */
export function waterMouth(grid: LandGrid, drainage: Drainage, before: number, cell: number): Point {
  const lake = drainage.basins.of[cell];
  return lake >= 0 ? shoreOf(grid, before, cell, drainage.basins.list[lake].level, MOUTH_RUN) : mouthOf(grid, before, cell);
}

/** The basins that spill at each cell (the first stream cell below a lake), by that cell. */
export function spillsOf(drainage: Drainage): Map<number, number> {
  const spills = new Map<number, number>();
  drainage.basins.list.forEach((basin, index) => {
    if (basin.outflow && !spills.has(basin.spill)) spills.set(basin.spill, index);
  });
  return spills;
}

/** Metres of height a stream may climb to meet the one it joins. */
const JOIN_RISE = 6;

/**
 * Where a stream that ends beside another meets it: the nearest point of the stream that is not higher than the brook's
 * end (the stream's own upper reaches may run past on higher ground, and a stream does not climb to them); the nearest
 * of all when none is low enough.
 */
export function joinOf(grid: LandGrid, stream: readonly Point[], end: Point): Point {
  const reach = 2.5 * grid.step;
  const level = heightAt(grid, end[0], end[1]) + JOIN_RISE;
  let best = -1;
  let bestD = Infinity;
  for (let k = 0; k < stream.length - 1; k++) {
    const [ax, ay] = stream[k];
    const d = (ax - end[0]) * (ax - end[0]) + (ay - end[1]) * (ay - end[1]);
    if (d < bestD && d < reach * reach && heightAt(grid, ax, ay) <= level) {
      bestD = d;
      best = k;
    }
  }
  if (best >= 0) return stream[best];
  const hit = nearestOnPolyline(stream, end[0], end[1]);
  const [ax, ay] = stream[hit.segment];
  const [bx, by] = stream[hit.segment + 1] ?? stream[hit.segment];
  return [ax + hit.t * (bx - ax), ay + hit.t * (by - ay)];
}

export function riversOf(grid: LandGrid, drainage: Drainage, seed: Seed, _dials: Dials = NEUTRAL_DIALS): LandRiver[] {
  const { flow, sea, basins } = drainage;
  const chains = chainsOf(grid, drainage);
  const spills = spillsOf(drainage);
  const rivers: LandRiver[] = [];

  const nodeX = (cell: number): number => cellX(grid, cell);
  const nodeY = (cell: number): number => cellY(grid, cell);
  const idOf = (index: number): string => `${chains[index].brook ? "brook" : "river"}-${index}`;

  chains.forEach((chain, index) => {
    // The last step into water stays as it is: the mouth is worked out from its two nodes.
    const wet = chain.sea || chain.lake >= 0;
    const cells = wet ? [...slanted(grid, chain.cells.slice(0, -1)), chain.cells[chain.cells.length - 1]] : slanted(grid, chain.cells);
    const points: Point[] = [];
    const flows: number[] = [];
    let carried = 0;
    for (let k = 0; k < cells.length; k++) {
      const cell = cells[k];
      const last = k === cells.length - 1;
      if (sea[cell] || basins.of[cell] >= 0) {
        points.push(waterMouth(grid, drainage, cells[k - 1], cell));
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
    // A river that leaves a lake starts at its spill, on the shore.
    const spill = spills.get(cells[0]);
    const outflow = spill === undefined ? null : basins.list[spill].outflow;
    if (outflow) {
      points.unshift(outflow);
      flows.unshift(flows[0]);
    }
    const smooth = smoothWithFlow(points, flows, SMOOTHING);
    if (chain.joins >= 0) {
      const target = rivers[chain.joins].points;
      smooth.points[smooth.points.length - 1] = joinOf(grid, target, smooth.points[smooth.points.length - 1]);
    }
    rivers.push({
      id: idOf(index),
      points: smooth.points,
      flow: smooth.flow,
      brook: chain.brook,
      sea: chain.sea,
      ...(chain.joins >= 0 ? { joins: idOf(chain.joins) } : {}),
      ...(chain.lake >= 0 ? { lake: basins.list[chain.lake].id } : {}),
      ...(outflow && spill !== undefined ? { from: basins.list[spill].id } : {}),
    });
  });

  nameRivers(rivers, chains, seed, grid);
  return rivers;
}

/**
 * The biggest rivers are named: by what they carry to the water and how far they run through every lake on the way,
 * never brooks. A river has one name, on its longest reach, where there is most room to letter it.
 */
function nameRivers(rivers: LandRiver[], chains: Chain[], seed: Seed, grid: LandGrid): void {
  const { cols, ix0, iy0 } = grid;
  const big = stemsOf(rivers)
    .map((stem) => {
      const cells = stem.reduce((n, index) => n + chains[index].cells.length, 0);
      const mouth = rivers[stem[stem.length - 1]];
      const reach = stem.reduce((best, index) => (chains[index].cells.length > chains[best].cells.length ? index : best), stem[0]);
      return { source: stem[0], reach, cells, weight: mouth.flow[mouth.flow.length - 1] * cells };
    })
    .filter(({ cells }) => cells >= NAMED_CELLS)
    .sort((a, b) => b.weight - a.weight || a.source - b.source)
    .slice(0, NAMED);
  const taken = new Set<string>();
  for (const { source, reach } of big) {
    // Keyed by the head cell's lattice position, so the name does not depend on how many rivers came before.
    const head = chains[source].cells[0];
    rivers[reach].name = riverName(seed, ix0 + (head % cols), iy0 + (head - (head % cols)) / cols, taken);
  }
}
