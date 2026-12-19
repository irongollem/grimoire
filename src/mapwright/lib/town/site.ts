/*
 * Where the town is and how it spreads (#1456): the crossing, the old centre beside it, and the raw time at
 * which the town's edge reaches a point. Only the seed, the ground, the market pin and `tuning.spread` count.
 */
import { randRange, stage } from "@/mapwright/lib/hash";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { Course } from "@/mapwright/lib/strokes";
import { radiusToRaw, type Tuning } from "@/mapwright/lib/town/params";
import type { Frame, Ground } from "@/mapwright/lib/town/stageTypes";
import { valueNoise2 } from "@/mapwright/lib/town/valueNoise";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const CENTRE = stage("town.centre");
const OUTLINE = stage("town.outline");
const GRAIN = stage("town.grain");

/** The old centre stands this far back from the river. */
const SET_BACK = 95;
/** A market pinned farther from the river than this has no crossing. */
const CROSSING_REACH = 520;

function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
}

/** The unit direction of the course at point `i`, east where it has none. */
function directionAt(course: Course, i: number): Point {
  const a = course.points[Math.max(0, i - 1)];
  const b = course.points[Math.min(course.points.length - 1, i + 1)];
  const length = distance(a[0], a[1], b[0], b[1]);
  return length > 0 ? [(b[0] - a[0]) / length, (b[1] - a[1]) / length] : [1, 0];
}

/** The course point near the target where the river is narrow and its banks are level with each other. */
function crossingIndex(course: Course, ground: Ground, target: Point): number {
  const { points, halfWidth } = course;
  // The ends of a course are no place to cross, unless it is too short to have anything else.
  const skip = points.length > 4 ? 2 : 0;
  let best = skip;
  let bestScore = Infinity;
  for (let i = skip; i < points.length - skip; i++) {
    const [x, y] = points[i];
    const [tx, ty] = directionAt(course, i);
    const banks = Math.abs(ground.height(x - ty * 30, y + tx * 30) - ground.height(x + ty * 30, y - tx * 30));
    const score = distance(x, y, target[0], target[1]) + 4 * halfWidth[i] + 3 * banks;
    // Strictly less: the point farther upstream keeps a tie.
    if (score < bestScore) {
      best = i;
      bestScore = score;
    }
  }
  return best;
}

export function makeFrame(input: { recipe: TownRecipe; ground: Ground; tuning: Tuning }): Frame {
  const { recipe, ground, tuning } = input;
  const { seed } = recipe;
  const pin = recipe.pins.find((p) => p.kind === "market");
  const course = ground.mainCourse;

  let centre: Point;
  let crossing: Point | null = null;
  let tan: Point = [1, 0];
  let nrm: Point = [0, -1];
  if (course) {
    const i = crossingIndex(course, ground, pin ? [pin.x, pin.y] : [0, 0]);
    const [x, y] = course.points[i];
    tan = directionAt(course, i);
    // 0 minus, not a bare minus: a -0 would not survive the JSON round trip.
    nrm = [0 - tan[1], tan[0]];
    const towardOther = pin
      ? (pin.x - x) * nrm[0] + (pin.y - y) * nrm[1] < 0
      : ground.height(x - nrm[0] * 110, y - nrm[1] * 110) > ground.height(x + nrm[0] * 110, y + nrm[1] * 110);
    if (towardOther) nrm = [0 - nrm[0], 0 - nrm[1]];
    centre = pin ? [pin.x, pin.y] : [x + nrm[0] * SET_BACK, y + nrm[1] * SET_BACK];
    if (!pin || nearestOnPolyline(course.points, pin.x, pin.y).distance <= CROSSING_REACH) crossing = [x, y];
  } else {
    centre = pin
      ? [pin.x, pin.y]
      : [randRange(seed, CENTRE, 0, 0, -60, 60), randRange(seed, CENTRE, 0, 0, -40, 40, 1)];
  }
  const side = ground.side(centre[0], centre[1]);

  // The last answer is kept: sAt asks for the same point its caller has just asked about, and each costs a river
  // lookup.
  let lastX = Number.NaN;
  let lastY = Number.NaN;
  let last = 0;
  function sBase(x: number, y: number): number {
    if (x === lastX && y === lastY) return last;
    lastX = x;
    lastY = y;
    last = baseAt(x, y);
    return last;
  }

  function baseAt(x: number, y: number): number {
    const d = distance(x, y, centre[0], centre[1]);
    let s = 0;
    if (d > 0) {
      const ux = (x - centre[0]) / d;
      const uy = (y - centre[1]) / d;
      const shape = 0.8 + 0.4 * valueNoise2(seed, OUTLINE, 1.3 * ux + 3, 1.3 * uy + 3);
      s = radiusToRaw(d / shape, tuning.spread);
    }
    // The town is slower to take the far bank.
    if (course && ground.side(x, y) !== side) s = s * 1.25 + 0.12;
    return s;
  }

  function sAt(x: number, y: number): number {
    return Math.max(0, sBase(x, y) + (valueNoise2(seed, GRAIN, x / 170, y / 170) - 0.5) * 0.16);
  }

  return { centre, crossing, tan, nrm, side, sBase, sAt };
}
