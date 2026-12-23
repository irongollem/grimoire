/*
 * How a realm lies on the land (#1456, story 10): the direction of its long axis, gently held to a tilt a name can
 * be read along, how far it reaches that way, and how much ground it holds. Read off the base grid's realm cells
 * (every other one, which is plenty for a mean and a spread), once per state of the realm map.
 */
import { direction } from "@/mapwright/lib/trig";
import type { LandGrid } from "@/mapwright/public/land";

export interface RealmShape {
  /** The unit direction of the name, cos >= 0 and tilted no more than `MOST_TILT`. */
  cos: number;
  sin: number;
  /** Metres: the usable length of the realm along that direction. */
  reach: number;
  /** Square metres. */
  area: number;
}

/** The most a realm's name leans from level: a name that runs steeply is hard to read. */
const MOST_TILT = direction((24 * Math.PI) / 180);
/** A realm's reach is this many standard deviations of its cells along the axis: most of a uniform patch's length. */
const REACH_SIGMAS = 2.8;
const STRIDE = 2;

/** By the realm array and not the grid: a year with other holders has its own array. */
const shapes = new WeakMap<Int8Array, Map<number, RealmShape>>();

export function realmShapes(grid: LandGrid, realm: Int8Array = grid.realm): Map<number, RealmShape> {
  const held = shapes.get(realm);
  if (held) return held;
  const sums = new Map<number, { n: number; x: number; y: number; xx: number; xy: number; yy: number }>();
  for (let r = 0; r < grid.rows; r += STRIDE) {
    for (let c = 0; c < grid.cols; c += STRIDE) {
      const id = realm[r * grid.cols + c];
      if (id < 0) continue;
      const x = (grid.ix0 + c) * grid.step;
      const y = (grid.iy0 + r) * grid.step;
      const s = sums.get(id) ?? { n: 0, x: 0, y: 0, xx: 0, xy: 0, yy: 0 };
      s.n++;
      s.x += x;
      s.y += y;
      s.xx += x * x;
      s.xy += x * y;
      s.yy += y * y;
      sums.set(id, s);
    }
  }
  const out = new Map<number, RealmShape>();
  for (const [id, s] of sums) {
    const mx = s.x / s.n;
    const my = s.y / s.n;
    const a = s.xx / s.n - mx * mx;
    const b = s.xy / s.n - mx * my;
    const c = s.yy / s.n - my * my;
    // The long axis of the spread: the eigenvector of [[a, b], [b, c]] of the larger eigenvalue.
    const big = (a + c) / 2 + Math.sqrt(((a - c) / 2) * ((a - c) / 2) + b * b);
    let [cos, sin] = Math.abs(b) < 1e-9 ? (a >= c ? [1, 0] : [0, 1]) : [b, big - a];
    const length = Math.sqrt(cos * cos + sin * sin);
    cos /= length;
    sin /= length;
    if (cos < 0) [cos, sin] = [-cos, -sin];
    // Held to the readable tilt: a realm that runs north to south is lettered at the steepest lean, not on its end.
    if (Math.abs(sin) > MOST_TILT[1]) [cos, sin] = [MOST_TILT[0], sin < 0 ? -MOST_TILT[1] : MOST_TILT[1]];
    const along = a * cos * cos + 2 * b * cos * sin + c * sin * sin;
    out.set(id, { cos, sin, reach: REACH_SIGMAS * Math.sqrt(Math.max(along, 0)), area: s.n * STRIDE * STRIDE * grid.step * grid.step });
  }
  shapes.set(realm, out);
  return out;
}
