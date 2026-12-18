/*
 * What else a stroke edits only where it reaches (#1456, baseline.ts): the wall rings, the landmarks the town
 * claims, and the open places. Each is the baseline's wherever the paint does not reach and the painted run's
 * where it does, so a wall never moves a kilometre away from a pond and no temple is lost past the brush.
 */
import { assignRuns, runsOf } from "@/mapwright/lib/town/seamRuns";
import type { Claims, Corridor, OpenPlace } from "@/mapwright/lib/town/stageTypes";
import type { Point } from "@/mapwright/public/types";

/** A closed line starts, and ends again, on a point that is not near, so no run of the paint wraps the join. */
function opened(line: Point[], near: (p: Point) => boolean): { points: Point[]; closed: boolean } {
  const closed = line.length > 2 && line[0][0] === line[line.length - 1][0] && line[0][1] === line[line.length - 1][1];
  if (!closed) return { points: line, closed };
  const ring = line.slice(0, -1);
  const start = ring.findIndex((p) => !near(p));
  return { points: start <= 0 ? ring : [...ring.slice(start), ...ring.slice(0, start)], closed };
}

/** One run of a wall on the baseline, the painted run's lines where the paint reaches it. */
function weaveRun(plain: Point[], painted: readonly Point[][], near: (p: Point) => boolean): Point[] {
  const { points, closed } = opened(plain, near);
  const mine = runsOf(points, near);
  if (mine.length === 0) return plain;
  const groups = painted.flatMap((line) => {
    const { points: own } = opened(line, near);
    return runsOf(own, near).map(([a, b]) => own.slice(a, b + 1));
  });
  const given = assignRuns(
    mine.map(([a, b]) => points.slice(a, b + 1)),
    groups,
  );
  const out: Point[] = [];
  let at = 0;
  mine.forEach(([first, last], i) => {
    out.push(...points.slice(at, first));
    // Where the painted wall does not come, the baseline's own stands.
    out.push(...(given[i].length === 0 ? points.slice(first, last + 1) : given[i].flatMap((j) => groups[j])));
    at = last + 1;
  });
  out.push(...points.slice(at));
  if (closed) out.push(out[0]);
  return out;
}

/** The wall rings of the baseline, bent round what the paint made where it reaches. */
export function weaveWalls(plain: readonly Corridor[], painted: readonly Corridor[], near: (p: Point) => boolean): Corridor[] {
  return plain.map((wall) => {
    const other = painted.find((c) => c.ring === wall.ring);
    if (!other) return wall;
    const runs = wall.runs.map((run) => weaveRun(run, other.runs, near));
    const pins = [...(wall.gatePins ?? []).filter((g) => !near(g.at)), ...(other.gatePins ?? []).filter((g) => near(g.at))];
    return { ...wall, runs, ...(pins.length > 0 ? { gatePins: pins } : {}) };
  });
}

/**
 * The landmarks of the baseline outside the reach and the painted run's inside it. A kind the paint covers is
 * re-sited, or gone if the painted run found no ground for it nearby; a kind the painted run moved into the paint
 * (a keep that takes a painted cliff's crest) is the painted one alone, so the town never holds two. A pinned one
 * is told by its pin.
 */
export function weaveClaims(plain: Claims, painted: Claims, near: (p: Point) => boolean): Claims {
  type Mark = Claims["landmarks"][number];
  const key = (l: Mark) => (l.pin === null ? l.kind : `pin:${l.pin}`);
  const mine = painted.landmarks.filter((l) => near(l.at));
  const moved = new Set(mine.map(key));
  const kept = plain.landmarks.filter((l) => !near(l.at) && !moved.has(key(l)));
  const gone = plain.landmarks.filter((l) => !kept.includes(l));
  const away = (r: Claims["reserves"][number]) => gone.some((l) => l.at[0] === r.x && l.at[1] === r.y && l.radius === r.r);
  const reserves = [...plain.reserves.filter((r) => !near([r.x, r.y]) && !away(r)), ...painted.reserves.filter((r) => near([r.x, r.y]))];
  const onPlaza = near([plain.plaza.x, plain.plaza.y]);
  return { landmarks: [...kept, ...mine], plaza: plain.plaza, reserves, square: onPlaza ? painted.square : plain.square, notes: painted.notes };
}

/** The open places of the baseline outside the reach and the painted run's inside it. */
export function weaveOpenPlaces(plain: readonly OpenPlace[], painted: readonly OpenPlace[], near: (p: Point) => boolean): OpenPlace[] {
  return [...plain.filter((o) => !near([o.x, o.y])), ...painted.filter((o) => near([o.x, o.y]))];
}
