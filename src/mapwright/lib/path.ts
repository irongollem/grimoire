/*
 * Least-cost routes over the world lattice (#1456): roads between settlements, rivers running down to the
 * sea. The lattice is unbounded and stored sparsely, so a route is a function of (cost, endpoints, lod) and
 * never of a view or of a search window guessed from the endpoints. Every cost is an integer, so equal routes
 * tie exactly, and ties are settled by world position.
 */
import { nodeRound, stepOf } from "@/mapwright/lib/lattice";
import type { Point, Rect } from "@/mapwright/public/types";

/**
 * Cost multiplier for the step from node a to node b (integer lattice indices at the request's lod). 1 is the
 * easiest ground there is; lower values count as 1; Infinity blocks. Need not be symmetric.
 */
export type CostField = (ax: number, ay: number, bx: number, by: number) => number;

export interface PathRequest {
  /** Metres; snapped to the nearest node. */
  from: Point;
  /** A goal test switches the heuristic off (a river looking for the sea). */
  to: Point | ((ix: number, iy: number) => boolean);
  lod: number;
  cost: CostField;
  /** A real limit in recipe coordinates (the sheet), never the view; nodes outside are not visited. */
  within?: Rect;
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
  /** Position in the open heap, or -1 once expanded. */
  at: number;
}

/** A total order over nodes, so the pop order never depends on when a node was pushed. */
function before(a: Node, b: Node): boolean {
  if (a.f !== b.f) return a.f < b.f;
  if (a.h !== b.h) return a.h < b.h;
  if (a.iy !== b.iy) return a.iy < b.iy;
  return a.ix < b.ix;
}

/** Moves a node towards the root; also serves a node whose cost has just dropped. */
function siftUp(heap: Node[], node: Node): void {
  let i = node.at;
  while (i > 0) {
    const up = Math.floor((i - 1) / 2);
    const parent = heap[up];
    if (!before(node, parent)) break;
    heap[i] = parent;
    parent.at = i;
    i = up;
  }
  heap[i] = node;
  node.at = i;
}

function pop(heap: Node[]): Node | undefined {
  const top = heap[0];
  const last = heap.pop();
  if (!top || !last) return undefined;
  top.at = -1;
  if (last === top) return top;
  let i = 0;
  for (;;) {
    let child = 2 * i + 1;
    if (child >= heap.length) break;
    if (child + 1 < heap.length && before(heap[child + 1], heap[child])) child++;
    if (!before(heap[child], last)) break;
    heap[i] = heap[child];
    heap[i].at = i;
    i = child;
  }
  heap[i] = last;
  last.at = i;
  return top;
}

export function findPath(req: PathRequest): PathResult {
  const { from, to, lod, cost, within, maxNodes = DEFAULT_MAX_NODES } = req;
  const step = stepOf(lod);
  // Rounding a small negative gives -0, which would show in the points: adding 0 makes it 0.
  const snap = (metres: number) => nodeRound(metres, lod) + 0;
  const goal = typeof to === "function" ? null : { ix: snap(to[0]), iy: snap(to[1]) };
  const passes = typeof to === "function" ? to : (ix: number, iy: number) => ix === goal?.ix && iy === goal.iy;

  const inside = (ix: number, iy: number): boolean => {
    if (ix < -REACH || ix >= REACH || iy < -REACH || iy >= REACH) return false;
    if (!within) return true;
    const x = ix * step;
    const y = iy * step;
    return x >= within.x0 && x <= within.x1 && y >= within.y0 && y <= within.y1;
  };

  /** Octile distance over the easiest ground: never above the true cost, and consistent. */
  const estimate = (ix: number, iy: number): number => {
    if (!goal) return 0;
    const dx = Math.abs(ix - goal.ix);
    const dy = Math.abs(iy - goal.iy);
    return STRAIGHT * Math.max(dx, dy) + (DIAGONAL - STRAIGHT) * Math.min(dx, dy);
  };

  const startX = snap(from[0]);
  const startY = snap(from[1]);
  if (!inside(startX, startY) || (goal && !inside(goal.ix, goal.iy))) {
    return { found: false, points: [], cost: 0, limited: true, expanded: 0 };
  }

  const nodes = new Map<number, Node>();
  const heap: Node[] = [];
  const keyOf = (ix: number, iy: number) => (iy + REACH) * SPAN + (ix + REACH);

  const startH = estimate(startX, startY);
  const start: Node = { ix: startX, iy: startY, g: 0, h: startH, f: startH, parent: null, at: 0 };
  nodes.set(keyOf(startX, startY), start);
  heap.push(start);

  let limited = false;
  let expanded = 0;
  /** Which of the four straight steps from the node being expanded are passable. */
  const open = [false, false, false, false];

  for (let node = pop(heap); node; node = pop(heap)) {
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
      const key = keyOf(ix, iy);
      const known = nodes.get(key);
      if (!known) {
        const h = estimate(ix, iy);
        const next: Node = { ix, iy, g, h, f: g + h, parent: node, at: heap.length };
        nodes.set(key, next);
        heap.push(next);
        siftUp(heap, next);
      } else if (known.at >= 0 && g < known.g) {
        // An expanded node is already at its least cost (the estimate is consistent).
        known.g = g;
        known.f = g + known.h;
        known.parent = node;
        siftUp(heap, known);
      }
    }
  }

  return { found: false, points: [], cost: 0, limited, expanded };
}
