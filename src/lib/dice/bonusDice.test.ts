import { describe, expect, it } from "vitest";
import { formatBonusDice, parseBonusDice, scoreBonusDice } from "./bonusDice";

describe("parseBonusDice", () => {
  const d = (sides: number, sign: 1 | -1 = 1) => ({ sides, sign });

  it("reads signs and counts into one die each", () => {
    expect(parseBonusDice(["1d4", "-2d6"])).toEqual({
      dice: [d(4), d(6, -1), d(6, -1)],
      flat: 0,
      unreadable: [],
    });
  });

  // Every form `isDice` (parseExpression) accepts must be usable, never an error.
  it.each([
    ["1d4", [d(4)], 0],
    ["1d4+1", [d(4)], 1],
    ["2d6-2", [d(6), d(6)], -2],
    ["2d6+1d4+3", [d(4), d(6), d(6)], 3],
    ["2d6 fire", [d(6), d(6)], 0],
    ["2d6 force + 1d6 fire", [d(6), d(6), d(6)], 0],
    ["22 (3d8+9)", [d(8), d(8), d(8)], 9],
    ["15", [], 15],
    ["-1d4+1", [d(4, -1)], -1],
    ["1D4", [d(4)], 0],
  ])("accepts %s", (term, dice, flat) => {
    const read = parseBonusDice([term]);
    expect(read.unreadable).toEqual([]);
    expect(read.dice).toEqual(dice);
    expect(read.flat).toBe(flat);
  });

  it("subtracts a die after a minus inside a term", () => {
    expect(parseBonusDice(["2d6-1d4"]).dice).toEqual([d(4, -1), d(6), d(6)]);
  });

  it("leaves out a term it cannot roll or read and says so, keeping the rest", () => {
    const read = parseBonusDice(["1d7", "lots", "1d4"]);
    expect(read.dice).toEqual([d(4)]);
    expect(read.unreadable).toEqual(["1d7", "lots"]);
  });
});

describe("parseBonusDice prose", () => {
  // Bug caught: stripping label words from prose left a stray number behind, so "advantage on 20 rolls" became a flat +20
  // and "1d4 or 20" fused into "1d420".
  it.each(["d20 advantage", "advantage on 20 rolls", "1d4 or 20", "+2 to hit on 5", "advantage 20", "1d4 20"])("leaves %s unreadable", (term) => {
    expect(parseBonusDice([term])).toEqual({ dice: [], flat: 0, unreadable: [term] });
  });
});

describe("scoreBonusDice", () => {
  it("subtracts a negative die and keeps its sign in the breakdown", () => {
    const { sum, breakdown } = scoreBonusDice(parseBonusDice(["1d4", "-1d4"]).dice, [2, 3]);
    expect(sum).toBe(2 - 3);
    expect(breakdown.map((d) => d.val)).toEqual([2, -3]);
  });

  it("skips a die with no face yet so a half-typed roll still totals", () => {
    expect(scoreBonusDice(parseBonusDice(["2d4"]).dice, [4]).sum).toBe(4);
  });
});

describe("formatBonusDice", () => {
  it("groups like dice", () => {
    expect(formatBonusDice(parseBonusDice(["2d4", "-1d6"]).dice)).toBe("+2d4-1d6");
  });
});
