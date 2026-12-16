import { describe, expect, it } from "vitest";
import { questionShape, rangesFromWeights, rolledAsRanges, rolledAsWeights, validateWeights } from "./weights";

const weighed = (...weights: number[]) => weights.map((weight, i) => ({ label: `e${i}`, min: 1, max: 1, weight }));
const ranges = (entries: { min: number; max: number }[]) => entries.map((e) => [e.min, e.max]);

describe("weights and ranges", () => {
  it("lays weights end to end from 1", () => {
    expect(ranges(rangesFromWeights(weighed(2, 3, 1)))).toEqual([[1, 2], [3, 5], [6, 6]]);
  });

  it("weighs each entry by the width of its range", () => {
    const die = [
      { label: "a", min: 1, max: 3, weight: 9 },
      { label: "b", min: 4, max: 4 },
    ];
    expect(rolledAsWeights(die).map((e) => e.weight)).toEqual([3, 1]);
  });

  it.each([
    [[3, 3], "1d6", [[1, 3], [4, 6]]],
    // 7 in total needs a d8; shares 2.29, 2.29, 3.43: the spare face goes to the largest remainder, the last.
    [[2, 2, 3], "1d8", [[1, 2], [3, 4], [5, 8]]],
    // 6 divides the d12 after weights are doubled past d10.
    [[2, 2, 2, 2, 2, 2], "1d12", [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12]]],
  ])("turns weights %j into %s", (weights, dice, expected) => {
    const out = rolledAsRanges(weighed(...weights));
    expect(out.dice).toBe(dice);
    expect(ranges(out.entries)).toEqual(expected);
  });

  it("leaves a face for an entry whose share is less than one, without overfilling the die", () => {
    const out = rolledAsRanges(weighed(998, 1, 1));
    expect(out.dice).toBe("1d100");
    expect(ranges(out.entries)).toEqual([[1, 98], [99, 99], [100, 100]]);
  });

  it("stops the ranges at 100 when there are more entries than faces", () => {
    const out = rolledAsRanges(weighed(...Array.from({ length: 102 }, () => 1)));
    expect(out.entries[101]).toMatchObject({ min: 100, max: 100 });
  });
});

describe("questionShape", () => {
  const die = [
    { label: "a", min: 1, max: 2 },
    { label: "b", min: 5, max: 6 },
  ];

  it("leaves a die table without roll twice as it is, gaps and all", () => {
    expect(questionShape({ dice: "1d6", entries: die })).toEqual({ dice: "1d6", entries: die });
  });

  it("drops roll twice from a die table and closes the gap", () => {
    const out = questionShape({ dice: "1d8", entries: [...die, { label: "twice", min: 7, max: 8, roll_twice: true }] });
    expect(out.dice).toBe("1d4");
    expect(ranges(out.entries)).toEqual([[1, 2], [3, 4]]);
  });

  it("rolls a weighted table on its total weight", () => {
    const out = questionShape({ dice: null, entries: [...weighed(4, 1), { label: "twice", min: 1, max: 1, weight: 9, roll_twice: true }] });
    expect(out.dice).toBe("1d5");
    expect(ranges(out.entries)).toEqual([[1, 4], [5, 5]]);
  });

  it("has no die when nothing is left to ask about", () => {
    expect(questionShape({ dice: null, entries: [] }).dice).toBeNull();
  });
});

describe("validateWeights", () => {
  it.each([0, -1, 1.5, Number.NaN])("refuses a weight of %s", (weight) => {
    expect(validateWeights([{ label: "a", weight }])).toContain('"a"');
  });

  it("allows a total of 9999 and no more", () => {
    expect(validateWeights(weighed(9998, 1))).toBeNull();
    expect(validateWeights(weighed(9999, 1))).toContain("10000");
  });

  it("accepts an entry that has no weight yet", () => {
    expect(validateWeights([{ label: "a" }])).toBeNull();
  });
});
