import { describe, expect, it } from "vitest";
import { hash32, rand01, randInt, randRange, stage, type StageKey } from "@/mapwright/lib/hash";

const ST = stage("test.a");

describe("position-keyed randomness", () => {
  it("answers the same for the same key, whatever was asked before", () => {
    // Bug: hidden running state, so a value depends on call order.
    const first = hash32(7, ST, 3, -4, 2);
    hash32(7, ST, 100, 100);
    expect(hash32(7, ST, 3, -4, 2)).toBe(first);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(first)).toBe(true);
  });

  it.each([
    ["seed", () => hash32(8, ST, 3, -4, 2)],
    ["stage", () => hash32(7, stage("test.b"), 3, -4, 2)],
    ["x", () => hash32(7, ST, 4, -4, 2)],
    ["y", () => hash32(7, ST, 3, -3, 2)],
    ["extra", () => hash32(7, ST, 3, -4, 3)],
  ])("reads the %s", (_name, other) => {
    // Bug: an argument left out of the mix.
    expect(other()).not.toBe(hash32(7, ST, 3, -4, 2));
  });

  it("does not mirror the map about the axes or the diagonal", () => {
    // Bug: unmixed XOR of x and y, or a sign lost.
    let collisions = 0;
    for (let x = 1; x <= 40; x++) {
      for (let y = 1; y <= 40; y++) {
        if (x !== y && hash32(1, ST, x, y) === hash32(1, ST, y, x)) collisions++;
        if (hash32(1, ST, -x, y) === hash32(1, ST, x, y)) collisions++;
        if (hash32(1, ST, x, -y) === hash32(1, ST, x, y)) collisions++;
      }
    }
    expect(collisions).toBe(0);
  });

  it("is spread evenly and changes many bits between neighbours", () => {
    // Bug: a weak mix that draws stripes.
    let sum = 0;
    let flipped = 0;
    const n = 64 * 64;
    for (let x = 0; x < 64; x++) {
      for (let y = 0; y < 64; y++) {
        sum += rand01(1, ST, x, y);
        let diff = hash32(1, ST, x, y) ^ hash32(1, ST, x + 1, y);
        for (; diff !== 0; diff >>>= 1) flipped += diff & 1;
      }
    }
    expect(Math.abs(sum / n - 0.5)).toBeLessThan(0.02);
    expect(flipped / n).toBeGreaterThan(12);
    expect(flipped / n).toBeLessThan(20);
  });

  it("keeps ranges half-open at the top", () => {
    // Bug: off by one, so randInt(n) returns n and indexes past a table.
    const seen = new Set<number>();
    for (let x = 0; x < 2000; x++) {
      seen.add(randInt(1, ST, x, 0, 3));
      const r = randRange(1, ST, x, 0, -2, 5);
      expect(r).toBeGreaterThanOrEqual(-2);
      expect(r).toBeLessThan(5);
    }
    expect([...seen].sort()).toEqual([0, 1, 2]);
  });

  it("gives stages their own keys", () => {
    // Bug: a stage key that ignores part of the name, so two stages draw the same field.
    const keys: StageKey[] = ["terrain.height", "terrain.cover", "terrain.heighu"].map(stage);
    expect(new Set(keys).size).toBe(3);
  });
});
