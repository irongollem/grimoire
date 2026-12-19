/*
 * Exponential, natural logarithm, power and hypotenuse that give the same bits everywhere, for the same reason
 * as trig.ts: the Math versions are left to each engine. Good to about 1e-12 relative.
 */

/** ln 2 in two parts: the first has trailing zero bits, so k * LN2_HI is exact for any exponent k. */
const LN2_HI = 6.9314718036912381649e-1;
const LN2_LO = 1.90821492927058770002e-10;
/** Above this e^x is past the largest number. */
const EXP_OVERFLOW = 709.782712893384;
/** Below this e^x rounds to zero. */
const EXP_UNDERFLOW = -745.1332191019412;

/** e to the x. */
export function exp(x: number): number {
  if (Number.isNaN(x)) return NaN;
  if (x > EXP_OVERFLOW) return Infinity;
  if (x < EXP_UNDERFLOW) return 0;
  const k = Math.round(x / Math.LN2);
  const r = x - k * LN2_HI - k * LN2_LO;
  // |r| <= ln 2 / 2, where r^14 / 14! is below 1e-17.
  let sum = 1;
  for (let n = 13; n >= 1; n -= 1) sum = 1 + (r / n) * sum;
  for (let i = 0; i < k; i += 1) sum *= 2;
  for (let i = 0; i > k; i -= 1) sum /= 2;
  return sum;
}

/** The natural logarithm: -Infinity at 0, NaN below it. */
export function ln(x: number): number {
  if (Number.isNaN(x) || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let m = x;
  let k = 0;
  while (m >= Math.SQRT2) {
    m /= 2;
    k += 1;
  }
  while (m < Math.SQRT1_2) {
    m *= 2;
    k -= 1;
  }
  // ln m = 2 atanh s, and |s| <= 0.172.
  const s = (m - 1) / (m + 1);
  const s2 = s * s;
  let sum = 0;
  for (let n = 23; n >= 1; n -= 2) sum = 1 / n + s2 * sum;
  return k * LN2_HI + (2 * s * sum + k * LN2_LO);
}

/** x to the y, with Math.pow's answers for zeros, negative bases, infinities and NaN. */
export function pow(x: number, y: number): number {
  if (y === 0) return 1;
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  const negative = x < 0 || Object.is(x, -0);
  const size = x === 0 ? (y > 0 ? 0 : Infinity) : exp(y * ln(Math.abs(x)));
  if (!negative) return size;
  if (Number.isInteger(y)) return y % 2 === 0 ? size : -size;
  // A negative base has no real fractional power; zero and the infinities still do.
  const unbounded = x === 0 || x === -Infinity || y === Infinity || y === -Infinity;
  return unbounded ? size : NaN;
}

/** The length of (x, y). Not scaled against overflow: map distances are nowhere near it. */
export function hypot(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}
