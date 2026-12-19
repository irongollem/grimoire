/*
 * Sine, cosine and arc tangent that give the same bits everywhere. The Math versions are left to each engine,
 * and a stored recipe has to draw the same map on every machine, so these are series built from + - * / only.
 * Good to about 1e-12 for the angles a map uses.
 */

const QUARTER = Math.PI / 2;
/** tan(pi / 8): above it the arc tangent is taken about pi / 4, where the series converges fast again. */
const TAN_EIGHTH = 0.41421356237309503;

/** For |r| <= pi / 4. */
function sinSeries(r: number): number {
  const r2 = r * r;
  return r * (1 - (r2 / 6) * (1 - (r2 / 20) * (1 - (r2 / 42) * (1 - (r2 / 72) * (1 - (r2 / 110) * (1 - r2 / 156))))));
}

/** For |r| <= pi / 4. */
function cosSeries(r: number): number {
  const r2 = r * r;
  return 1 - (r2 / 2) * (1 - (r2 / 12) * (1 - (r2 / 30) * (1 - (r2 / 56) * (1 - (r2 / 90) * (1 - (r2 / 132) * (1 - r2 / 182))))));
}

/** The unit vector at `radians`, x then y: the two are nearly always wanted together. */
export function direction(radians: number): [x: number, y: number] {
  const quarters = Math.round(radians / QUARTER);
  const r = radians - quarters * QUARTER;
  const sin = sinSeries(r);
  const cos = cosSeries(r);
  // Each quarter turn swaps the pair and flips one sign. The double remainder keeps negatives in 0..3.
  const turn = ((quarters % 4) + 4) % 4;
  if (turn === 0) return [cos, sin];
  if (turn === 1) return [-sin, cos];
  if (turn === 2) return [-cos, -sin];
  return [sin, -cos];
}

/** For 0 <= t <= 1. */
function atanUnit(t: number): number {
  const shifted = t > TAN_EIGHTH;
  const u = shifted ? (t - 1) / (t + 1) : t;
  const u2 = u * u;
  let sum = 0;
  // u^31 / 31 is below 1e-13 at the widest u.
  for (let n = 29; n >= 1; n -= 2) sum = 1 / n - u2 * sum;
  return (shifted ? Math.PI / 4 : 0) + u * sum;
}

/** The angle of (x, y), as Math.atan2(y, x) gives it, in (-pi, pi]. 0 for the origin. */
export function angleOf(x: number, y: number): number {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  if (ax === 0 && ay === 0) return 0;
  let angle = ay <= ax ? atanUnit(ay / ax) : QUARTER - atanUnit(ax / ay);
  if (x < 0) angle = Math.PI - angle;
  return y < 0 ? -angle : angle;
}
