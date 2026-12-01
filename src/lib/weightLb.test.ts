import { describe, expect, it } from "vitest";
import { parseWeightLb } from "./weightLb.ts";

describe("parseWeightLb", () => {
  it("reads numbers, unit-suffixed text and fractions, and is 0 when it cannot", () => {
    expect(parseWeightLb(5)).toBe(5);
    expect(parseWeightLb("2.5 lb.")).toBe(2.5);
    expect(parseWeightLb("10 lbs")).toBe(10);
    expect(parseWeightLb("1/2 lb")).toBe(0.5);
    expect(parseWeightLb("1/0")).toBe(0);
    expect(parseWeightLb("heavy")).toBe(0);
    expect(parseWeightLb(null)).toBe(0);
    expect(parseWeightLb(undefined)).toBe(0);
  });
});
