/*
 * The walls the DM drew (#1456). A drawn wall stands where it is drawn and replaces the generated ring there, and
 * nothing else of the ring moves: the stretch it spans is cut out of the ring at the points nearest its ends and the
 * rest of the ring keeps every point it had.
 *
 * - A closed wall is the DM's version of one whole circuit (the maintainer's ruling, 18 Dec 2026), and takes the
 *   place of the generated ring it follows WHOLE: no point of that ring stays standing, however far from the old line
 *   the DM drew (one wall, never two side by side). This is a written exception to the locality rule above: the
 *   ring it follows is the one that runs nearest it on average (the least mean distance from the ring's points to the
 *   wall, within FOLLOW_NEAR; rings lie 250 m or more apart, so the nearest is unambiguous at that reach). It takes
 *   that ring's number, so the belts and the frame go on reading it, and every other ring is untouched. A closed wall
 *   that follows no ring is added as a circuit of its own.
 * - An open wall whose two ends both lie within ENDS_NEAR of one run of a ring replaces the stretch between them.
 *   It is a wall of its own (ring DRAWN_RING_BASE + its place in the list) so it keeps its own material, and it
 *   follows the date the ring it stands in is given.
 * - Any other wall stands alone, from the founding.
 * A drawn wall is laid as given: it is not rounded round landmarks or kept off water. Its gates are cut where roads
 * cross it, by gateWalls, the same as for a generated one.
 */
import { arcLengths, nearestOnPolyline, resample } from "@/mapwright/lib/polyline";
import { WALL_RINGS } from "@/mapwright/lib/town/params";
import type { Corridor } from "@/mapwright/lib/town/stageTypes";
import type { Wall } from "@/mapwright/public/town";
import type { DrawnWall, Point } from "@/mapwright/public/types";

/** An open wall replaces a stretch of a ring only when both its ends are this near the ring. */
export const ENDS_NEAR = 120;
/** A closed wall follows (and replaces whole) the nearest ring whose points are on average this near it. */
export const FOLLOW_NEAR = 350;
/** The most a drawn wall's effect on the generated ring reaches from the drawn line: the cut points lie this near an end. */
export const WALL_REACH = ENDS_NEAR + 30;
/** Rings from here are drawn walls that stand beside the generated ones. */
export const DRAWN_RING_BASE = WALL_RINGS.length;
/** A drawn wall's towers stand at least this far apart. */
export const TOWER_SPACING = 40;

/** A wall corridor the DM drew. `follows` is the generated ring whose date it takes, when it stands in one. */
export interface DrawnCorridor extends Corridor {
  kind: Wall["kind"];
  drawnId: string;
  follows: number | null;
}

export const isDrawnCorridor = (corridor: Corridor): corridor is DrawnCorridor => (corridor as Partial<DrawnCorridor>).drawnId !== undefined;

const distance = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];

/** A run with a place along it: a point of it, how far from its start. */
interface Place {
  s: number;
  at: Point;
}

function placeOn(run: readonly Point[], along: readonly number[], p: Point): Place {
  const hit = nearestOnPolyline(run, p[0], p[1]);
  const a = run[hit.segment];
  const b = run[hit.segment + 1] ?? a;
  return { s: along[hit.segment] + (along[hit.segment + 1] - along[hit.segment]) * hit.t, at: [a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t] };
}

/** The piece of a run from distance `from` to `to` along it (from <= to), both ends exact. */
function between(run: readonly Point[], along: readonly number[], from: Place, to: Place): Point[] {
  const inside = run.filter((_, i) => along[i] > from.s && along[i] < to.s);
  return [from.at, ...inside, to.at];
}

const length = (piece: readonly Point[]) => (piece.length < 2 ? 0 : arcLengths(piece)[piece.length - 1]);
/** Pieces that go nowhere are not walls. */
const goes = (piece: Point[]) => piece.length > 1 && length(piece) > 0;

/** How near, on average, a piece runs to a line. */
function meanAway(piece: readonly Point[], line: readonly Point[]): number {
  const samples = resample(piece, 30);
  return samples.reduce((sum, [x, y]) => sum + nearestOnPolyline(line, x, y).distance, 0) / samples.length;
}

interface Cut {
  /** What is left of the run: one piece when it was whole, up to two when it was open. */
  kept: Point[][];
  /** The stretch of the run that goes: it is the drawn wall's to replace only while it stays near it. */
  removed: Point[];
  /** Where the drawn wall meets the ring at its two ends, in the drawn wall's order. */
  from: Point;
  to: Point;
}

/** The run with the stretch between the two ends of `line` cut out, or null when they are one spot. */
function cutRun(run: readonly Point[], line: readonly Point[]): Cut | null {
  const along = arcLengths(run);
  const total = along[along.length - 1];
  const a = placeOn(run, along, line[0]);
  const b = placeOn(run, along, line[line.length - 1]);
  if (a.s === b.s) return null;
  const [lo, hi] = a.s < b.s ? [a, b] : [b, a];
  const start: Place = { s: 0, at: run[0] };
  const end: Place = { s: total, at: run[run.length - 1] };
  const inner = between(run, along, lo, hi);
  if (!same(run[0], run[run.length - 1])) {
    return { kept: [between(run, along, start, lo), between(run, along, hi, end)].filter(goes), from: a.at, to: b.at, removed: inner };
  }
  // A whole ring: the stretch the line runs beside goes, and what is left is one run from one cut to the other.
  const outer = [...between(run, along, hi, end), ...between(run, along, start, lo).slice(1)];
  const replaced = meanAway(inner, line) <= meanAway(outer, line) ? inner : outer;
  return { kept: [replaced === inner ? outer : inner], removed: replaced, from: a.at, to: b.at };
}

/** Whether a gate pin's point is still a vertex of a run. */
const stands = (pin: { at: Point }, runs: readonly Point[][]) => runs.some((run) => run.some((p) => same(p, pin.at)));

/**
 * The corridors with the DM's walls in them. A corridor of the generator is returned as it was when no drawn wall
 * touches it; one that is cut keeps every point it had outside the cut.
 */
export function layDrawnWalls(corridors: readonly Corridor[], walls: readonly DrawnWall[]): Corridor[] {
  if (walls.length === 0) return [...corridors];
  let out: Corridor[] = [...corridors];
  const laid: Corridor[] = [];
  walls.forEach((wall, n) => {
    const own = { kind: wall.kind, drawnId: wall.id };
    const alone = (): DrawnCorridor => ({
      ring: DRAWN_RING_BASE + n,
      born: 0,
      runs: [wall.closed ? [...wall.points, wall.points[0]] : [...wall.points]],
      follows: null,
      ...own,
    });
    const generated = out.filter((c) => !isDrawnCorridor(c));
    if (wall.closed) {
      const ring = [...wall.points, wall.points[0]];
      // How near the generated ring runs to the drawn one, measured from the ring's own points: a ring with a gap in it
      // (the river's side) is still the one the drawn wall goes round.
      const hugged = generated
        .map((c) => {
          const samples = c.runs.flatMap((run) => resample(run, 40));
          return { c, mean: samples.reduce((sum, [x, y]) => sum + nearestOnPolyline(ring, x, y).distance, 0) / samples.length };
        })
        .filter(({ mean }) => mean <= FOLLOW_NEAR)
        .sort((x, y) => x.mean - y.mean || x.c.ring - y.c.ring)[0];
      if (!hugged) return void laid.push(alone());
      out = out.filter((c) => c !== hugged.c);
      laid.push({ ring: hugged.c.ring, born: hugged.c.born, runs: [ring], follows: null, ...own } as DrawnCorridor);
      return;
    }
    const ends: [Point, Point] = [wall.points[0], wall.points[wall.points.length - 1]];
    let best: { c: Corridor; run: number; cost: number } | null = null;
    for (const c of generated) {
      c.runs.forEach((run, i) => {
        const cost = distance(ends[0], nearestPoint(run, ends[0])) + distance(ends[1], nearestPoint(run, ends[1]));
        const fits = [ends[0], ends[1]].every((e) => distance(e, nearestPoint(run, e)) <= ENDS_NEAR);
        if (fits && (best === null || cost < best.cost)) best = { c, run: i, cost };
      });
    }
    const hit = best as { c: Corridor; run: number; cost: number } | null;
    const found = hit ? cutRun(hit.c.runs[hit.run], wall.points) : null;
    // A stretch of ring that strays far from the line is not what the DM redrew: the wall stands beside the ring.
    const cut = found && resample(found.removed, 30).every(([x, y]) => nearestOnPolyline(wall.points, x, y).distance <= WALL_REACH) ? found : null;
    if (!hit || !cut) return void laid.push(alone());
    const runs = [...hit.c.runs.slice(0, hit.run), ...cut.kept, ...hit.c.runs.slice(hit.run + 1)];
    out = out.map((c) =>
      c !== hit.c ? c : { ...c, runs, gatePins: c.gatePins?.filter((pin) => stands(pin, runs)) },
    );
    // A gate the DM pinned on the stretch that went is a gate in the wall that took its place.
    const homeless = (hit.c.gatePins ?? []).filter((pin) => !stands(pin, runs));
    laid.push({
      ring: DRAWN_RING_BASE + n,
      born: hit.c.born,
      runs: [[cut.from, ...wall.points, cut.to]],
      follows: hit.c.ring,
      ...(homeless.length > 0 ? { gatePins: homeless } : {}),
      ...own,
    } as DrawnCorridor);
  });
  return [...out, ...laid];
}

function nearestPoint(run: readonly Point[], p: Point): Point {
  const hit = nearestOnPolyline(run, p[0], p[1]);
  const a = run[hit.segment];
  const b = run[hit.segment + 1] ?? a;
  return [a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t];
}

/** The towers of a drawn wall: its vertices, thinned to one in every TOWER_SPACING metres. */
export function thinnedTowers(runs: readonly Point[][]): Point[] {
  const out: Point[] = [];
  for (const run of runs) {
    const closed = run.length > 1 && same(run[0], run[run.length - 1]);
    for (const p of closed ? run.slice(0, -1) : run) if (out.every((q) => distance(q, p) >= TOWER_SPACING)) out.push(p);
  }
  return out;
}
