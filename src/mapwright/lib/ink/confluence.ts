/*
 * Where one river runs into another, neither's shore or marks are drawn inside the other's water: the two read as
 * one water with a mouth, not two ribbons laid over each other. The tributary is the one whose course ends in the
 * other's water.
 */
import { indexCourses, type CourseIndex } from "@/mapwright/lib/town/water";
import type { WaterBody } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/**
 * Metres of give at a mouth. The tributary's round end touches the far bank, so its marks go a little past the
 * water; the receiving river keeps its far bank, which the same end only touches.
 */
const GIVE = 1;

/**
 * Whether a point of `body` lies where another river's water covers it: for its shore, at any river it meets; for
 * the marks on its water, only at one it runs into, since the receiving river flows on through the mouth.
 */
export function coveredBy(water: readonly WaterBody[], body: WaterBody, of: "shore" | "marks" = "shore"): (point: Point) => boolean {
  const own = body.course;
  if (body.kind !== "river" || !own || own.points.length < 2) return () => false;
  const index = (course: NonNullable<WaterBody["course"]>) => indexCourses([{ strokeId: "", ...course }]);
  const ends = (of: CourseIndex, course: NonNullable<WaterBody["course"]>) => {
    const [x, y] = course.points[course.points.length - 1];
    return of.nearest(x, y).gap < 0;
  };
  const self = index(own);
  const others = water.flatMap((other) => {
    if (other === body || other.kind !== "river" || !other.course || other.course.points.length < 2) return [];
    const theirs = index(other.course);
    if (ends(theirs, own)) return [{ index: theirs, within: GIVE }];
    return of === "shore" && ends(self, other.course) ? [{ index: theirs, within: -GIVE }] : [];
  });
  return ([x, y]) => others.some((other) => other.index.nearest(x, y).gap < other.within);
}

/** A closed line turned to start at a covered point, so that no stretch of it ends where the ring happened to. */
function startCovered(line: readonly Point[], covered: (point: Point) => boolean): readonly Point[] {
  const [ax, ay] = line[0];
  const [bx, by] = line[line.length - 1];
  if (ax !== bx || ay !== by) return line;
  const at = line.findIndex(covered);
  return at <= 0 ? line : [...line.slice(at), ...line.slice(1, at + 1)];
}

/** The stretches of lines that nothing covers. */
export function uncovered(lines: readonly Point[][], covered: (point: Point) => boolean): Point[][] {
  return lines.flatMap((line) => {
    const runs: Point[][] = [];
    let run: Point[] = [];
    for (const point of startCovered(line, covered)) {
      if (!covered(point)) run.push(point);
      else {
        if (run.length > 1) runs.push(run);
        run = [];
      }
    }
    if (run.length > 1) runs.push(run);
    return runs;
  });
}
