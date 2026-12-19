/*
 * Roads over the cheapest ground, joined as a tree with a few loops. Each settlement links to its nearest settlement
 * already linked on the same piece of land (a city also to the next nearest city), by `findPath` over a cost field of
 * slope, mountain, forest and river, in which a road already laid is cheap to reuse: so a new road runs along an old
 * one where it can and leaves it only where it must. A route is cut into runs of new road. Class is by the people a
 * road serves (a track, a road for a town, a highway for a city), and a road keeps its line when its class climbs.
 */
import { stage, rand01 } from "@/mapwright/lib/hash";
import { landPieces, latticeOf, nodeOf, nodeX, nodeY, onRiver } from "@/mapwright/lib/land/nodes";
import { passReach } from "@/mapwright/lib/land/passes";
import { BRIDGE_FLOW } from "@/mapwright/lib/land/sites";
import { findPath, type CostField } from "@/mapwright/lib/path";
import { chaikin } from "@/mapwright/lib/polyline";
import type { LandGrid, LandPass, LandRoad, LandSettlement } from "@/mapwright/public/land";
import type { Point, Rect, Seed } from "@/mapwright/public/types";

const GRAIN = stage("land.road.grain");
const JITTER = stage("land.road.jitter");

/** What a step costs: 1 over flat open ground, plus these. */
const RIDGE_COST = 17;
const FOREST_COST = 0.6;
/** Metres of height gained or lost in one step that add 1 to its cost. */
const GRADE = 80;
const GRAIN_COST = 0.25;
/** A node of a road already laid costs this much of what it would. */
const REUSE = 0.3;
/** Within reach of a pass the mountains cost this much of what they would. */
const PASS_EASE = 0.2;
/** A ford, a ford joined to one already crossed, a bridge, and a bridge from a node already on the river. */
const FORD = 6;
const FORD_ALONG = 1;
const BRIDGE = 40;
const BRIDGE_ALONG = 4;
/** How far a road's corners stray from the nodes it runs through, as a share of the step. */
const WANDER = 0.8;
/** A road is founded this long after the later of its two ends, and a loop later still. */
const ROAD_LAG = 0.03;
const LOOP_LAG = 0.18;
/** Places served that lift a road one class and two classes. */
export const SERVES_ROAD = 5;
export const SERVES_HIGHWAY = 14;
/** Of the time left after `born`, how much passes before the whole road has been raised to its class (road, highway). */
const RAISED_ROAD = 0.3;
const RAISED_HIGHWAY = 0.45;

interface Route {
  from: LandSettlement;
  to: LandSettlement;
  loop: boolean;
}

/**
 * The class of a loop by the two places it joins: a highway when the biggest are on it (a capital and a city or
 * another capital), a road between two towns or two cities, a track when either end is a hamlet.
 */
export function loopClass(a: Pick<LandSettlement, "tier">, b: Pick<LandSettlement, "tier">): 0 | 1 | 2 {
  if (a.tier + b.tier >= 5) return 2;
  return Math.min(a.tier, b.tier) >= 1 ? 1 : 0;
}

/**
 * The class a route is laid at: a loop by the two places it joins, a trunk road by the bigger of its starting place's
 * tier and how many places it serves.
 */
export function routeClass(
  loop: boolean,
  from: Pick<LandSettlement, "tier">,
  to: Pick<LandSettlement, "tier">,
  share: number,
): 0 | 1 | 2 {
  if (loop) return loopClass(from, to);
  return Math.max(tierClass(from.tier), share >= SERVES_HIGHWAY ? 2 : share >= SERVES_ROAD ? 1 : 0) as 0 | 1 | 2;
}

function tierClass(tier: number): 0 | 1 | 2 {
  return tier >= 2 ? 2 : tier === 1 ? 1 : 0;
}

function distanceSq(a: LandSettlement, b: LandSettlement): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** The nearest of `pool` to `of`, ties to the lower id, leaving out `skip`. */
function nearest(of: LandSettlement, pool: readonly LandSettlement[], skip?: LandSettlement): LandSettlement | null {
  let best: LandSettlement | null = null;
  let bestD = Infinity;
  for (const other of pool) {
    if (other === of || other === skip) continue;
    const d = distanceSq(of, other);
    if (d < bestD || (d === bestD && best !== null && other.id < best.id)) {
      bestD = d;
      best = other;
    }
  }
  return best;
}

/** The routes to lay, in the order they are laid, and which settlements stand alone on their piece of land. */
function plan(
  grid: LandGrid,
  settlements: LandSettlement[],
  piece: Int32Array,
): { routes: Route[]; parent: Map<string, string>; ordered: LandSettlement[] } {
  const ordered = [...settlements].sort((a, b) => b.tier - a.tier || a.born - b.born || (a.id < b.id ? -1 : 1));
  const linked = new Map<number, LandSettlement[]>();
  const members = new Map<number, number>();
  const pieceOf = (s: LandSettlement): number => piece[nodeOf(grid, s.x, s.y)];
  for (const s of ordered) members.set(pieceOf(s), (members.get(pieceOf(s)) ?? 0) + 1);
  const routes: Route[] = [];
  const parent = new Map<string, string>();
  for (const s of ordered) {
    const home = pieceOf(s);
    if (home < 0) {
      s.isolated = true;
      continue;
    }
    const pool = linked.get(home) ?? [];
    if (members.get(home) === 1) s.isolated = true;
    const to = nearest(s, pool);
    if (to) {
      routes.push({ from: s, to, loop: false });
      parent.set(s.id, to.id);
      if (s.tier >= 2) {
        const other = nearest(s, pool.filter((o) => o.tier >= 2), to);
        if (other) routes.push({ from: s, to: other, loop: true });
      }
    }
    pool.push(s);
    linked.set(home, pool);
  }
  return { routes, parent, ordered };
}

export function roadsOf(
  grid: LandGrid,
  seed: Seed,
  settlements: LandSettlement[],
  riverFlow: Float32Array,
  passes: readonly LandPass[],
): LandRoad[] {
  const { cols, rows, step, height, ridge, cover, ix0, iy0 } = grid;
  const piece = landPieces(grid);
  const { routes, parent, ordered } = plan(grid, settlements, piece);
  const near = passReach(grid, passes);
  const laid = new Uint8Array(cols * rows);
  const grain = new Float32Array(cols * rows).fill(-1);

  const cost: CostField = (ax, ay, bx, by) => {
    const c = bx - ix0;
    const r = by - iy0;
    if (c < 0 || r < 0 || c >= cols || r >= rows) return Infinity;
    const b = r * cols + c;
    if (height[b] <= 0) return Infinity;
    const a = (ay - iy0) * cols + (ax - ix0);
    if (grain[b] < 0) grain[b] = rand01(seed, GRAIN, bx, by);
    let multiplier = 1 + ridge[b] * RIDGE_COST * (near[b] ? PASS_EASE : 1) + (cover[b] !== 0 ? FOREST_COST : 0);
    multiplier += Math.abs(height[b] - height[a]) / GRADE + grain[b] * GRAIN_COST;
    if (onRiver(riverFlow, b)) {
      const along = onRiver(riverFlow, a);
      if (riverFlow[b] >= BRIDGE_FLOW) multiplier += along ? BRIDGE_ALONG : BRIDGE;
      else multiplier += along ? FORD_ALONG : FORD;
    }
    // findPath counts less than 1 as 1: the reused road is the 1 and open ground is dearer by as much.
    return laid[b] ? multiplier : multiplier / REUSE;
  };
  const within: Rect = { x0: ix0 * step, y0: iy0 * step, x1: (ix0 + cols - 1) * step, y1: (iy0 + rows - 1) * step };

  const wander = (i: number): Point => {
    const [ix, iy] = latticeOf(grid, i);
    return [
      nodeX(grid, i) + (rand01(seed, JITTER, ix, iy, 0) - 0.5) * WANDER * step,
      nodeY(grid, i) + (rand01(seed, JITTER, ix, iy, 1) - 0.5) * WANDER * step,
    ];
  };

  // The places a road serves: the settlement itself and everyone who links through it.
  const served = new Map<string, number>(settlements.map((s) => [s.id, 1]));
  // A settlement links to one founded before it in this order, so walking it backwards sums children into parents.
  for (const s of [...ordered].reverse()) {
    const up = parent.get(s.id);
    if (up !== undefined) served.set(up, (served.get(up) ?? 1) + (served.get(s.id) ?? 1));
  }

  const roads: LandRoad[] = [];
  for (const [routeIndex, { from, to, loop }] of routes.entries()) {
    const a = nodeOf(grid, from.x, from.y);
    const b = nodeOf(grid, to.x, to.y);
    laid[b] = 1;
    const found = findPath({ from: [nodeX(grid, a), nodeY(grid, a)], to: [nodeX(grid, b), nodeY(grid, b)], lod: grid.lod, cost, within });
    if (!found.found) {
      from.isolated = true;
      continue;
    }
    const nodes = found.points.map(([x, y]) => nodeOf(grid, x, y));
    const before = nodes.map((n) => laid[n] === 1);
    const runs: number[][] = [];
    let run: number[] = [];
    for (let k = 0; k < nodes.length; k++) {
      if (before[k]) {
        if (run.length > 0) {
          run.push(nodes[k]);
          runs.push(run);
          run = [];
        }
      } else {
        if (run.length === 0 && k > 0) run.push(nodes[k - 1]);
        run.push(nodes[k]);
      }
    }
    if (run.length > 1) runs.push(run);
    for (const n of nodes) laid[n] = 1;

    const share = served.get(from.id) ?? 1;
    const cls = routeClass(loop, from, to, share);
    const born = Math.min(1, Math.max(from.born, to.born) + (loop ? LOOP_LAG : ROAD_LAG));
    const older = from.born <= to.born ? from : to;
    runs.forEach((nodeRun, runIndex) => {
      const raw = nodeRun.map(wander);
      if (nodeRun[0] === a) raw[0] = [from.x, from.y];
      if (nodeRun[nodeRun.length - 1] === b) raw[raw.length - 1] = [to.x, to.y];
      if (nodeRun[0] === b) raw[0] = [to.x, to.y];
      if (nodeRun[nodeRun.length - 1] === a) raw[raw.length - 1] = [from.x, from.y];
      const points = chaikin(raw, 2);
      roads.push({
        id: `road-${routeIndex}-${runIndex}`,
        points,
        cls,
        born,
        since: sinceOf(points.length, cls, born, older === from),
        from: from.id,
        to: to.id,
      });
    });
  }
  return roads;
}

/**
 * When each vertex came to be of the class the road ends with: a track is a track until then. The raising sweeps
 * along the road from the end of the older settlement, so one slider turns tracks into roads one stretch after another.
 */
function sinceOf(count: number, cls: 0 | 1 | 2, born: number, olderIsFrom: boolean): number[] {
  if (cls === 0) return Array.from({ length: count }, () => born);
  const raised = born + (1 - born) * (cls === 1 ? RAISED_ROAD : RAISED_HIGHWAY);
  return Array.from({ length: count }, (_, i) => {
    const along = count > 1 ? i / (count - 1) : 0;
    const from = olderIsFrom ? along : 1 - along;
    return born + (raised - born) * (0.25 + 0.75 * from);
  });
}
