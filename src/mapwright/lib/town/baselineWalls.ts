/*
 * What else a stroke edits only where it reaches (#1456, baseline.ts): the wall rings, the landmarks the town
 * claims, and the open places. Each is the baseline's wherever the paint does not reach and the painted run's
 * where it does, so a wall never moves a kilometre away from a pond and no temple is lost past the brush.
 */
import type { Reach } from "@/mapwright/lib/town/baseline";
import { segmentHit } from "@/mapwright/lib/town/geom";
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

/** The longest step a wall takes between two of its points where two lines are joined (the plain town's own steps run to 87 m on the outer ring; a join is never longer than this). */
const JOIN_STEP = 40;

/** The points that carry a wall from `a` to `b` in steps no longer than JOIN_STEP: none when they are that close already. */
function between(a: Point, b: Point): Point[] {
  const length = Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
  const steps = Math.ceil(length / JOIN_STEP);
  return Array.from({ length: Math.max(0, steps - 1) }, (_, k): Point => [a[0] + ((b[0] - a[0]) * (k + 1)) / steps, a[1] + ((b[1] - a[1]) * (k + 1)) / steps]);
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
  /** A step the baseline took itself is its own, however long (the plain outer ring runs to 87 m): only what the paint came between is joined. */
  const stepped = (a: Point, b: Point) => points.some((p, i) => p[0] === a[0] && p[1] === a[1] && points[i + 1]?.[0] === b[0] && points[i + 1]?.[1] === b[1]);
  /** The line with the painted stretch at each run where `bent` says so and the baseline's own elsewhere. */
  const compose = (bent: readonly boolean[]): Point[] => {
    const out: Point[] = [];
    let lastWasPainted = false;
    /** Joins what is on the line so far to the stretch that follows it; where either is the painted run's, with points between if they stand far apart. */
    const join = (stretch: readonly Point[], painted: boolean) => {
      const from = out[out.length - 1];
      if (from && stretch.length > 0 && (painted || lastWasPainted) && !stepped(from, stretch[0])) out.push(...between(from, stretch[0]));
      out.push(...stretch);
      lastWasPainted = painted;
    };
    let at = 0;
    mine.forEach(([first, last], i) => {
      join(points.slice(at, first), false);
      // Where the painted wall does not come, the baseline's own stands.
      if (bent[i]) for (const j of given[i]) join(groups[j], true);
      else join(points.slice(first, last + 1), false);
      at = last + 1;
    });
    join(points.slice(at), false);
    return out;
  };
  let bent = given.map((g) => g.length > 0);
  let out = compose(bent);
  // A painted stretch that would cross the rest of the wall (a ring that went round a brook the baseline's line ran
  // through) is not taken: the baseline's own stands there, as it does where the painted run found nothing.
  const base = selfCrossings(compose(bent.map(() => false)));
  for (let i = 0; i < bent.length && selfCrossings(out) > base; i++) {
    if (!bent[i]) continue;
    const tried = bent.map((b, k) => b && k !== i);
    const candidate = compose(tried);
    if (selfCrossings(candidate) < selfCrossings(out)) {
      bent = tried;
      out = candidate;
    }
  }
  if (closed) out.push(out[0]);
  return out;
}

/** How many times the line crosses itself, neighbouring segments left out. */
function selfCrossings(line: readonly Point[]): number {
  let count = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    for (let j = i + 2; j + 1 < line.length; j++) {
      if (segmentHit(line[i], line[i + 1], line[j], line[j + 1]) !== null) count++;
    }
  }
  return count;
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
  // A landmark is re-sited by paint only where a stroke's own footprint covers it (the seam band joins the two runs and
  // moves nothing the paint does not touch), and by a drawn feature where its middle is in that feature's reach.
  const { painted: paint, drawn } = near as Reach;
  const footprint = (l: Mark) => [l.at, ...l.stages.flatMap((st) => [...st.parts.flatMap((part) => part.ring), ...(st.enclosure?.ring ?? [])])];
  const touched = (l: Mark) => (paint ? !!drawn?.(l.at) || footprint(l).some(paint) : near(l.at));
  const kept = plain.landmarks.filter((l) => !touched(l));
  const stands = new Set(kept.map(key));
  // A kind re-sited inside the paint never replaces the one that stands beyond: the town holds one of each.
  const mine = painted.landmarks.filter((l) => near(l.at) && !stands.has(key(l)));
  const dropped = painted.landmarks.filter((l) => near(l.at) && stands.has(key(l)));
  const gone = plain.landmarks.filter((l) => !kept.includes(l));
  const at = (l: Mark) => (r: Claims["reserves"][number]) => l.at[0] === r.x && l.at[1] === r.y && l.radius === r.r;
  // The painted run's reserve of a landmark it dropped goes with it; one of a landmark it re-sited where it was stays.
  const dropt = (r: Claims["reserves"][number]) => dropped.some((l) => at(l)(r));
  const holds = (r: Claims["reserves"][number]) => kept.some((l) => at(l)(r));
  const reserves = [
    ...plain.reserves.filter((r) => (!near([r.x, r.y]) || holds(r)) && !gone.some((l) => at(l)(r))),
    // What a kept landmark holds is the baseline's own, so the painted run's copy of it is not added a second time.
    ...painted.reserves.filter((r) => near([r.x, r.y]) && !dropt(r) && !holds(r)),
  ];
  const onPlaza = near([plain.plaza.x, plain.plaza.y]);
  // Where the painted run stands as the baseline does, the list is as the generator made it: what is built from it
  // (the arterials, in an order that breaks ties) must not see a different town for the same landmarks.
  const rank = (l: Mark) => {
    const i = painted.landmarks.findIndex((q) => key(q) === key(l));
    return i >= 0 ? i : plain.landmarks.indexOf(l);
  };
  const landmarks = [...kept, ...mine].sort((a, b) => rank(a) - rank(b));
  return { landmarks, plaza: plain.plaza, reserves: sameOrder(reserves, painted.reserves, plain.reserves), square: onPlaza ? painted.square : plain.square, notes: painted.notes };
}

/** The open places of the baseline outside the reach and the painted run's inside it. */
export function weaveOpenPlaces(plain: readonly OpenPlace[], painted: readonly OpenPlace[], near: (p: Point) => boolean): OpenPlace[] {
  return sameOrder([...plain.filter((o) => !near([o.x, o.y])), ...painted.filter((o) => near([o.x, o.y]))], painted, plain);
}

/** The items in the painted run's order where it has them (a point, told by where it stands), else the baseline's. */
function sameOrder<T extends { x: number; y: number }>(items: readonly T[], painted: readonly T[], plain: readonly T[]): T[] {
  const rank = (t: T) => {
    const i = painted.findIndex((q) => q.x === t.x && q.y === t.y);
    return i >= 0 ? i : plain.findIndex((q) => q.x === t.x && q.y === t.y);
  };
  return items.map((t) => [t, rank(t)] as const).sort((a, b) => a[1] - b[1]).map(([t]) => t);
}
