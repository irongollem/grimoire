/*
 * When the things a town draws for its houses have one to serve (#1456): a street is drawn once something it
 * serves stands, a name once its street, quarter or green has houses. The history in the model is unchanged.
 * Every answer is one date, found once per model, so what a moment shows every later one shows too.
 *
 * A street is drawn for the houses that front it, read from `road.fronted` (when the first lot of each stretch was
 * born), and a green and a quarter for the ground round them, read from `ground.reach` (when a lot first stood
 * within 30 m of each point of a grid). Neither is read from the lots: the renderer culls lots and buildings to
 * the sheet before it cuts the moment, and a pan must not take a street away.
 */
import { Heap } from "@/mapwright/lib/heap";
import { nearestOnPolyline, nearestOnSegment } from "@/mapwright/lib/polyline";
import { DRAWN_ROAD } from "@/mapwright/lib/town/drawnIds";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { NEVER, type Road, type TownModel } from "@/mapwright/public/town";
import type { Pin, Point } from "@/mapwright/public/types";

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

/** The id prefix of the lane locks.ts lays from a locked block back to the town. */
const LOCK_LANE = "lane";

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

/**
 * The great roads, which lead off the sheet and are drawn whether or not anyone lives beside them, and the roads
 * the DM drew, which are there from the founding whatever stands beside them and which a street that joins one
 * is served by.
 */
const isThrough = (road: Road) => road.kind === "arterial" || road.kind === "bridge" || road.id.startsWith(DRAWN_ROAD);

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
function uses(model: TownModel, edges: readonly Edge[]): { houses: Float64Array; any: Float64Array } {
  // A lane belongs where houses front it, or as the way to one.
  const houses = Float64Array.from(edges, (edge) => edge.road.fronted?.[edge.i] ?? NEVER);
  // The way to a placed pin serves the pin, from the founding.
  const any = Float64Array.from(houses, (date, k) => (edges[k].road.pinned ? 0 : date));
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

/**
 * `held` false is the town's own reckoning, ignoring the dates a lock holds: what generate.ts compares them with
 * to keep only the ones that differ.
 */
function compute(model: TownModel, held: boolean): Served {
  const reach = reachOf(model.ground.reach);
  const { edges, nodes } = edgesOf(model.roads);
  const { houses, any } = uses(model, edges);
  const { ready, up } = waysBack(edges, nodes);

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
  // A segment a lock holds keeps the dates it was locked with: neither the way back to a great road nor the
  // houses outside the ring are this town's to say, so a lock carried to another land draws as it was drawn.
  const keptNames = new Map<string, number>();
  const streetNames = new Map<string, number>();
  edges.forEach((edge, k) => {
    const kept = held ? edge.road.drawn?.[edge.i] : null;
    const date = kept ? kept.from : from[k];
    const call = kept ? kept.named : Math.max(from[k], houses[k]);
    (roads.get(edge.road) as Float64Array)[edge.i] = date;
    const into = kept ? keptNames : streetNames;
    into.set(edge.road.way, Math.min(into.get(edge.road.way) ?? NEVER, call));
  });
  // A way with a locked stretch is named as the lock named it, whatever else of the way this town has.
  for (const [way, date] of keptNames) streetNames.set(way, date);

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

/** The town's own reckoning, without the dates any lock holds, and not kept. */
export function naturalServedOf(model: TownModel): Served {
  return compute(model, false);
}

/**
 * Sets on each road, by segment, when the first house fronting it was born: what a street is drawn for. And marks
 * the spur that ends at a "place" pin, which is drawn for the pin: at least a trail from the founding, wherever
 * the town's growth would have it reach.
 */
export function markFronted(model: TownModel, pins: readonly Pin[] = []): void {
  const byId = new Map(model.roads.map((road) => [road.id, road]));
  for (const road of model.roads) road.fronted = Array.from({ length: Math.max(0, road.points.length - 1) }, () => NEVER);
  for (const lot of model.lots) {
    const road = byId.get(lot.road);
    if (!road || !road.fronted || road.points.length < 2) continue;
    const [a, b] = lot.frontage;
    const { segment } = nearestOnPolyline(road.points, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    road.fronted[segment] = Math.min(road.fronted[segment], lot.born);
  }
  // The lane that joins a locked block to the town is drawn from the block's first house: it is the way to it.
  for (const road of model.roads) if (road.id.startsWith(LOCK_LANE)) road.pinned = true;
  for (const pin of pins) {
    if (pin.kind !== "place") continue;
    const road = model.roads.find((r) => {
      const end = r.points[r.points.length - 1];
      return r.kind === "spur" && r.points.length > 1 && Math.abs(end[0] - pin.x) < 0.01 && Math.abs(end[1] - pin.y) < 0.01;
    });
    if (!road) continue;
    road.pinned = true;
    road.since[0] = road.since[0].map(() => 0);
  }
}

/**
 * Keeps on each road only the held dates that differ from the town's own reckoning, so a lock just taken gives
 * back the very model it was taken from, and the model says no more than it has to.
 */
export function dropHeldEchoes(model: TownModel): void {
  if (!model.roads.some((road) => road.drawn)) return;
  const own = naturalServedOf(model);
  for (const road of model.roads) {
    if (!road.drawn) continue;
    const from = own.roads.get(road) as Float64Array;
    const named = own.streetNames.get(road.way);
    const kept = road.drawn.map((held, i) => (held && held.from === from[i] && held.named === named ? null : held));
    if (kept.some((held) => held !== null)) road.drawn = kept;
    else delete road.drawn;
  }
}

export function servedOf(model: TownModel): Served {
  let found = cache.get(model.roads);
  if (!found) {
    found = compute(model, true);
    cache.set(model.roads, found);
  }
  return found;
}
