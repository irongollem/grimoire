import { describe, expect, it } from "vitest";
import { rand01, stage } from "@/mapwright/lib/hash";
import { valueNoise1, valueNoise2 } from "@/mapwright/lib/town/valueNoise";

const st = stage("town.test");

describe("valueNoise2", () => {
  it.each([
    [0, 0],
    [3, -2],
    [-7, 11],
  ])("is the lattice value on the node %i, %i", (x, y) => {
    // Bug: an off-by-one cell, or truncation instead of floor below zero.
    expect(valueNoise2(5, st, x, y)).toBe(rand01(5, st, x, y));
  });

  it("does not jump across a lattice line", () => {
    // Bug: the two cells either side reading different corners.
    for (const at of [-1, 0, 4]) {
      expect(valueNoise2(5, st, at - 1e-7, 0.3)).toBeCloseTo(valueNoise2(5, st, at, 0.3), 5);
      expect(valueNoise2(5, st, 0.3, at - 1e-7)).toBeCloseTo(valueNoise2(5, st, 0.3, at), 5);
    }
  });

  it("eases between nodes rather than running straight", () => {
    // Bug: plain bilinear, or truncation below zero. smoothstep(0.25) = 0.15625.
    const a = rand01(5, st, -2, 7);
    const b = rand01(5, st, -1, 7);
    expect(valueNoise2(5, st, -1.75, 7)).toBeCloseTo(a + 0.15625 * (b - a), 12);
    const c = rand01(5, st, -2, 8);
    expect(valueNoise2(5, st, -2, 7.25)).toBeCloseTo(a + 0.15625 * (c - a), 12);
  });
});

describe("valueNoise1", () => {
  it("is the middle of two rows, stretched to -1..1", () => {
    // Bug: left in 0..1. Halfway between the rows the two nodes weigh the same.
    const mid = (rand01(5, st, 6, 0) + rand01(5, st, 6, 1)) / 2;
    expect(valueNoise1(5, st, 6)).toBeCloseTo(mid * 2 - 1, 12);
  });
});
