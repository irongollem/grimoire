import { describe, expect, it } from "vitest";
import { exp, hypot, ln, pow } from "@/mapwright/lib/transcendental";

/** Math is the reference here: tests run on one engine and only ask for closeness. */
function close(got: number, want: number) {
  if (!Number.isFinite(want) || want === 0) expect(got).toBe(want);
  else expect(Math.abs(got / want - 1), `${got} against ${want}`).toBeLessThan(1e-12);
}

describe("deterministic transcendentals", () => {
  it("exp follows Math.exp across its whole range", () => {
    // Bug: a short series, a lost low half of ln 2, or scaling the wrong way for negative arguments.
    for (let i = -7000; i <= 7090; i += 1) {
      const x = i / 10 + 0.0123;
      close(exp(x), Math.exp(x));
    }
    for (const x of [1e-12, -1e-12, 0.3465, -0.3465, 709.78]) close(exp(x), Math.exp(x));
  });

  it("exp saturates at its ends and keeps NaN", () => {
    // Bug: a scaling loop that never ends for infinity, or NaN turned into a number.
    for (const x of [0, 710, 1e9, Infinity, -746, -1e9, -Infinity, NaN]) expect(exp(x)).toBe(Math.exp(x));
  });

  it("ln follows Math.log from tiny to huge, and close to 1", () => {
    // Bug: a range reduction that misses one side, or a series cut too early at the edge of the range.
    for (let i = -300; i <= 300; i += 1) {
      for (const m of [1, 1.4142, 1.4143, 0.7071, 0.7072, 3.7]) {
        const x = m * Number(`1e${i}`);
        close(ln(x), Math.log(x));
      }
    }
    for (const x of [1, 1 + 1e-9, 1 - 1e-9, 2, 0.5, Number.MAX_VALUE, Number.MIN_VALUE]) close(ln(x), Math.log(x));
  });

  it("ln answers the edges as Math.log does", () => {
    // Bug: a halving loop that never ends at 0 or infinity, or a number for a negative argument.
    for (const x of [0, -0, -1, -Infinity, Infinity, NaN]) expect(ln(x)).toBe(Math.log(x));
  });

  it("pow follows Math.pow over bases and exponents of both signs", () => {
    // Bug: a wrong sign for a negative base with an odd exponent, or a number for a fractional one.
    for (const x of [-1234.5, -7, -2, -1, -0.5, 1e-6, 0.3, 1, 1.0001, 2, 10, 987.6]) {
      for (const y of [-40, -7, -3, -2.5, -1, -0.5, 0.5, 1, 2, 2.4, 3, 10, 41]) close(pow(x, y), Math.pow(x, y));
    }
  });

  it("pow answers zeros, infinities and NaN as Math.pow does", () => {
    // Bug: ln(0) or infinity times zero leaking through as NaN, or the sign of -0 dropped.
    const values = [-Infinity, -3, -2, -1, -0.5, -0, 0, 0.5, 1, 2, 3, Infinity, NaN];
    for (const x of values) {
      for (const y of values) close(pow(x, y), Math.pow(x, y));
    }
  });

  it("hypot gives the length for every quadrant", () => {
    // Bug: a sum of the sides, or a dropped square.
    for (const [x, y] of [[3, 4], [-3, 4], [3, -4], [-1024.5, -0.25], [0, 0], [0, -7], [1e6, 1e-6]]) {
      close(hypot(x, y), Math.hypot(x, y));
    }
  });
});
