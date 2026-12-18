/*
 * The streets (#1456): spurs to the doors that need one, then side streets branching off whatever is there,
 * oldest ground first. A junction is always a vertex of both roads, so blocks can be traced from the graph.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { Heap } from "@/mapwright/lib/heap";
import { chaikin, nearestOnSegment, resample } from "@/mapwright/lib/polyline";
import { segmentHit } from "@/mapwright/lib/town/geom";
import { idAt, lerp, quantise, smoothstep } from "@/mapwright/lib/town/params";
import { DRY_GAP, lineClear, routeOnGround } from "@/mapwright/lib/town/routes";
import { createSegmentIndex } from "@/mapwright/lib/town/spatial";
import type { Context, RawRoad, RoadSegment } from "@/mapwright/lib/town/stageTypes";
import { valueNoise1 } from "@/mapwright/lib/town/valueNoise";
import { angleOf, direction } from "@/mapwright/lib/trig";
import type { TownNote } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const SPACING = stage("town.spacing");
const BRANCH = stage("town.branch");
const HEADING = stage("town.heading");
const LENGTH = stage("town.length");
const WOBBLE = stage("town.wobble");
const SWEEP = stage("town.sweep");
const SPUR = stage("town.spur");

const STEP = 13;
/** A street this near another road turns into it. */
const SNAP = 13.5;
const SHORTEST = 20;
const WATER_GAP = 9;
const WALL_GAP = 9;
const EDGE_RAW = 1.36;
const SPAWN_RAW = 1.31;
const DOUBLED_BACK = 0.15;
const MAX_DEPTH = 12;
const MAX_POPS = 40000;
const SPUR_STEP = 14;

interface Spawn {
  key: number;
  x: number;
  y: number;
  side: 1 | -1;
  road: RawRoad;
  /** The vertex of the parent the street leaves from; never 0. */
  vertex: number;
  depth: number;
}

/** A point of a road: either a vertex it has, or one still to be put into segment `i`. */
interface Junction {
  road: RawRoad;
  i: number;
  t: number;
  point: Point;
  isNew: boolean;
}

function before(a: Spawn, b: Spawn): boolean {
  if (a.key !== b.key) return a.key < b.key;
  if (a.x !== b.x) return a.x < b.x;
  if (a.y !== b.y) return a.y < b.y;
  if (a.side !== b.side) return a.side < b.side;
  if (a.road.id !== b.road.id) return a.road.id < b.road.id;
  return a.vertex < b.vertex;
}

function distance(a: Point, b: Point): number {
  return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
}

/** Whether (value, segment) comes before the best so far: the value, then the road and segment as tie-break. */
function beats(value: number, segment: RoadSegment, best: number, held: RoadSegment | null): boolean {
  if (value !== best) return value < best;
  if (!held) return false;
  return segment.road.id === held.road.id ? segment.i < held.i : segment.road.id < held.road.id;
}

function copy(road: RawRoad): RawRoad {
  return { ...road, points: road.points.map(([x, y]): Point => [x, y]), raw: [...road.raw] };
}

export function growStreets(input: { ctx: Context; arterials: readonly RawRoad[] }): {
  roads: RawRoad[];
  notes: TownNote[];
} {
  const { ctx } = input;
  const { recipe, ground, frame, claims, tuning, walls, settlement } = ctx;
  const { seed } = recipe;
  const { bounds } = ground;
  const notes: TownNote[] = [];
  const roads: RawRoad[] = [];
  const index = createSegmentIndex();
  const pending = new Map<RawRoad, Junction[]>();

  const addRoad = (road: RawRoad) => {
    roads.push(road);
    index.add(road);
  };
  for (const road of [...input.arterials].sort((a, b) => (a.id < b.id ? -1 : 1))) addRoad(copy(road));

  const corridors = createSegmentIndex();
  walls.forEach((wall) => {
    wall.runs.forEach((points, i) => {
      const id = `wall${wall.ring}_${i}`;
      corridors.add({ id, way: id, kind: "street", points, raw: [], stem: null });
    });
  });

  const [plazaCos, plazaSin] = direction(-claims.plaza.angle);
  function inPlaza(x: number, y: number, margin: number): boolean {
    const { plaza } = claims;
    const dx = x - plaza.x;
    const dy = y - plaza.y;
    return (
      Math.abs(dx * plazaCos - dy * plazaSin) < plaza.halfWidth + margin &&
      Math.abs(dx * plazaSin + dy * plazaCos) < plaza.halfDepth + margin
    );
  }

  function crossesWall(p: Point, q: Point): boolean {
    const reach = distance(p, q);
    return corridors
      .near(q[0], q[1], reach + WALL_GAP)
      .some(({ road, i }) => segmentHit(p, q, road.points[i], road.points[i + 1]) !== null);
  }

  const nearWall = ([x, y]: Point) =>
    corridors
      .near(x, y, WALL_GAP)
      .some(({ road, i }) => nearestOnSegment(road.points[i], road.points[i + 1], x, y).distance < WALL_GAP);

  function junction(segment: RoadSegment, t: number): Junction {
    const { road, i } = segment;
    const a = road.points[i];
    const b = road.points[i + 1];
    const point: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (const vertex of [a, b]) {
      if (distance(point, vertex) < 0.5) return { road, i, t, point: vertex, isNew: false };
    }
    const held = pending.get(road)?.find((j) => j.i === i && distance(j.point, point) < 0.5);
    return held ? { ...held, isNew: false } : { road, i, t, point, isNew: true };
  }

  function commit(j: Junction) {
    if (!j.isNew) return;
    const held = pending.get(j.road);
    if (held) held.push(j);
    else pending.set(j.road, [j]);
  }

  /** The first road the step p->q crosses. */
  function firstHit(p: Point, q: Point, skip: (s: RoadSegment) => boolean): Junction | null {
    let best = Infinity;
    let held: RoadSegment | null = null;
    for (const segment of index.near((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, distance(p, q))) {
      if (skip(segment)) continue;
      const a = segment.road.points[segment.i];
      const b = segment.road.points[segment.i + 1];
      const t = segmentHit(p, q, a, b);
      if (t === null || !beats(t, segment, best, held)) continue;
      best = t;
      held = segment;
    }
    if (!held) return null;
    const at: Point = [p[0] + (q[0] - p[0]) * best, p[1] + (q[1] - p[1]) * best];
    return junction(held, nearestOnSegment(held.road.points[held.i], held.road.points[held.i + 1], at[0], at[1]).t);
  }

  // Spurs: a way to the door of every landmark and placed pin that has none.
  const order = tuning.order ?? 0.35;
  const doors = [
    ...claims.landmarks
      .filter((m) => m.kind !== "well")
      .map((m) => ({ ref: m.pin === null ? m.id : m.pin, at: m.at, radius: m.radius, raw: m.stages[0].born }))
      .sort((a, b) => a.raw - b.raw || a.at[0] - b.at[0] || a.at[1] - b.at[1]),
    ...recipe.pins
      .filter((p) => p.kind === "place")
      .map((p) => ({ ref: p.id, at: [p.x, p.y] as Point, radius: 0, raw: frame.sAt(p.x, p.y) }))
      .sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1]),
  ];
  for (const door of doors) {
    const [mx, my] = door.at;
    const side = ground.side(mx, my);
    // The nearest road on the same bank; over the water only when there is none.
    const nearestRoad = (sameBank: boolean): { segment: RoadSegment; t: number; distance: number } | null => {
      let found: { segment: RoadSegment; t: number; distance: number } | null = null;
      for (const road of roads) {
        if (road.kind === "bridge") continue;
        for (let i = 0; i + 1 < road.points.length; i++) {
          const a = road.points[i];
          if (sameBank && ground.side(a[0], a[1]) !== side) continue;
          const hit = nearestOnSegment(a, road.points[i + 1], mx, my);
          const segment = { road, i };
          if (beats(hit.distance, segment, found ? found.distance : Infinity, found ? found.segment : null)) {
            found = { segment, t: hit.t, distance: hit.distance };
          }
        }
      }
      return found;
    };
    const target = nearestRoad(true) ?? nearestRoad(false);
    if (!target) {
      notes.push({ kind: "pin-unreachable", ref: door.ref });
      continue;
    }
    if (target.distance < door.radius + 6) continue;
    const end = junction(target.segment, target.t);
    const bp = end.point;
    // A great road that crosses a cliff by a stair is no place for a spur to join: the face is bare rock.
    if (ground.cliff(bp[0], bp[1])) continue;
    const length = distance(door.at, bp);
    const inset = Math.max(0, door.radius - 4);
    const from: Point = [mx + ((bp[0] - mx) / length) * inset, my + ((bp[1] - my) / length) * inset];
    const reserves = claims.reserves.filter(
      (r) => distance([r.x, r.y], door.at) >= r.r && distance([r.x, r.y], bp) >= r.r,
    );
    const blocked = (x: number, y: number) => reserves.some((r) => distance([r.x, r.y], [x, y]) < r.r);
    // A straight spur keeps off a cliff's face; one that has to cross goes by the route, which squares it.
    const ok = (x: number, y: number) => ground.waterGap(x, y) >= DRY_GAP && !blocked(x, y) && !ground.cliff(x, y);

    let line: Point[];
    if (lineClear([from, bp], ok)) {
      line = resample([from, bp], SPUR_STEP);
      const amplitude = Math.min(14, length * 0.06) * (1 - order);
      const ux = (bp[0] - from[0]) / length;
      const uy = (bp[1] - from[1]) / length;
      const wobbled = line.map(([x, y], i): Point => {
        if (i === 0 || i === line.length - 1) return [x, y];
        const k = valueNoise1(seed, SPUR, i / 5 + mx) * amplitude;
        return [x - uy * k, y + ux * k];
      });
      if (lineClear(wobbled, ok)) line = wobbled;
    } else {
      const path = routeOnGround({ ground, from, to: bp, lod: 3, blocked });
      if (!path) {
        notes.push({ kind: "pin-unreachable", ref: door.ref });
        continue;
      }
      const rounded = resample(chaikin(path, 1), SPUR_STEP);
      line = lineClear(rounded, ok) ? rounded : path;
    }
    line[line.length - 1] = bp;

    // It stops at the first road it meets on the way out from the door.
    let joint = end;
    for (let i = 0; i + 1 < line.length; i++) {
      const hit = firstHit(line[i], line[i + 1], () => false);
      if (hit) {
        joint = hit;
        line = [...line.slice(0, i + 1), hit.point];
        break;
      }
    }
    line.reverse();
    if (line.length < 2 || (line.length === 2 && distance(line[0], line[1]) < 1)) continue;
    commit(joint);
    const id = idAt("spur", mx, my);
    addRoad({ id, way: id, kind: "spur", points: line, raw: line.map(() => door.raw), stem: null });
  }

  // Side streets.
  const heap = new Heap<Spawn>(before);
  function queue(road: RawRoad, parentKey: number, depth: number) {
    if (road.kind === "bridge") return;
    const draw = (p: Point, extra: number, st = SPACING) => rand01(seed, st, quantise(p[0]), quantise(p[1]), extra);
    const grain = ([x, y]: Point) => settlement.quarter(x, y).grain;
    let run = 0;
    let next = (30 + 30 * draw(road.points[0], 0)) * grain(road.points[0]);
    for (let i = 1; i < road.points.length; i++) {
      const point = road.points[i];
      run += distance(road.points[i - 1], point);
      if (run < next) continue;
      run = 0;
      next = (27 + 24 * draw(point, 1)) * grain(point);
      const s = settlement.raw(point[0], point[1]);
      // A road that has been well beyond this ground passes its late date on; a street from nearer in fills it.
      if (s > SPAWN_RAW || road.raw[i] - s > DOUBLED_BACK) continue;
      for (const side of [-1, 1] as const) {
        if (draw(point, side, BRANCH) >= 0.92) continue;
        const key = Math.max(parentKey, s + 0.03 * depth);
        heap.push({ key, x: point[0], y: point[1], side, road, vertex: i, depth });
      }
    }
  }
  for (const road of roads) queue(road, 0, 0);

  function grow(spawn: Spawn) {
    const { road: parent, vertex, side } = spawn;
    const start = parent.points[vertex];
    const behind = parent.points[vertex - 1];
    const draw = (st: typeof HEADING) => rand01(seed, st, quantise(start[0]), quantise(start[1]), side);
    const s = settlement.raw(start[0], start[1]);
    const { grain, bend } = settlement.quarter(start[0], start[1]);
    const late = smoothstep(0.2, 0.8, s);
    // A set order straightens by half as much with growth, so 1 is ruled everywhere and 0 crooked everywhere.
    const crooked = (1 - order) * lerp(1, tuning.order === null ? 0.5 : 0.61, late) + 0.03;
    const base =
      angleOf(start[0] - behind[0], start[1] - behind[1]) +
      (side * Math.PI) / 2 +
      (draw(HEADING) - 0.5) * 0.8 * crooked * bend;
    const r = draw(LENGTH);
    const longest = lerp(70 + 110 * r, 150 + 230 * r, smoothstep(0.3, 0.8, s)) * grain;
    const salt = Math.floor(draw(WOBBLE) * 1000);

    const points: Point[] = [[start[0], start[1]]];
    let p = start;
    let length = 0;
    let end: Junction | null = null;
    while (length < longest && !end) {
      const wobble = 0.55 * bend * valueNoise1(seed, WOBBLE, length / 85 + salt);
      // A long slow curve on top, so a crooked street sweeps as well as jitters.
      const sweep = 0.25 * valueNoise1(seed, SWEEP, length / 260 + salt);
      const [dx, dy] = direction(base + crooked * (wobble + sweep));
      const q: Point = [p[0] + dx * STEP, p[1] + dy * STEP];
      if (q[0] < bounds.x0 || q[0] > bounds.x1 || q[1] < bounds.y0 || q[1] > bounds.y1) break;
      if (!settlement.canBuild(q[0], q[1]) || settlement.raw(q[0], q[1]) > EDGE_RAW) break;
      // canBuild is only good to about 10 m, so water and reserves are asked exactly too.
      if (ground.waterGap(q[0], q[1]) < WATER_GAP) break;
      // A side street stops at a cliff's face; only the great roads and the routed spurs go over one.
      if (ground.cliff(q[0], q[1])) break;
      if (claims.reserves.some((c) => distance([c.x, c.y], q) < c.r + 3) || inPlaza(q[0], q[1], 2)) break;
      if (settlement.open(q[0], q[1]) || crossesWall(p, q) || nearWall(q)) break;

      const near = length;
      const own = (seg: RoadSegment) => seg.road === parent && Math.abs(seg.i - (vertex - 1)) <= 1 && near < 20;
      const hit = firstHit(p, q, own);
      if (hit) {
        points.push(hit.point);
        end = hit;
        break;
      }
      let closest = SNAP;
      let held: RoadSegment | null = null;
      let t = 0;
      for (const segment of index.near(q[0], q[1], SNAP)) {
        if (segment.road === parent && length <= 24) continue;
        // The street from the other side of this vertex starts here, and a step is shorter than SNAP.
        const [first] = segment.road.points;
        if (length <= 24 && segment.i === 0 && first[0] === start[0] && first[1] === start[1]) continue;
        const found = nearestOnSegment(segment.road.points[segment.i], segment.road.points[segment.i + 1], q[0], q[1]);
        if (!beats(found.distance, segment, closest, held)) continue;
        closest = found.distance;
        held = segment;
        t = found.t;
      }
      if (held) {
        if (length < SHORTEST) return;
        let joint = junction(held, t);
        // Another road may lie between here and the one snapped to.
        joint = firstHit(p, joint.point, () => false) ?? joint;
        const to = joint.point;
        const dry = lineClear([p, to], (x, y) => ground.waterGap(x, y) >= DRY_GAP && !ground.cliff(x, y));
        // The road snapped to may itself run over the market place or an open place.
        if (!dry || crossesWall(p, to) || inPlaza(to[0], to[1], 0) || settlement.open(to[0], to[1])) return;
        if (distance(p, to) >= 0.5) points.push(to);
        else points[points.length - 1] = to;
        end = joint;
        break;
      }
      p = q;
      points.push(p);
      length += STEP;
    }
    if (points.length < 3 && !(end && points.length === 2 && distance(points[0], points[1]) > 22)) return;

    if (end) commit(end);
    const raw: number[] = [];
    let most = parent.raw[vertex];
    for (const [x, y] of points) {
      most = Math.max(most, settlement.raw(x, y));
      raw.push(most);
    }
    const id = `${idAt("st", points[0][0], points[0][1])}_${quantise(points[1][0])}_${quantise(points[1][1])}`;
    const road: RawRoad = { id, way: id, kind: "street", points, raw, stem: null };
    addRoad(road);
    if (spawn.depth + 1 < MAX_DEPTH) queue(road, spawn.key, spawn.depth + 1);
  }

  for (let pops = 0; pops < MAX_POPS; pops++) {
    const spawn = heap.pop();
    if (!spawn) break;
    grow(spawn);
  }

  // Only now do the roads take their new vertices, so segment numbers held while growing stayed true. From the
  // far end back, which leaves the segments still to be cut where they were.
  for (const [road, junctions] of pending) {
    junctions.sort((a, b) => b.i - a.i || b.t - a.t);
    for (const { i, point } of junctions) {
      road.points.splice(i + 1, 0, point);
      road.raw.splice(i + 1, 0, Math.max(road.raw[i], road.raw[i + 1]));
    }
  }

  return { roads, notes };
}
