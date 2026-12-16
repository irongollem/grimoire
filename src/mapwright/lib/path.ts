/*
 * Least-cost routes over the world lattice (#1456): roads between settlements, rivers running down to the
 * sea. The lattice is unbounded and stored sparsely, so a route is a function of (cost, endpoints, lod) and
 * never of a view or of a search window guessed from the endpoints. Every cost is an integer, so equal routes
 * tie exactly, and ties are settled by world position.
 */
import { Heap } from "@/mapwright/lib/heap";
import { nodeCeil, nodeFloor, nodeRound, stepOf } from "@/mapwright/lib/lattice";
import type { Point, Rect } from "@/mapwright/public/types";

/**
 * Cost multiplier for the step from node a to node b (integer lattice indices at the request's lod). 1 is the
 * easiest ground there is; lower values count as 1; Infinity blocks. Need not be symmetric.
 */
export type CostField = (ax: number, ay: number, bx: number, by: number) => number;

export interface PathRequest {
  /** Metres; snapped to the nearest node inside `within`. */
  from: Point;
  /** A goal test switches the heuristic off (a river looking for the sea). */
  to: Point | ((ix: number, iy: number) => boolean);
  lod: number;
  cost: CostField;
  /** A real limit in recipe coordinates (the sheet), never the view; nodes outside are not visited. */
  within: Rect;
  /** Cap on expanded nodes. */
  maxNodes?: number;
}

export interface PathResult {
  found: boolean;
  /** Node positions in metres, from first to goal; empty when not found. */
  points: Point[];
  /** Integer: 1024 per straight step over the easiest ground. */
  cost: number;
  /** The search met `within`, `maxNodes` or the edge of the lattice, so the result may depend on that limit. */
  limited: boolean;
  expanded: number;
}

const DEFAULT_MAX_NODES = 1_048_576;

const STRAIGHT = 1024;
/** 1024 * sqrt(2), rounded. */
const DIAGONAL = 1448;

/** Node indices run from -REACH to REACH - 1, which keeps the key below 2^52 and so exact. */
const REACH = 33554432; // 2^25
const SPAN = 67108864; // 2^26

/** The four straight steps first: a diagonal asks whether the two beside it were open. */
const STEPS: readonly (readonly [dx: number, dy: number])[] = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

interface Node {
  ix: number;
  iy: number;
  g: number;
  h: number;
  f: number;
  parent: Node | null;
  expanded: boolean;
}

/** A total order over nodes, so the pop order never depends on when a node was pushed. */
function before(a: Node, b: Node): boolean {
  if (a.f !== b.f) return a.f < b.f;
  if (a.h !== b.h) return a.h < b.h;
  if (a.iy !== b.iy) return a.iy < b.iy;
  return a.ix < b.ix;
}

export function findPath(req: PathRequest): PathResult {
  const { from, to, lod, cost, within, maxNodes = DEFAULT_MAX_NODES } = req;
  const step = stepOf(lod);
  const inside = (ix: number, iy: number): boolean => {
    if (ix < -REACH || ix >= REACH || iy < -REACH || iy >= REACH) return false;
    const x = ix * step;
    const y = iy * step;
    return x >= within.x0 && x <= within.x1 && y >= within.y0 && y <= within.y1;
  };

  /**
   * The nearest node that is inside `within`, so that a road from the sheet's edge does not start off the
   * sheet. Null when the point is outside `within`, or no node is inside it.
   */
  const snap = ([x, y]: Point): { ix: number; iy: number } | null => {
    if (!(x >= within.x0 && x <= within.x1 && y >= within.y0 && y <= within.y1)) return null;
    const clamp = (coord: number, low: number, high: number) =>
      Math.min(Math.max(nodeRound(coord, lod), nodeCeil(low, lod)), nodeFloor(high, lod));
    // Rounding a small negative gives -0, which would show in the points: adding 0 makes it 0.
    const ix = clamp(x, within.x0, within.x1) + 0;
    const iy = clamp(y, within.y0, within.y1) + 0;
    return inside(ix, iy) ? { ix, iy } : null;
  };

  const goal = typeof to === "function" ? null : snap(to);
  const passes = typeof to === "function" ? to : (ix: number, iy: number) => ix === goal?.ix && iy === goal.iy;

  /** Octile distance over the easiest ground: never above the true cost, and consistent. */
  const estimate = (ix: number, iy: number): number => {
    if (!goal) return 0;
    const dx = Math.abs(ix - goal.ix);
    const dy = Math.abs(iy - goal.iy);
    return STRAIGHT * Math.max(dx, dy) + (DIAGONAL - STRAIGHT) * Math.min(dx, dy);
  };

  const origin = snap(from);
  if (!origin || (typeof to !== "function" && !goal)) {
    return { found: false, points: [], cost: 0, limited: true, expanded: 0 };
  }

  /**
   * Whether any step leads onto the goal. A goal in a lake or a wall would otherwise be found out only by
   * searching the whole sheet. Corner cutting is not checked, so this never calls an enterable goal sealed.
   */
  const enterable = ({ ix, iy }: { ix: number; iy: number }) =>
    STEPS.some(([dx, dy]) => inside(ix + dx, iy + dy) && cost(ix + dx, iy + dy, ix, iy) < Infinity);
  if (goal && (goal.ix !== origin.ix || goal.iy !== origin.iy) && !enterable(goal)) {
    return { found: false, points: [], cost: 0, limited: false, expanded: 0 };
  }

  /** The best entry for each node; a bettered one stays in the heap and is skipped when it comes up. */
  const nodes = new Map<number, Node>();
  const heap = new Heap<Node>(before);
  const keyOf = (ix: number, iy: number) => (iy + REACH) * SPAN + (ix + REACH);
  const reach = (ix: number, iy: number, g: number, h: number, parent: Node | null) => {
    const node: Node = { ix, iy, g, h, f: g + h, parent, expanded: false };
    nodes.set(keyOf(ix, iy), node);
    heap.push(node);
  };

  reach(origin.ix, origin.iy, 0, estimate(origin.ix, origin.iy), null);

  let limited = false;
  let expanded = 0;
  /** Which of the four straight steps from the node being expanded are passable. */
  const open = [false, false, false, false];

  for (let node = heap.pop(); node; node = heap.pop()) {
    if (nodes.get(keyOf(node.ix, node.iy)) !== node) continue;
    if (passes(node.ix, node.iy)) {
      const points: Point[] = [];
      for (let n: Node | null = node; n; n = n.parent) points.push([n.ix * step, n.iy * step]);
      points.reverse();
      return { found: true, points, cost: node.g, limited, expanded };
    }
    if (expanded >= maxNodes) {
      limited = true;
      break;
    }
    expanded++;
    node.expanded = true;

    for (let s = 0; s < STEPS.length; s++) {
      const [dx, dy] = STEPS[s];
      const ix = node.ix + dx;
      const iy = node.iy + dy;
      const diagonal = s >= 4;
      if (!diagonal) open[s] = false;
      if (!inside(ix, iy)) {
        limited = true;
        continue;
      }
      // No corner cutting: STEPS 1 and 2 are west and east, 0 and 3 are north and south.
      if (diagonal && !(open[dx < 0 ? 1 : 2] && open[dy < 0 ? 0 : 3])) continue;

      const multiplier = cost(node.ix, node.iy, ix, iy);
      // Written this way round so that NaN blocks too, instead of poisoning the sums.
      if (!(multiplier < Infinity)) continue;
      if (!diagonal) open[s] = true;

      const g = node.g + Math.round((diagonal ? DIAGONAL : STRAIGHT) * Math.max(1, multiplier));
      const known = nodes.get(keyOf(ix, iy));
      // An expanded node is already at its least cost (the estimate is consistent).
      if (!known) reach(ix, iy, g, estimate(ix, iy), node);
      else if (!known.expanded && g < known.g) reach(ix, iy, g, known.h, node);
    }
  }

  return { found: false, points: [], cost: 0, limited, expanded };
}
