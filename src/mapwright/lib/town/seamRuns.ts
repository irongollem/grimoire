/*
 * Runs of a line inside the reach of the strokes (#1456, baseline.ts): the stretches of a road or a wall the
 * painted run replaces, found one by one so that nothing between two of them is ever swallowed.
 */
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { Point } from "@/mapwright/public/types";

/** The maximal stretches of consecutive points that pass, as inclusive [first, last] index pairs. */
export function runsOf(points: readonly Point[], passes: (p: Point) => boolean): [number, number][] {
  const runs: [number, number][] = [];
  let first = -1;
  points.forEach((p, i) => {
    if (passes(p)) {
      if (first < 0) first = i;
    } else if (first >= 0) {
      runs.push([first, i - 1]);
      first = -1;
    }
  });
  if (first >= 0) runs.push([first, points.length - 1]);
  return runs;
}

const away = (line: readonly Point[], [x, y]: Point) =>
  line.length === 1 ? Math.sqrt((line[0][0] - x) * (line[0][0] - x) + (line[0][1] - y) * (line[0][1] - y)) : nearestOnPolyline(line as Point[], x, y).distance;

/**
 * Which of the painted runs answers to which of the plain ones: each painted run goes to the plain run it starts
 * nearest to, and the painted runs of one plain run stay in the order they were drawn.
 */
export function assignRuns(plain: readonly Point[][], painted: readonly Point[][]): number[][] {
  const given: number[][] = plain.map(() => []);
  if (plain.length === 0) return given;
  painted.forEach((run, j) => {
    let best = 0;
    let least = Infinity;
    plain.forEach((line, i) => {
      const d = away(line, run[0]);
      if (d < least) {
        least = d;
        best = i;
      }
    });
    given[best].push(j);
  });
  return given;
}
