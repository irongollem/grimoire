/*
 * The brooks only a close view shows (frame 08). They are read off the base land's own drainage, below the flow at
 * which the base draws a brook, and the flow a brook needs falls as the view narrows, so a brook shown at one width is
 * shown at every narrower one. The whole lattice is walked, never the window: a brook is the same line whichever
 * window it is cut from, and it is keyed by its head's lattice position. Each ends in a base river or brook, or in
 * another of these (which ends in one), or runs into the sea like a small coastal stream, or into a lake (rivers.ts:
 * every bowl the drainage fills is one), and a brook below a lake starts at its spill. A stream that would end nowhere
 * is not drawn.
 *
 * The courses are found on the base land and drawn through the same warp as every other line (regionShape.ts), so a
 * brook meets the river, the shore and the coast where they are drawn.
 */
import { NEUTRAL_DIALS, type Dials } from "@/mapwright/lib/land/params";
import { BROOKS_FLOOR, BROOKS_FULL, BROOKS_WIDTH, densityAt } from "@/mapwright/lib/land/detailParams";
import { drawnGrid } from "@/mapwright/lib/land/drawnGrid";
import { heightAt } from "@/mapwright/lib/land/grid";
import { latticeOf, nodeOf, nodeX, nodeY } from "@/mapwright/lib/land/nodes";
import { intoRing, regionShape, toSea } from "@/mapwright/lib/land/regionShape";
import { BROOK_FLOW, drain, joinOf, riverVertex, slanted, SMOOTHING, smoothWithFlow, spillsOf, waterMouth, type Drainage } from "@/mapwright/lib/land/rivers";
import type { LandGrid, LandModel, LandRiver } from "@/mapwright/public/land";
import type { Point, Rect, Seed } from "@/mapwright/public/types";

/** A stream of fewer cells than this is a crumb, not a brook. */
const LEAST_CELLS = 2;
/** Metres beyond the window a brook may start and still be drawn, in steps, so smoothing never cuts one short. */
const ROOM = 2;
/** The most times a point over water is drawn back to the land. */
const PULLS = 6;

interface Chain {
  id: string;
  cells: number[];
  /** A base river's index, or -1. */
  river: number;
  /** An earlier chain's index, or -1. */
  chain: number;
  /** The sea or lake node it runs into, or -1. */
  mouth: number;
}

interface Basin {
  drainage: Drainage;
  /** The base river or brook (its index in `rivers`) whose line passes each node, with its neighbours; -1 elsewhere. */
  water: Int32Array;
  byFlow: Map<number, Chain[]>;
  /** The basin that spills at each cell: where a stream below a lake starts. */
  spills: Map<number, number>;
}

const basins = new WeakMap<LandGrid, Basin>();

/** Nodes a river's line passes, and the ones beside them, so a stream that meets it cannot slip between two nodes. */
function waterOf(grid: LandGrid, rivers: readonly LandRiver[]): Int32Array {
  const { cols, rows, step } = grid;
  const water = new Int32Array(cols * rows).fill(-1);
  const mark = (x: number, y: number, index: number): void => {
    const at = nodeOf(grid, x, y);
    const c = at % cols;
    const r = (at - c) / cols;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
        if (water[rr * cols + cc] < 0) water[rr * cols + cc] = index;
      }
    }
  };
  rivers.forEach((river, index) => {
    const { points } = river;
    for (let k = 0; k < points.length; k++) {
      mark(points[k][0], points[k][1], index);
      if (k === 0) continue;
      const [ax, ay] = points[k - 1];
      const [bx, by] = points[k];
      const parts = Math.ceil(Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)) / (step / 2));
      for (let part = 1; part < parts; part++) mark(ax + ((bx - ax) * part) / parts, ay + ((by - ay) * part) / parts, index);
    }
  });
  return water;
}

function basinOf(grid: LandGrid, rivers: readonly LandRiver[], seed: Seed, dials: Dials = NEUTRAL_DIALS): Basin {
  let basin = basins.get(grid);
  if (!basin) {
    const drainage = drain(grid, seed, dials);
    basin = { drainage, water: waterOf(grid, rivers), byFlow: new Map(), spills: spillsOf(drainage) };
    basins.set(grid, basin);
  }
  return basin;
}

/** The streams whose flow is `least` or more and under the base's brook flow, longest first, each ending in water. */
function chainsOf(grid: LandGrid, basin: Basin, least: number): Chain[] {
  const cached = basin.byFlow.get(least);
  if (cached) return cached;
  const { down, flow, sea, basins } = basin.drainage;
  const { water } = basin;
  const size = grid.cols * grid.rows;
  /** The ocean and the lakes: where a stream ends. */
  const wet = (i: number): boolean => sea[i] === 1 || basins.of[i] >= 0;
  const wanted = (i: number): boolean => !wet(i) && water[i] < 0 && flow[i] >= least && flow[i] <= BROOK_FLOW;
  const fed = new Uint8Array(size);
  for (let i = 0; i < size; i++) if (wanted(i) && down[i] >= 0 && wanted(down[i])) fed[down[i]] = 1;
  const heads: { cell: number; run: number }[] = [];
  for (let i = 0; i < size; i++) {
    if (!wanted(i) || fed[i]) continue;
    let run = 0;
    for (let at = i; at >= 0 && wanted(at); at = down[at]) run++;
    heads.push({ cell: i, run });
  }
  heads.sort((a, b) => b.run - a.run || a.cell - b.cell);
  const claimed = new Int32Array(size).fill(-1);
  const chains: Chain[] = [];
  for (const head of heads) {
    const cells: number[] = [];
    let river = -1;
    let chain = -1;
    let mouth = -1;
    let at = head.cell;
    let kept = true;
    for (;;) {
      cells.push(at);
      claimed[at] = chains.length;
      const next = down[at];
      if (next >= 0 && wet(next)) {
        mouth = next;
        break;
      }
      if (next < 0) {
        kept = false;
        break;
      }
      if (water[next] >= 0) {
        river = water[next];
        break;
      }
      if (claimed[next] >= 0) {
        chain = claimed[next];
        break;
      }
      if (!wanted(next)) {
        kept = false;
        break;
      }
      at = next;
    }
    if (!kept || cells.length < LEAST_CELLS) {
      for (const cell of cells) claimed[cell] = -1;
      continue;
    }
    const [gx, gy] = latticeOf(grid, head.cell);
    chains.push({ id: `brook-d-${gx}-${gy}`, cells, river, chain, mouth });
  }
  basin.byFlow.set(least, chains);
  return chains;
}

/**
 * Smoothing and the jitter can carry a stretch of a brook across the corner of a bay. Each point that lies over
 * water is drawn back, halfway at a time, towards the nearest of the brook's own nodes (`own`, as they are drawn),
 * which are all on land.
 */
function landward(grid: LandGrid, points: Point[], own: readonly Point[]): Point[] {
  return points.map((point, k) => {
    // The last point is where it meets the sea or the water it joins: it stays.
    if (k === points.length - 1) return point;
    let [x, y] = point;
    for (let pull = 0; pull < PULLS && heightAt(grid, x, y) <= 0; pull++) {
      let best = own[0];
      let bestD = Infinity;
      for (const node of own) {
        const d = (node[0] - x) * (node[0] - x) + (node[1] - y) * (node[1] - y);
        if (d < bestD) {
          bestD = d;
          best = node;
        }
      }
      x += 0.5 * (best[0] - x);
      y += 0.5 * (best[1] - y);
    }
    return [x, y];
  });
}

/** The brooks that cross `rect`, at a view `width` metres across. `drawn` is the same land with its lines shaped. */
export function brooksOf(model: LandModel, drawn: LandModel, seed: Seed, width: number, rect: Rect, dials: Dials = NEUTRAL_DIALS): LandRiver[] {
  const { grid } = model;
  // In steps of half a unit of flow, so a drag through the widths reuses the streams it has already found.
  const least = Math.round(2 * (BROOK_FLOW - (BROOK_FLOW - BROOKS_FLOOR) * densityAt(width, BROOKS_WIDTH, BROOKS_FULL))) / 2;
  if (least >= BROOK_FLOW) return [];
  const basin = basinOf(grid, model.rivers, seed, dials);
  const shape = regionShape(model);
  const ground = drawnGrid(model);
  const shaped = ([x, y]: Point): Point => shape.warp(x, y);
  /** `at`, carried into the lake of this id as it is drawn when it is left short of it. */
  const inside = (at: Point, id: string): Point => {
    const lake = drawn.lakes.find((l) => l.id === id);
    return (lake && intoRing(lake.ring, at)) ?? at;
  };
  const chains = chainsOf(grid, basin, least);
  const { flow, basins } = basin.drainage;
  const room = ROOM * grid.step;
  const built = new Map<number, LandRiver>();

  const own = (cells: readonly number[]): Point[] => cells.map((cell) => shaped([nodeX(grid, cell), nodeY(grid, cell)]));

  function build(index: number): LandRiver {
    const known = built.get(index);
    if (known) return known;
    const chain = chains[index];
    const cells = slanted(grid, chain.cells);
    const points: Point[] = cells.map((cell) => shaped(riverVertex(grid, seed, cell)));
    const flows = cells.map((cell) => flow[cell]);
    // A brook below a lake starts at the lake's spill, on its shore.
    const spill = basin.spills.get(chain.cells[0]);
    const outflow = spill === undefined ? null : basins.list[spill].outflow;
    if (outflow && spill !== undefined) {
      points.unshift(inside(shaped(outflow), basins.list[spill].id));
      flows.unshift(flows[0]);
    }
    const from = outflow && spill !== undefined ? { from: basins.list[spill].id } : {};
    if (chain.mouth >= 0) {
      const lake = basins.of[chain.mouth];
      const mouth = shaped(waterMouth(grid, basin.drainage, chain.cells[chain.cells.length - 1], chain.mouth));
      points.push(lake >= 0 ? inside(mouth, basins.list[lake].id) : mouth);
      flows.push(flows[flows.length - 1]);
      const smooth = smoothWithFlow(points, flows, SMOOTHING);
      const course = landward(ground, smooth.points, own(chain.cells));
      const flow = [...smooth.flow];
      if (lake < 0) toSea(course, shape);
      while (flow.length < course.length) flow.push(flow[flow.length - 1]);
      const brook: LandRiver = {
        id: chain.id,
        points: course,
        flow,
        brook: true,
        sea: lake < 0,
        ...(lake >= 0 ? { lake: basins.list[lake].id } : {}),
        ...from,
      };
      built.set(index, brook);
      return brook;
    }
    const into = chain.chain >= 0 ? build(chain.chain) : drawn.rivers[chain.river];
    points.push(joinOf(ground, into.points, points[points.length - 1]));
    flows.push(flows[flows.length - 1]);
    const smooth = smoothWithFlow(points, flows, SMOOTHING);
    const brook: LandRiver = {
      id: chain.id,
      points: landward(ground, smooth.points, own(chain.cells)),
      flow: smooth.flow,
      brook: true,
      sea: false,
      joins: into.id,
      ...from,
    };
    built.set(index, brook);
    return brook;
  }

  chains.forEach((chain, index) => {
    const near = chain.cells.some((cell) => {
      const x = nodeX(grid, cell);
      const y = nodeY(grid, cell);
      return x >= rect.x0 - room && x <= rect.x1 + room && y >= rect.y0 - room && y <= rect.y1 + room;
    });
    if (near) build(index);
  });
  // A brook is never handed out without the one it runs into, though that one may lie wholly outside the window.
  return [...built.keys()].sort((a, b) => a - b).map((index) => built.get(index)!);
}
