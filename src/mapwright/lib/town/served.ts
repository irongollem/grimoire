/*
 * When the things a town draws for its houses have one to serve (#1456): a street is drawn once something it
 * serves stands, a name once its street, quarter or green has houses. The history in the model is unchanged.
 * Every answer is one date, found once per model, so what a moment shows every later one shows too.
 *
 * Houses are read from `ground.reach` (when a lot first stood within 30 m of each point of a grid), not from the
 * lots: the renderer culls lots and buildings to the sheet before it cuts the moment, and a pan must not take a
 * street away.
 */
import { Heap } from "@/mapwright/lib/heap";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { NEVER, type Road, type TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/**
 * In grid steps, the radius round a point of a street in which the reach grid is read: just enough that there is
 * always a grid point in it. With the grid's own 30 m that is a house beside the street.
 */
const BESIDE = 0.72;
/** Metres between the points of a street that are asked. */
const SAMPLE = 8;
/** Metres past a landmark's own radius, and off a gate, within which a street serves it. */
const DOOR = 25;
const GATE_AT = 8;
/** A quarter is named once this much of the ground round its name has houses: more than one house reaches. */
const QUARTER_REACH = 80;
const QUARTER_AREA = 4000;
/** Metres past a green's own half width in which a house still looks onto it. */
const GREEN_REACH = 20;

export interface Served {
  /** By road, by segment i (vertex i to i + 1): drawn from this moment on. NEVER is not ever. */
  roads: ReadonlyMap<Road, Float64Array>;
  /** By way id: the street has a name from this moment on. */
  streetNames: ReadonlyMap<string, number>;
  /** By label id, for districts. */
  quarterNames: ReadonlyMap<string, number>;
  /** By square id, for every square but the town's own. */
  greens: ReadonlyMap<string, number>;
  /** By block id. */
  blocks: ReadonlyMap<string, number>;
}

interface Reach {
  /** The earliest house among the grid points within `radius`. */
  first(x: number, y: number, radius: number): number;
  /** The dates of the grid points within `radius` that ever get a house. */
  dates(x: number, y: number, radius: number): number[];
  /** The earliest house among the grid points inside the ring, or at its middle. */
  inside(ring: readonly Point[]): number;
}

function reachOf({ x0, y0, step, cols, rows, values }: TownModel["ground"]["reach"]): Reach {
  function visit(x: number, y: number, radius: number, at: (value: number) => void): void {
    const c0 = Math.max(0, Math.ceil((x - radius - x0) / step));
    const c1 = Math.min(cols - 1, Math.floor((x + radius - x0) / step));
    const r0 = Math.max(0, Math.ceil((y - radius - y0) / step));
    const r1 = Math.min(rows - 1, Math.floor((y + radius - y0) / step));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const dx = x0 + c * step - x;
        const dy = y0 + r * step - y;
        if (dx * dx + dy * dy <= radius * radius) at(values[r * cols + c]);
      }
    }
  }
  const first = (x: number, y: number, radius: number) => {
    let found: number = NEVER;
    visit(x, y, radius, (value) => (found = Math.min(found, value)));
    return found;
  };
  return {
    first,
    dates(x, y, radius) {
      const found: number[] = [];
      visit(x, y, radius, (value) => {
        if (value < NEVER) found.push(value);
      });
      return found;
    },
    inside(ring) {
      if (ring.length === 0) return NEVER;
      const [cx, cy] = ringCentroid(ring);
      let found = first(cx, cy, step);
      const xs = ring.map((p) => p[0]);
      const ys = ring.map((p) => p[1]);
      for (let r = Math.ceil((Math.min(...ys) - y0) / step); y0 + r * step <= Math.max(...ys) && r < rows; r++) {
        for (let c = Math.ceil((Math.min(...xs) - x0) / step); x0 + c * step <= Math.max(...xs) && c < cols; c++) {
          if (r < 0 || c < 0) continue;
          const value = values[r * cols + c];
          if (value < found && pointInRing(ring as Point[], x0 + c * step, y0 + r * step)) found = value;
        }
      }
      return found;
    },
  };
}

/** A segment of a road as the search sees it. */
interface Edge {
  road: Road;
  i: number;
  a: number;
  b: number;
  /** When it exists as ground at all. */
  exists: number;
  length: number;
  through: boolean;
}

/** The great roads, which lead off the sheet and are drawn whether or not anyone lives beside them. */
const isThrough = (road: Road) => road.kind === "arterial" || road.kind === "bridge";

function edgesOf(roads: readonly Road[]): { edges: Edge[]; nodes: number } {
  const ids = new Map<string, number>();
  const node = ([x, y]: Point) => {
    const key = `${x},${y}`;
    let id = ids.get(key);
    if (id === undefined) ids.set(key, (id = ids.size));
    return id;
  };
  const edges: Edge[] = [];
  for (const road of roads) {
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [p, q] = [road.points[i], road.points[i + 1]];
      const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
      edges.push({
        road,
        i,
        a: node(p),
        b: node(q),
        exists: Math.max(road.since[0][i], road.since[0][i + 1]),
        length: Math.sqrt(dx * dx + dy * dy),
        through: isThrough(road),
      });
    }
  }
  return { edges, nodes: ids.size };
}

/**
 * For each node the way back to a great road that is there soonest, and among those the shortest: the date it is
 * all there, and the segment it leaves by.
 */
function waysBack(edges: readonly Edge[], nodes: number): { ready: Float64Array; up: Int32Array } {
  const at: number[][] = Array.from({ length: nodes }, () => []);
  const ready = new Float64Array(nodes).fill(Infinity);
  const far = new Float64Array(nodes).fill(Infinity);
  const up = new Int32Array(nodes).fill(-1);
  type Item = { ready: number; far: number; node: number };
  const heap = new Heap<Item>((p, q) => (p.ready - q.ready || p.far - q.far || p.node - q.node) < 0);
  function offer(node: number, when: number, length: number, edge: number) {
    if (when > ready[node] || (when === ready[node] && length >= far[node])) return;
    ready[node] = when;
    far[node] = length;
    up[node] = edge;
    heap.push({ ready: when, far: length, node });
  }
  edges.forEach((edge, k) => {
    if (edge.exists >= NEVER) return;
    if (edge.through) {
      offer(edge.a, edge.exists, 0, -1);
      offer(edge.b, edge.exists, 0, -1);
    } else {
      at[edge.a].push(k);
      at[edge.b].push(k);
    }
  });
  for (let item = heap.pop(); item; item = heap.pop()) {
    if (item.ready !== ready[item.node] || item.far !== far[item.node]) continue;
    for (const k of at[item.node]) {
      const edge = edges[k];
      const next = edge.a === item.node ? edge.b : edge.a;
      offer(next, Math.max(item.ready, edge.exists), item.far + edge.length, k);
    }
  }
  return { ready, up };
}

/** The earliest thing each segment serves: houses beside it, and the landmarks and gates it leads to. */
function uses(model: TownModel, edges: readonly Edge[], reach: Reach): { houses: Float64Array; any: Float64Array } {
  const houses = new Float64Array(edges.length).fill(NEVER);
  const beside = BESIDE * model.ground.reach.step;
  edges.forEach((edge, k) => {
    const [p, q] = [edge.road.points[edge.i], edge.road.points[edge.i + 1]];
    const steps = Math.max(1, Math.ceil(edge.length / SAMPLE));
    for (let s = 0; s <= steps; s++) {
      const found = reach.first(p[0] + ((q[0] - p[0]) * s) / steps, p[1] + ((q[1] - p[1]) * s) / steps, beside);
      houses[k] = Math.min(houses[k], found);
    }
  });
  const any = houses.slice();
  const doors = [
    ...model.landmarks.map((m) => ({ at: m.at, within: m.radius + DOOR, born: m.stages[0]?.born ?? NEVER })),
    ...model.walls.flatMap((w) => w.gates.map((g) => ({ at: g.at, within: GATE_AT, born: w.born }))),
  ];
  // The nearest segment only: a door is served by one street, not by every street round it.
  for (const { at, within, born } of doors) {
    let best = -1;
    let gap = within;
    edges.forEach((edge, k) => {
      if (edge.exists >= NEVER) return;
      const [p, q] = [edge.road.points[edge.i], edge.road.points[edge.i + 1]];
      const found = nearestOnSegment(p, q, at[0], at[1]).distance;
      if (found < gap) [best, gap] = [k, found];
    });
    if (best >= 0) any[best] = Math.min(any[best], born);
  }
  return { houses, any };
}

function compute(model: TownModel): Served {
  const reach = reachOf(model.ground.reach);
  const { edges, nodes } = edgesOf(model.roads);
  const { ready, up } = waysBack(edges, nodes);
  const { houses, any } = uses(model, edges, reach);

  const from = new Float64Array(edges.length).fill(NEVER);
  edges.forEach((edge, k) => {
    if (edge.through) {
      from[k] = edge.exists;
      return;
    }
    if (edge.exists >= NEVER || any[k] >= NEVER) return;
    // Never the far end of this very segment when it is that end's own way back: the walk would stop on it.
    const nearer = ready[edge.a] <= ready[edge.b] ? edge.a : edge.b;
    const back = up[edge.a] === k ? edge.b : up[edge.b] === k ? edge.a : nearer;
    // A stretch no great road can be reached from is shown for what it serves alone.
    const linked = ready[back] < Infinity;
    const when = Math.max(any[k], edge.exists, linked ? ready[back] : 0);
    from[k] = Math.min(from[k], when);
    // The way back comes with it. Whatever is already dated as early has its own way back dated as early.
    for (let node = back, e = up[node]; e >= 0 && from[e] > when; e = up[node]) {
      from[e] = when;
      node = edges[e].a === node ? edges[e].b : edges[e].a;
    }
  });

  const roads = new Map(model.roads.map((road) => [road, new Float64Array(Math.max(0, road.points.length - 1))]));
  const streetNames = new Map<string, number>();
  edges.forEach((edge, k) => {
    (roads.get(edge.road) as Float64Array)[edge.i] = from[k];
    const named = Math.max(from[k], houses[k]);
    streetNames.set(edge.road.way, Math.min(streetNames.get(edge.road.way) ?? NEVER, named));
  });

  const quarterNames = new Map<string, number>();
  const { step } = model.ground.reach;
  const needed = Math.ceil(QUARTER_AREA / (step * step));
  for (const label of model.labels) {
    if (label.kind !== "district" || !label.at) continue;
    const dates = reach.dates(label.at[0], label.at[1], QUARTER_REACH).sort((a, b) => a - b);
    quarterNames.set(label.id, dates.length >= needed ? dates[needed - 1] : NEVER);
  }

  const greens = new Map<string, number>();
  // The first square is the town's own market or green, which is there from the start.
  for (const square of model.squares.slice(1)) {
    const ring = square.stages[0]?.ring ?? [];
    if (ring.length === 0) continue;
    const [x, y] = ringCentroid(ring);
    const half = Math.max(...ring.map(([px, py]) => Math.sqrt((px - x) * (px - x) + (py - y) * (py - y))));
    greens.set(square.id, reach.first(x, y, half + GREEN_REACH));
  }

  const blocks = new Map(model.blocks.map((block) => [block.id, reach.inside(block.ring)]));
  return { roads, streetNames, quarterNames, greens, blocks };
}

// Keyed by the roads, which a moment's model shares with the one it was culled from.
const cache = new WeakMap<readonly Road[], Served>();

export function servedOf(model: TownModel): Served {
  let found = cache.get(model.roads);
  if (!found) {
    found = compute(model);
    cache.set(model.roads, found);
  }
  return found;
}
