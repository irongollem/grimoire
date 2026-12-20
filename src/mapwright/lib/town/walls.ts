/*
 * The town walls (#1456). The two inner rings follow the edge the town had at a fixed raw time, so they never
 * depend on how fortified the town is: that only says whether a ring exists and when it is built. The outer ring
 * goes round the ground the town has built on by the time it is raised. A wall keeps off water,
 * off cleared ground and round landmarks, and comes to a gate the DM pinned. Gates are cut later, where roads
 * turned out to cross.
 */
import { randRange, stage } from "@/mapwright/lib/hash";
import {
  nearestOnPolyline,
  nearestOnSegment,
  resample,
} from "@/mapwright/lib/polyline";
import { isDrawnCorridor, thinnedTowers } from "@/mapwright/lib/town/drawnWalls";
import { segmentHit } from "@/mapwright/lib/town/geom";
import {
  bandOf,
  quantise,
  rawToRadius,
  SOULS_PER_DWELLING,
  soulsAtBorn,
  type Tuning,
  WALL_RINGS,
} from "@/mapwright/lib/town/params";
import type {
  Corridor,
  Frame,
  GatedWall,
  Ground,
  RawRoad,
  Reserve,
  Settlement,
} from "@/mapwright/lib/town/stageTypes";
import { angleOf, direction } from "@/mapwright/lib/trig";
import type { Gate, TownNote } from "@/mapwright/public/town";
import type { Pin, Point, Seed } from "@/mapwright/public/types";

const JITTER = stage("town.wallJitter");

const RAYS = 96;
/** A wall stands this far outside the edge, and this far from water. */
const OUTSET = 12;
const WATER_MARGIN = 5;
/** A run that ends at water is carried on to within this many metres of it. */
const BANK_MARGIN = 2;
/** The brush's "clear" strength above which ground is kept free of wall. */
const CLEARED = 0.5;
/** Runs no longer than this many points are not worth a wall. */
const SHORTEST_DROPPED = 4;
const MERGE_GATES = 12;
const TOWER_CLEAR = 16;
/** A pin this near a ring takes it; farther, it takes the ring of its era, up to this many reaches off. */
const PIN_REACH = 120;
const ERA_REACH = 3 * PIN_REACH;
/** A wall keeps this far off a landmark's ground, and a detour bulges this much past it. */
const KEEP_ROOM = 4;
const DETOUR_ROOM = 2;
const DETOUR_PASSES = 4;
/** The outer ring is drawn round a grid of this many metres, with gaps up to about three cells closed. */
const CELL = 20;
const WALK = 10;
/** A ray stops at the first stretch of unbuilt ground longer than this: what bounds the empty land inside. */
const OPEN_GAP = 70;
const MARGIN = 30;
/**
 * In hill country, the least the outer ring stands off the one inside it: room for a street and a row of houses,
 * with what the jitter of both rings can take back. Hill roads pull the town into lobes, and between two lobes the
 * outer ring would otherwise run a few metres outside the inner one, which reads as a double wall.
 */
const RING_APART = 70;
/** The most one ray may reach past its neighbour: a wall does not run out along a single finger of houses. */
const RAY_STEP = 120;
/** The outer ring never holds more than this share of what the ground can ever take. */
const MOST_INSIDE = 0.85;
/** Past the last raw time the settlement builds at. */
const LAST_RAW = 2;

function distance(a: Point, b: Point): number {
  return Math.sqrt(
    (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]),
  );
}

/** The closed outline at raw time `raw`, one point per ray. */
function outline(frame: Frame, raw: number, spread: number): Point[] {
  const [cx, cy] = frame.centre;
  const reach = rawToRadius(raw, spread) * 1.5;
  const points: Point[] = [];
  for (let i = 0; i < RAYS; i++) {
    const [c, s] = direction((i / RAYS) * 2 * Math.PI);
    let low = 20;
    let high = reach;
    for (let k = 0; k < 12; k++) {
      const middle = (low + high) / 2;
      if (frame.sBase(cx + c * middle, cy + s * middle) < raw) low = middle;
      else high = middle;
    }
    points.push([cx + c * (low + OUTSET), cy + s * (low + OUTSET)]);
  }
  return smoothed(points);
}

/**
 * The raw time of the edge the outer ring goes round when it is raised at `born`: when the ground reached holds
 * the dwellings of the town at that moment.
 */
export function outerRingRaw(settlement: Settlement, born: number): number {
  const wanted = Math.min(
    soulsAtBorn(born) / SOULS_PER_DWELLING,
    MOST_INSIDE * settlement.dwellingsBy(LAST_RAW),
  );
  let low = 0;
  let high = LAST_RAW;
  for (let k = 0; k < 30; k++) {
    const middle = (low + high) / 2;
    if (settlement.dwellingsBy(middle) < wanted) low = middle;
    else high = middle;
  }
  return high;
}

/** The ground built on by raw time `edge`: one piece round the centre, small gaps closed. */
function builtGround(
  ground: Ground,
  frame: Frame,
  settlement: Settlement,
  keepOut: readonly Reserve[],
  edge: number,
): (x: number, y: number) => boolean {
  const { x0, y0, x1, y1 } = ground.bounds;
  const cols = Math.floor((x1 - x0) / CELL) + 1;
  const rows = Math.floor((y1 - y0) / CELL) + 1;
  const ownBank = (x: number, y: number) =>
    ground.waterGap(x, y) > 0 &&
    (!ground.mainCourse || ground.side(x, y) === frame.side);
  const built = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = x0 + c * CELL;
      const y = y0 + r * CELL;
      if (settlement.raw(x, y) > edge || !ownBank(x, y)) continue;
      // A landmark's own ground is part of the town it stands in, not open country.
      const landmark = () => keepOut.some((d) => distance([x, y], [d.x, d.y]) < d.r);
      built[r * cols + c] = settlement.canBuild(x, y) || landmark() ? 1 : 0;
    }
  }

  /** 1 where any (`all` false) or every (`all` true) cell of the 3 by 3 round it is set. */
  const sweep = (from: Uint8Array, all: boolean) => {
    const out = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let held = all;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const i = r + dr;
            const j = c + dc;
            if (i < 0 || i >= rows || j < 0 || j >= cols) continue;
            const set = from[i * cols + j] === 1;
            held = all ? held && set : held || set;
          }
        }
        out[r * cols + c] = held ? 1 : 0;
      }
    }
    return out;
  };
  const closed = sweep(sweep(built, false), true);

  // The piece that holds the centre, or the one nearest it where the centre itself is open ground.
  const [cx, cy] = frame.centre;
  let start = -1;
  let nearest = Infinity;
  closed.forEach((set, at) => {
    if (!set) return;
    const d = distance([x0 + (at % cols) * CELL, y0 + Math.floor(at / cols) * CELL], [cx, cy]);
    if (d < nearest) {
      nearest = d;
      start = at;
    }
  });
  const town = new Uint8Array(cols * rows);
  const queue = start < 0 ? [] : [start];
  if (start >= 0) town[start] = 1;
  for (let head = 0; head < queue.length; head++) {
    const r = Math.floor(queue[head] / cols);
    const c = queue[head] % cols;
    for (let i = Math.max(0, r - 1); i <= Math.min(rows - 1, r + 1); i++) {
      for (let j = Math.max(0, c - 1); j <= Math.min(cols - 1, c + 1); j++) {
        const at = i * cols + j;
        if (town[at] || !closed[at]) continue;
        town[at] = 1;
        queue.push(at);
      }
    }
  }
  return (x, y) => {
    const c = Math.round((x - x0) / CELL);
    const r = Math.round((y - y0) / CELL);
    return c >= 0 && c < cols && r >= 0 && r < rows && town[r * cols + c] === 1;
  };
}

/**
 * The outer ring's outline, one point per ray: out from the centre as far as the built ground goes without a
 * long break, a little beyond it, and never inside the ring before it.
 */
function builtOutline(
  ground: Ground,
  frame: Frame,
  inTown: (x: number, y: number) => boolean,
  inner: readonly Point[] | null,
): Point[] {
  const [cx, cy] = frame.centre;
  const { x0, y0, x1, y1 } = ground.bounds;
  const rays = Array.from({ length: RAYS }, (_, i) => {
    const [c, s] = direction((i / RAYS) * 2 * Math.PI);
    let last = 0;
    // A ray the water ends says nothing about how far the town goes beside it.
    let wet = false;
    for (let d = 0; d - last <= OPEN_GAP; d += WALK) {
      const x = cx + c * d;
      const y = cy + s * d;
      if (x < x0 || x > x1 || y < y0 || y > y1) break;
      if (ground.waterGap(x, y) <= 0 || (ground.mainCourse && ground.side(x, y) !== frame.side)) wet = true;
      if (inTown(x, y)) {
        last = d;
        wet = false;
      }
    }
    return { c, s, wet, reach: last };
  });
  const reach = rays.map((r) => r.reach);
  // Twice round each way carries a limit all the way past the seam.
  for (const step of [1, -1]) {
    for (let k = 0; k < 2 * RAYS; k++) {
      const i = (((k * step) % RAYS) + RAYS) % RAYS;
      const from = (i - step + RAYS) % RAYS;
      if (!rays[from].wet) reach[i] = Math.min(reach[i], reach[from] + RAY_STEP);
    }
  }
  // Toward water the outline is carried on past it, as far as the dry rays beside it go: the wall is then cut at
  // the bank instead of being drawn in toward the centre.
  const beside = (i: number, step: number) => {
    for (let k = 1; k < RAYS; k++) {
      const j = (((i + k * step) % RAYS) + RAYS) % RAYS;
      if (!rays[j].wet) return reach[j];
    }
    return 0;
  };
  const traced = smoothed(
    rays.map(({ c, s, wet }, i): Point => {
      const before = inner ? distance(inner[i], frame.centre) : 0;
      const built = wet ? Math.max(reach[i], beside(i, 1), beside(i, -1)) : reach[i];
      const d = Math.max(built, before) + MARGIN;
      return [cx + c * d, cy + s * d];
    }),
  );
  return inner && ground.hilly ? heldOff(traced, inner, rays) : traced;
}

/** Each vertex of an outline drawn out along its ray until it stands `RING_APART` from the ring inside. */
function heldOff(points: readonly Point[], inner: readonly Point[], rays: readonly { c: number; s: number }[]): Point[] {
  return points.map((point, i): Point => {
    let p = point;
    // A ray that leaves the inner ring aslant gains less than it travels, so it is asked again.
    for (let pass = 0; pass < 6; pass++) {
      const short = RING_APART - nearestOnOutline(inner, p).distance;
      if (short <= 0) break;
      p = [p[0] + rays[i].c * (short + 1), p[1] + rays[i].s * (short + 1)];
    }
    return p;
  });
}

function smoothed(outlinePoints: Point[]): Point[] {
  let points = outlinePoints;
  for (let pass = 0; pass < 3; pass++) {
    points = points.map((q, i): Point => {
      const p = points[(i + RAYS - 1) % RAYS];
      const r = points[(i + 1) % RAYS];
      return [(p[0] + 2 * q[0] + r[0]) / 4, (p[1] + 2 * q[1] + r[1]) / 4];
    });
  }
  return points;
}

/** The point of a closed outline nearest to `at`. */
function nearestOnOutline(
  points: readonly Point[],
  at: Point,
): { foot: Point; distance: number } {
  let best = { foot: points[0], distance: Infinity };
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const hit = nearestOnSegment(a, b, at[0], at[1]);
    if (hit.distance < best.distance)
      best = {
        foot: [a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t],
        distance: hit.distance,
      };
  }
  return best;
}

/** The outline drawn out to pass through `to`: the vertices round the nearest point follow it, less the farther they are. */
function bend(points: readonly Point[], foot: Point, to: Point): Point[] {
  const shift: Point = [to[0] - foot[0], to[1] - foot[1]];
  const span = Math.max(distance(to, foot), 100);
  return points.map((p): Point => {
    const w = Math.max(0, 1 - distance(p, foot) / span);
    const k = w * w * (3 - 2 * w);
    return [p[0] + shift[0] * k, p[1] + shift[1] * k];
  });
}

/**
 * The stretches of a closed outline that can be walled; a whole one repeats its first point. A stretch that
 * stops at something it cannot cross is carried on toward it while `reaches` still holds, so a wall meets the
 * water instead of stopping a long way short.
 */
function runsOf(
  points: Point[],
  stands: (p: Point) => boolean,
  reaches: (p: Point) => boolean,
): Point[][] {
  const ok = points.map(stands);
  const gap = ok.indexOf(false);
  if (gap < 0) return [[...points, points[0]]];
  const runs: Point[][] = [];
  let run: Point[] = [];
  let before: Point = points[gap];
  // Starting just after a break, so a run over the first ray is not cut in two.
  for (let k = 1; k <= points.length; k++) {
    const i = (gap + k) % points.length;
    if (ok[i]) {
      if (run.length === 0)
        before = points[(i + points.length - 1) % points.length];
      run.push(points[i]);
      continue;
    }
    if (run.length > SHORTEST_DROPPED) {
      runs.push([
        ...carryOn(before, run[0], reaches),
        ...run,
        ...carryOn(points[i], run[run.length - 1], reaches),
      ]);
    }
    run = [];
  }
  return runs;
}

/** The point at which the way from `from` (dry) toward `blocked` gives out, as one extra end of a run; none if it is no gain. */
function carryOn(
  blocked: Point,
  from: Point,
  reaches: (p: Point) => boolean,
): Point[] {
  let low = 0;
  let high = 1;
  for (let k = 0; k < 10; k++) {
    const middle = (low + high) / 2;
    const p: Point = [
      from[0] + (blocked[0] - from[0]) * middle,
      from[1] + (blocked[1] - from[1]) * middle,
    ];
    if (reaches(p)) low = middle;
    else high = middle;
  }
  const end: Point = [
    from[0] + (blocked[0] - from[0]) * low,
    from[1] + (blocked[1] - from[1]) * low,
  ];
  return distance(end, from) > 0.5 ? [end] : [];
}

/** The wall's kind: timber and a ditch while the town is still a village, stone from town size. */
function kindAt(born: number): "palisade" | "stone" {
  const band = bandOf(soulsAtBorn(born));
  return band === "hamlet" || band === "village" ? "palisade" : "stone";
}

/** Keeps the ground a wall may not cross: landmarks and locked things, each a disc. */
function pushedOut(p: Point, discs: readonly Reserve[]): Point {
  let q = p;
  for (const d of discs) {
    const room = d.r + KEEP_ROOM;
    const dx = q[0] - d.x;
    const dy = q[1] - d.y;
    const away = Math.sqrt(dx * dx + dy * dy);
    if (away >= room) continue;
    q =
      away > 1e-6
        ? [d.x + (dx / away) * room, d.y + (dy / away) * room]
        : [d.x + room, d.y];
  }
  return q;
}

/** Cuts a sequence with gaps in it into its pieces; a closed run broken somewhere is joined across its seam. */
function piecesOf(seq: (Point | null)[], closed: boolean): Point[][] {
  const pieces: Point[][] = [];
  let piece: Point[] = [];
  for (const p of seq) {
    if (p) piece.push(p);
    else {
      pieces.push(piece);
      piece = [];
    }
  }
  pieces.push(piece);
  if (pieces.length === 1) return closed ? [pieces[0]] : pieces;
  const last = pieces.pop();
  if (closed && last && last.length > 0 && pieces[0].length > 0)
    pieces[0] = [...last, ...pieces[0].slice(1)];
  else if (last) pieces.push(last);
  return pieces.filter((p) => p.length > 2);
}

/**
 * The wall run round every disc that stands in its way, and cut where there is no way round (water on both
 * sides). A run nothing stands in is returned as it was.
 */
function roundDiscs(
  run: Point[],
  discs: readonly Reserve[],
  fits: (p: Point) => boolean,
  centre: Point,
): Point[][] {
  if (discs.length === 0) return [run];
  const closed = run.length > 1 && distance(run[0], run[run.length - 1]) === 0;
  let seq: (Point | null)[] = run.map((p) => {
    const q = pushedOut(p, discs);
    if (q === p) return p;
    return fits(q) ? q : null;
  });
  for (let pass = 0; pass < DETOUR_PASSES; pass++) {
    let changed = false;
    const next: (Point | null)[] = [];
    seq.forEach((b, i) => {
      const a = i > 0 ? seq[i - 1] : null;
      if (a && b) {
        const length = distance(a, b);
        let blocker: { d: Reserve; foot: Point; away: number } | null = null;
        for (const d of discs) {
          const hit = nearestOnSegment(a, b, d.x, d.y);
          if (hit.distance >= d.r + KEEP_ROOM) continue;
          if (!blocker || hit.distance < blocker.away) {
            blocker = {
              d,
              foot: [
                a[0] + (b[0] - a[0]) * hit.t,
                a[1] + (b[1] - a[1]) * hit.t,
              ],
              away: hit.distance,
            };
          }
        }
        if (blocker && length > 0) {
          const { d, foot, away } = blocker;
          const u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
          const room = d.r + KEEP_ROOM + DETOUR_ROOM;
          // Round the side the wall already passes on; straight through the middle, the side away from the town.
          let n: Point =
            away > 1e-6
              ? [(foot[0] - d.x) / away, (foot[1] - d.y) / away]
              : [-u[1], u[0]];
          if (
            away <= 1e-6 &&
            n[0] * (d.x - centre[0]) + n[1] * (d.y - centre[1]) < 0
          )
            n = [-n[0], -n[1]];
          const along = (p: Point) =>
            (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1];
          changed = true;
          const side = [1, -1].find((k) =>
            fits([d.x + n[0] * room * k, d.y + n[1] * room * k]),
          );
          if (side === undefined) next.push(null);
          else {
            const q: Point = [
              d.x + n[0] * room * side,
              d.y + n[1] * room * side,
            ];
            const reach = room * 0.9;
            const around: Point[] = [
              [q[0] - u[0] * reach, q[1] - u[1] * reach],
              q,
              [q[0] + u[0] * reach, q[1] + u[1] * reach],
            ];
            next.push(
              ...around.filter(
                (p, k) =>
                  along(p) > 1 &&
                  along(p) < length - 1 &&
                  (k === 0 || along(p) > along(around[k - 1])),
              ),
            );
          }
        }
      }
      next.push(b);
    });
    seq = next;
    if (!changed) break;
  }
  return piecesOf(seq, closed);
}

export interface WallInput {
  seed: Seed;
  tuning: Tuning;
  ground: Ground;
  frame: Frame;
  /** Where the town has built: the outer ring follows it. */
  settlement: Settlement;
  /** Ground the wall runs round: landmark claims and locked things. */
  keepOut?: readonly Reserve[];
  /** Gate pins: each is a constraint the wall comes to. */
  pins?: readonly Pin[];
}

export function contourWalls(input: WallInput): Corridor[] {
  const { seed, tuning, ground, frame, settlement } = input;
  const keepOut = input.keepOut ?? [];
  const [cx, cy] = frame.centre;
  const { x0, y0, x1, y1 } = ground.bounds;

  const dry =
    (margin: number) =>
    ([x, y]: Point) =>
      x >= x0 &&
      x <= x1 &&
      y >= y0 &&
      y <= y1 &&
      ground.waterGap(x, y) >= margin &&
      ground.clear(x, y) <= CLEARED &&
      (!ground.mainCourse || ground.side(x, y) === frame.side);
  const stands = dry(WATER_MARGIN);
  const bank = dry(BANK_MARGIN);
  // A run carried on to the water stops short of any landmark on the way.
  const reaches = (p: Point) => bank(p) && pushedOut(p, keepOut) === p;

  const rings: { ring: number; raw: number; spacing: number; born: number; edge: Point[] }[] = [];
  WALL_RINGS.forEach(({ raw: fixed, spacing }, ring) => {
    const born = tuning.wallBorn[ring];
    if (born === null) return;
    const isOuter = ring === WALL_RINGS.length - 1;
    const raw = isOuter ? outerRingRaw(settlement, born) : fixed;
    const edge = isOuter
      ? builtOutline(ground, frame, builtGround(ground, frame, settlement, keepOut, raw), rings.at(-1)?.edge ?? null)
      : outline(frame, raw, tuning.spread);
    rings.push({ ring, raw, spacing, born, edge });
  });

  // Each gate pin goes to the ring it is near, else to the ring of its era, and the ring is bent to pass through it.
  const pinsOf = new Map<number, Pin[]>();
  const pins = [...(input.pins ?? [])]
    .filter((p) => p.kind === "gate")
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const pin of pins) {
    const at: Point = [pin.x, pin.y];
    if (rings.length === 0 || !stands(at) || pushedOut(at, keepOut) !== at)
      continue;
    const found = rings.map((r) => ({ r, hit: nearestOnOutline(r.edge, at) }));
    let pick = found
      .filter((f) => f.hit.distance <= PIN_REACH)
      .sort(
        (a, b) => a.hit.distance - b.hit.distance || a.r.ring - b.r.ring,
      )[0];
    if (!pick) {
      const era = frame.sBase(pin.x, pin.y);
      pick = found.find((f) => f.r.raw >= era) ?? found[found.length - 1];
      if (pick.hit.distance > ERA_REACH) continue;
    }
    pinsOf.set(pick.r.ring, [...(pinsOf.get(pick.r.ring) ?? []), pin]);
    pick.r.edge = bend(pick.r.edge, pick.hit.foot, at);
  }

  const corridors: Corridor[] = [];
  for (const { ring, spacing, born, edge } of rings) {
    const runs = runsOf(edge, stands, reaches)
      .map((run) => {
        const spaced = resample(run, spacing);
        const jittered = spaced.flatMap((p, i): Point[] => {
          if (i === 0 || i === spaced.length - 1) return [p];
          // A chord between two dry points can still clip water.
          if (!stands(p)) return [];
          const length = distance(p, frame.centre);
          const by =
            length > 0
              ? randRange(
                  seed,
                  JITTER,
                  quantise(p[0]),
                  quantise(p[1]),
                  -8,
                  8,
                  ring,
                ) / length
              : 0;
          const moved: Point = [
            p[0] + (p[0] - cx) * by,
            p[1] + (p[1] - cy) * by,
          ];
          return [stands(moved) ? moved : p];
        });
        return roundDiscs(jittered, keepOut, reaches, frame.centre);
      })
      .flat();
    const gatePins: { pin: string; at: Point }[] = [];
    for (const pin of pinsOf.get(ring) ?? []) {
      const at: Point = [pin.x, pin.y];
      let best = { run: -1, segment: 0, distance: Infinity };
      runs.forEach((run, r) => {
        const hit = nearestOnPolyline(run, pin.x, pin.y);
        if (hit.distance < best.distance)
          best = { run: r, segment: hit.segment, distance: hit.distance };
      });
      if (best.run < 0 || best.distance > spacing) continue;
      const run = runs[best.run];
      // The vertices the pin crowds give way to it; the run's own ends and closing point stay.
      const placed: Point[] = [];
      run.forEach((p, i) => {
        if (i === 0 || i === run.length - 1 || distance(p, at) >= spacing * 0.4)
          placed.push(p);
        if (i === best.segment) placed.push(at);
      });
      runs[best.run] = placed;
      gatePins.push({ pin: pin.id, at });
    }
    corridors.push({ ring, born, runs, gatePins });
  }
  return corridors;
}

/** Each segment of the runs. */
function segmentsOf(runs: readonly Point[][]): [Point, Point][] {
  return runs.flatMap((run) =>
    run.slice(1).map((b, i): [Point, Point] => [run[i], b]),
  );
}

function wallAngle(a: Point, b: Point): number {
  return angleOf(b[0] - a[0], b[1] - a[1]);
}

function byPlace(a: Gate, b: Gate): number {
  return (
    a.at[0] - b.at[0] ||
    a.at[1] - b.at[1] ||
    (a.road < b.road ? -1 : a.road > b.road ? 1 : 0)
  );
}

/** Where a road meets the wall, one gate for each place. */
function crossings(corridor: Corridor, roads: readonly RawRoad[]): Gate[] {
  const walls = segmentsOf(corridor.runs);
  const found: Gate[] = [];
  for (const road of roads) {
    for (const [p, q] of segmentsOf([road.points])) {
      for (const [a, b] of walls) {
        const t = segmentHit(p, q, a, b);
        if (t === null) continue;
        const at: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        found.push({ at, angle: wallAngle(a, b), road: road.id, pin: null });
      }
    }
  }
  return found.sort(byPlace);
}

/** The gate at a pin the wall was bent to: on the wall, at the pin, on the road nearest it. */
function pinnedGate(
  corridor: Corridor,
  pin: string,
  at: Point,
  roads: readonly RawRoad[],
): Gate {
  let angle = 0;
  let nearest = Infinity;
  for (const [a, b] of segmentsOf(corridor.runs)) {
    const hit = nearestOnSegment(a, b, at[0], at[1]);
    if (hit.distance < nearest) {
      nearest = hit.distance;
      angle = wallAngle(a, b);
    }
  }
  let road = "";
  let roadDistance = Infinity;
  // In id order, so the first of two equally near roads is always the same one.
  for (const r of roads) {
    const away = nearestOnPolyline(r.points, at[0], at[1]).distance;
    if (away < roadDistance) {
      roadDistance = away;
      road = r.id;
    }
  }
  return { at, angle, road, pin };
}

export function gateWalls(input: {
  corridors: readonly Corridor[];
  roads: readonly RawRoad[];
  pins: readonly Pin[];
}): { walls: GatedWall[]; notes: TownNote[] } {
  const { corridors, roads, pins } = input;
  const byId = (a: { id: string }, b: { id: string }) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  // A bridge crosses the water, not the wall; every other road that crosses a wall gets its gate.
  const passable = roads.filter((r) => r.kind !== "bridge").sort(byId);

  const walls = corridors.map((corridor): GatedWall => {
    const gates: Gate[] = [];
    for (const gate of crossings(corridor, passable)) {
      if (gates.every((g) => distance(g.at, gate.at) >= MERGE_GATES))
        gates.push(gate);
    }
    for (const { pin, at } of corridor.gatePins ?? []) {
      const gate = pinnedGate(corridor, pin, at, passable);
      // The pin is where the gate is: a road's own crossing beside it gives way.
      for (let i = gates.length - 1; i >= 0; i--)
        if (distance(gates[i].at, at) < MERGE_GATES) gates.splice(i, 1);
      gates.push(gate);
    }
    gates.sort(byPlace);
    // The DM's wall is the DM's: its own material, and its towers thinned from the vertices they drew.
    const drawn = isDrawnCorridor(corridor) ? corridor : null;
    const towers = (drawn ? [thinnedTowers(corridor.runs)] : corridor.runs).flatMap((run) => {
      if (drawn) return run.filter((v) => gates.every((g) => distance(g.at, v) > TOWER_CLEAR));
      const closed =
        run.length > 1 && distance(run[0], run[run.length - 1]) === 0;
      return (closed ? run.slice(0, -1) : run).filter((v) =>
        gates.every((g) => distance(g.at, v) > TOWER_CLEAR),
      );
    });
    return {
      ring: corridor.ring,
      born: corridor.born,
      kind: drawn ? drawn.kind : kindAt(corridor.born),
      runs: corridor.runs,
      gates,
      towers,
      ...(drawn ? { drawnId: drawn.drawnId, ...(drawn.follows !== null ? { follows: drawn.follows } : {}) } : {}),
    };
  });

  const met = new Set(
    corridors.flatMap((c) => (c.gatePins ?? []).map((g) => g.pin)),
  );
  const notes = pins
    .filter((p) => p.kind === "gate" && !met.has(p.id))
    .sort(byId)
    .map((p): TownNote => ({ kind: "gate-unmet", ref: p.id }));
  return { walls, notes };
}
