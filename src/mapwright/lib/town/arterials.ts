/*
 * The great roads (#1456): a stem to the bridge, the bridge, and spokes that come in from the sheet's edge and
 * join each other. They are older than the town, so every vertex is raw time 0.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { nearestOnPolyline, chaikin, resample } from "@/mapwright/lib/polyline";
import { segmentHit, simplify, ringCentroid } from "@/mapwright/lib/town/geom";
import { lockBorn, lockDoor } from "@/mapwright/lib/town/lockSite";
import { idAt, lerp, radiusToRaw, rawToRadius } from "@/mapwright/lib/town/params";
import { lineClear, metresOnFace, routeOnGround, DRY_GAP } from "@/mapwright/lib/town/routes";
import type { LandContext, RawRoad } from "@/mapwright/lib/town/stageTypes";
import { valueNoise2 } from "@/mapwright/lib/town/valueNoise";
import { angleOf, direction } from "@/mapwright/lib/trig";
import type { Bridge, TownLock, TownNote } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const SPOKE = stage("town.spoke");
const WANDER = stage("town.wander");

/** The bridge lands this far beyond the water's edge. */
const LANDING = 16;
const APPROACH_STEP = 14;
const ROAD_STEP = 16;
/** A route has arrived when it is this close to where it may end. */
const ARRIVE = 30;
/** Spokes join others only in the old part of the town. */
const JOIN_RAW = 0.5;
/** A spoke passing this close to another road's vertex takes that vertex and stops. */
const MERGE = 9;
const LOD = 4;
const HILL_TOLERANCE = 8;
/** How far outside a reserve a bent road passes. */
const BEND_CLEAR = 3;
/** The id prefix of a great road to a locked block, and how near an old road it may stand and how near the old core. */
export const LOCK_ROAD = "art-lock";
const LOCK_NEAR = 60;
const LOCK_CORE = 0.35;
/** Born-clock moment at which the ford becomes a bridge. */
const BRIDGE_BORN = 0.3;

function distance(a: Point, b: Point): number {
  return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
}

export function arterials(ctx: LandContext & { sited?: readonly TownLock[] }): { roads: RawRoad[]; bridges: Bridge[]; notes: TownNote[] } {
  const { recipe, ground, frame, claims, tuning } = ctx;
  const { seed } = recipe;
  const { bounds } = ground;
  const order = tuning.order ?? 0.35;
  const roads: RawRoad[] = [];
  const bridges: Bridge[] = [];
  const notes: TownNote[] = [];

  /** The reserves, but not one the road starts inside of. */
  function blockedFrom(start: Point): (x: number, y: number) => boolean {
    const reserves = claims.reserves.filter((r) => distance([r.x, r.y], start) >= r.r);
    return (x, y) => reserves.some((r) => distance([r.x, r.y], [x, y]) < r.r);
  }

  const clearFor = (start: Point) => {
    const blocked = blockedFrom(start);
    return (x: number, y: number) => ground.waterGap(x, y) >= DRY_GAP && !blocked(x, y);
  };

  function add(id: string, way: string, kind: RawRoad["kind"], points: Point[], stem: string | null) {
    roads.push({ id, way, kind, points, raw: points.map(() => 0), stem });
  }

  // The stem to the crossing, and the bridge over it.
  let farStart: Point | null = null;
  const course = ground.mainCourse;
  const crossing = frame.crossing;
  if (crossing && course) {
    const { segment, t } = nearestOnPolyline(course.points, crossing[0], crossing[1]);
    const halfWidth = lerp(course.halfWidth[segment], course.halfWidth[segment + 1] ?? course.halfWidth[segment], t);
    const reach = halfWidth + LANDING;
    const b1: Point = [crossing[0] + frame.nrm[0] * reach, crossing[1] + frame.nrm[1] * reach];
    const b2: Point = [crossing[0] - frame.nrm[0] * reach, crossing[1] - frame.nrm[1] * reach];
    const ok = clearFor(frame.centre);
    const straight: Point[] = [frame.centre, b1];
    // Straight only if it keeps off a cliff's face: a road over one is routed, so it pays for the stair.
    const line = lineClear(straight, (x, y) => ok(x, y) && !ground.cliff(x, y))
      ? straight
      : (routeOnGround({ ground, from: frame.centre, to: b1, lod: LOD, blocked: blockedFrom(frame.centre) }) ??
        // Hemmed in by what is claimed beside the landing: the only way over the river goes through it.
        routeOnGround({ ground, from: frame.centre, to: b1, lod: LOD }));
    const bridgeId = idAt("art-bridge", crossing[0], crossing[1]);
    if (line) {
      const approach = idAt("art-stem", crossing[0], crossing[1]);
      add(approach, approach, "arterial", resample(line, APPROACH_STEP), null);
      add(bridgeId, bridgeId, "bridge", [b1, b2], "Bridge");
      bridges.push({
        id: idAt("bridge", crossing[0], crossing[1]),
        road: bridgeId,
        a: b1,
        b: b2,
        stages: [
          { kind: "ford", born: 0 },
          { kind: "bridge", born: BRIDGE_BORN },
        ],
      });
      farStart = b2;
    } else {
      notes.push({ kind: "road-dropped", ref: bridgeId });
    }
  }

  /** Raw time with the sprawl slider taken back out, so which roads join never moves with it. */
  function unspreadRaw(x: number, y: number): number {
    const far = course !== null && ground.side(x, y) !== frame.side;
    const s = frame.sBase(x, y);
    const near = far ? (s - 0.12) / 1.25 : s;
    const unspread = radiusToRaw(rawToRadius(near, tuning.spread));
    return far ? unspread * 1.25 + 0.12 : unspread;
  }

  /** The vertices a road from `start` may join, found once for the roads as they stand, not at every step of a search. */
  let joinable: { start: Point; roads: number; points: Point[] } | null = null;
  function joinablePoints(start: Point) {
    if (joinable && joinable.start === start && joinable.roads === roads.length) return joinable;
    const side = ground.side(start[0], start[1]);
    const points: Point[] = [];
    for (const road of roads) {
      if (road.kind !== "arterial") continue;
      for (const p of road.points) {
        if (ground.side(p[0], p[1]) === side && unspreadRaw(p[0], p[1]) < JOIN_RAW) points.push(p);
      }
    }
    joinable = { start, roads: roads.length, points };
    return joinable;
  }

  /** Where a road from `start` may end if it has got to (x, y): the start, or a vertex of an earlier road. */
  function joinAt(x: number, y: number, start: Point, ok: (x: number, y: number) => boolean): Point | null {
    const here: Point = [x, y];
    let best: Point | null = null;
    let bestDistance = Infinity;
    const offer = (p: Point) => {
      const d = distance(here, p);
      if (d > ARRIVE || d > bestDistance) return;
      if (best && d === bestDistance && !(p[0] < best[0] || (p[0] === best[0] && p[1] < best[1]))) return;
      if (!lineClear([here, p], (x, y) => ok(x, y) && !ground.cliff(x, y))) return;
      best = p;
      bestDistance = d;
    };
    offer(start);
    for (const p of joinablePoints(start).points) {
      if (distance(here, p) > ARRIVE) continue;
      offer(p);
    }
    return best;
  }

  /**
   * Walks the line from its last point to its first and ends it at the first road it crosses or runs
   * alongside, on that road's own vertex. Returned in the same direction as given: the shared vertex first.
   */
  function joined(line: Point[]): Point[] {
    const last = line[line.length - 1];
    for (let i = line.length - 1; i >= 1; i--) {
      const u = line[i];
      const v = line[i - 1];
      let meet: Point | null = null;
      let first = Infinity;
      for (const road of roads) {
        for (let k = 0; k + 1 < road.points.length; k++) {
          const a = road.points[k];
          const b = road.points[k + 1];
          const t = segmentHit(u, v, a, b);
          if (t === null || t >= first) continue;
          const hit: Point = [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
          // Meeting the road it was routed to, at its very end, is the joint and not a crossing.
          if (i === 1 && distance(hit, line[0]) < 0.01) continue;
          first = t;
          meet = distance(hit, a) <= distance(hit, b) ? a : b;
        }
      }
      if (!meet && i > 1) {
        let nearest = MERGE;
        for (const road of roads) {
          for (const p of road.points) {
            const d = distance(v, p);
            if (d < nearest && distance(p, last) > 0.01) {
              nearest = d;
              meet = p;
            }
          }
        }
      }
      if (meet) {
        const rest = line.slice(distance(meet, u) < 0.5 ? i + 1 : i);
        return [meet, ...rest];
      }
    }
    return line;
  }

  /** Thinned and rounded as the order slider says, but never so far that it enters water or a reserve. */
  function smooth(line: Point[], ok: (x: number, y: number) => boolean): Point[] {
    // In hill country the line is thinned no further than keeps its doublings back.
    const tolerance = ground.hilly ? Math.min(lerp(6, 48, order), HILL_TOLERANCE) : lerp(6, 48, order);
    // Rounding must not slant the road over a cliff's face, which the route crossed where it was cheapest.
    const face = metresOnFace(line, ground);
    for (const t of [tolerance, tolerance / 2, tolerance / 4, 0]) {
      const out = resample(chaikin(simplify(line, t), 2), ROAD_STEP);
      if (lineClear(out, ok) && metresOnFace(out, ground) <= face) return out;
    }
    return resample(line, ROAD_STEP);
  }

  /**
   * The line with only the vertices inside a reserve moved sideways round it. Routing round a small reserve from
   * scratch can take a whole road another way, so one pin would redraw the map out to its edge.
   */
  function bent(line: Point[], start: Point): Point[] {
    const out = line.map(([x, y]): Point => [x, y]);
    for (const r of claims.reserves) {
      if (distance([r.x, r.y], start) < r.r) continue;
      const reach = r.r + BEND_CLEAR;
      let nearest = -1;
      for (let i = 1; i < out.length - 1; i++) {
        if (distance(out[i], [r.x, r.y]) >= reach) continue;
        if (nearest < 0 || distance(out[i], [r.x, r.y]) < distance(out[nearest], [r.x, r.y])) nearest = i;
      }
      if (nearest < 0) continue;
      // The road's own direction here, and the side of it the reserve's middle leaves more room on.
      const before = out[Math.max(0, nearest - 3)];
      const after = out[Math.min(out.length - 1, nearest + 3)];
      const length = distance(before, after);
      if (length === 0) continue;
      const tx = (after[0] - before[0]) / length;
      const ty = (after[1] - before[1]) / length;
      const side = (out[nearest][1] - r.y) * tx - (out[nearest][0] - r.x) * ty >= 0 ? 1 : -1;
      for (let i = 1; i < out.length - 1; i++) {
        const [x, y] = out[i];
        if (distance(out[i], [r.x, r.y]) >= reach) continue;
        const along = (x - r.x) * tx + (y - r.y) * ty;
        const across = side * Math.sqrt(Math.max(0, reach * reach - along * along));
        out[i] = [r.x + along * tx - across * ty, r.y + along * ty + across * tx];
      }
    }
    return out;
  }

  const wander = (x: number, y: number) => (1 - 0.85 * order) * 1.5 * valueNoise2(seed, WANDER, x / 120, y / 120);

  /** A spoke from `from` inward to `start`, ordered from the inner end outward; null when there is no way. */
  function inward(from: Point, start: Point): Point[] | null {
    const ok = clearFor(start);
    const open = (x: number, y: number) => ground.waterGap(x, y) >= DRY_GAP;
    // First as if no ground were reserved, bent round it afterwards; only if that fails, routed round it.
    return (
      attempt(from, start, ok, () => false, open, (line) => bent(line, start)) ??
      attempt(from, start, ok, blockedFrom(start), ok, (line) => line)
    );
  }

  function attempt(
    from: Point,
    start: Point,
    ok: (x: number, y: number) => boolean,
    blocked: (x: number, y: number) => boolean,
    passable: (x: number, y: number) => boolean,
    shape: (line: Point[]) => Point[],
  ): Point[] | null {
    const path = routeOnGround({
      ground,
      from,
      to: (x, y) => joinAt(x, y, start, ok) !== null,
      lod: LOD,
      blocked,
      extraCost: wander,
    });
    if (!path) return null;
    const end = path[path.length - 1];
    const meet = joinAt(end[0], end[1], start, ok);
    if (!meet) return null;
    if (distance(end, meet) > 0.01) path.push(meet);
    else path[path.length - 1] = meet;
    path.reverse();
    const smoothed = smooth(path, passable);
    const line = shape(smoothed);
    if (!lineClear(line, ok)) return null;
    // Bending the road round a reserve must not slant it over a cliff's face: it is routed round the reserve instead.
    if (metresOnFace(line, ground) > metresOnFace(smoothed, ground) + 1) return null;
    const out = joined(line);
    return out.length > 1 ? out : null;
  }

  /** Where the ray from `start` leaves the sheet. */
  function exitOf(start: Point, bearing: number): Point {
    const [dx, dy] = direction(bearing);
    const tx = dx > 0 ? (bounds.x1 - start[0]) / dx : dx < 0 ? (bounds.x0 - start[0]) / dx : Infinity;
    const ty = dy > 0 ? (bounds.y1 - start[1]) / dy : dy < 0 ? (bounds.y0 - start[1]) / dy : Infinity;
    const t = Math.min(tx, ty);
    return [
      Math.max(bounds.x0, Math.min(bounds.x1, start[0] + dx * t)),
      Math.max(bounds.y0, Math.min(bounds.y1, start[1] + dy * t)),
    ];
  }

  /** The nearest point along the sheet's edge that is dry and on the same bank as `start`. */
  function nearBank(exit: Point, start: Point): Point {
    const side = ground.side(start[0], start[1]);
    const ok = clearFor(start);
    const width = bounds.x1 - bounds.x0;
    const height = bounds.y1 - bounds.y0;
    const around = 2 * (width + height);
    // Distance round the edge, clockwise from the north-west corner.
    const at =
      exit[1] <= bounds.y0
        ? exit[0] - bounds.x0
        : exit[0] >= bounds.x1
          ? width + exit[1] - bounds.y0
          : exit[1] >= bounds.y1
            ? width + height + bounds.x1 - exit[0]
            : 2 * width + height + bounds.y1 - exit[1];
    const pointAt = (d: number): Point => {
      const e = ((d % around) + around) % around;
      if (e <= width) return [bounds.x0 + e, bounds.y0];
      if (e <= width + height) return [bounds.x1, bounds.y0 + e - width];
      if (e <= 2 * width + height) return [bounds.x1 - (e - width - height), bounds.y1];
      return [bounds.x0, bounds.y1 - (e - 2 * width - height)];
    };
    const good = (p: Point) => ground.side(p[0], p[1]) === side && ok(p[0], p[1]);
    if (good(exit)) return exit;
    for (let offset = ROAD_STEP; offset <= around / 2; offset += ROAD_STEP) {
      for (const sign of [1, -1]) {
        const p = pointAt(at + sign * offset);
        if (good(p)) return p;
      }
    }
    return exit;
  }

  function spoke(id: string, start: Point, from: Point, stem: string | null): Point[] | null {
    const line = inward(from, start);
    if (line) add(id, id, "arterial", line, stem);
    else notes.push({ kind: "road-dropped", ref: id });
    return line;
  }

  const [centre, side] = [frame.centre, frame.side];
  const siteRoads = recipe.site?.roads;
  if (siteRoads) {
    for (const road of [...siteRoads].sort((a, b) => a.bearing - b.bearing)) {
      const [dx, dy] = direction(road.bearing);
      const id = idAt("art-site", dx * 1000, dy * 1000);
      const stem = road.name === undefined ? null : road.name;
      const exit = exitOf(centre, road.bearing);
      // A road from the far bank comes over the bridge; without one it has to come in on this bank.
      if (farStart && ground.side(exit[0], exit[1]) !== side) spoke(id, farStart, exit, stem);
      else spoke(id, centre, nearBank(exit, centre), stem);
    }
  } else {
    const jitter = (k: number) => (rand01(seed, SPOKE, k, 0) - 0.5) * 0.5;
    const toward = (start: Point, bearing: number, salt: number, stem: string | null) =>
      spoke(`art-spoke${salt}`, start, nearBank(exitOf(start, bearing), start), stem);
    const up = angleOf(frame.nrm[0], frame.nrm[1]);
    if (farStart) {
      const along = angleOf(frame.tan[0], frame.tan[1]);
      const turn = -frame.nrm[0] * frame.tan[1] + frame.nrm[1] * frame.tan[0] > 0 ? 1 : -1;
      const beyond = up + Math.PI;
      toward(farStart, beyond + jitter(1) * 0.6, 1, null);
      const fork = rand01(seed, SPOKE, 0, 1) < 0.5 ? 1 : -1;
      toward(farStart, beyond + fork * (0.75 + jitter(2) * 0.4), 2, null);
      toward(centre, along + 0.28 * turn + jitter(3) * 0.5, 3, null);
      toward(centre, along + Math.PI - 0.28 * turn + jitter(4) * 0.5, 4, null);
      toward(centre, up + jitter(5), 5, "High");
    } else {
      const first = rand01(seed, SPOKE, 0, 2) * 2 * Math.PI;
      for (let i = 0; i < 5; i++) {
        toward(centre, first + (i * 2 * Math.PI) / 5 + jitter(i + 6) * 0.8, i + 6, i === 0 ? "High" : null);
      }
    }
  }

  const gates = recipe.pins.filter((p) => p.kind === "gate").sort((a, b) => a.x - b.x || a.y - b.y);
  for (const pin of gates) {
    const at: Point = [pin.x, pin.y];
    const inner = idAt("art-gate", pin.x, pin.y);
    const start = farStart && ground.side(pin.x, pin.y) !== side ? farStart : centre;
    const line = inward(at, start);
    if (!line) {
      notes.push({ kind: "road-dropped", ref: pin.id });
      continue;
    }
    add(inner, inner, "arterial", line, null);
    // Outward from the pin, unless the inner leg was cut short of it.
    if (distance(line[line.length - 1], at) > 0.01) continue;
    const exit = nearBank(exitOf(at, angleOf(pin.x - centre[0], pin.y - centre[1])), at);
    const ok = clearFor(at);
    const path = routeOnGround({ ground, from: exit, to: at, lod: LOD, blocked: blockedFrom(at), extraCost: wander });
    if (!path) {
      notes.push({ kind: "road-dropped", ref: pin.id });
      continue;
    }
    const outer = joined(smooth(path, ok)).reverse();
    if (outer.length > 1) add(idAt("art-gate-out", pin.x, pin.y), inner, "arterial", outer, null);
  }

  // A locked block the town does not reach stays where it was, so a great road comes to it (generate.ts): over the bridge from the far bank, else
  // from the centre. A block the old streets already stand beside needs none, and nor does the old core.
  for (const lock of ctx.sited ?? []) {
    if (lockBorn(lock) === null || lock.ring.length === 0) continue;
    const middle = ringCentroid(lock.ring);
    const start = farStart && ground.side(middle[0], middle[1]) !== side ? farStart : centre;
    const door = lockDoor(lock, start, middle);
    if (frame.sBase(door[0], door[1]) < LOCK_CORE) continue;
    if (roads.some((road) => nearestOnPolyline(road.points, door[0], door[1]).distance < LOCK_NEAR)) continue;
    const id = idAt(LOCK_ROAD, door[0], door[1]);
    const line = inward(door, start);
    if (line) add(id, id, "arterial", line, null);
    else notes.push({ kind: "road-dropped", ref: lock.id });
  }

  return { roads, bridges, notes };
}
