import { describe, expect, it } from "vitest";
import { learnFrom, MIN_LEARNED_NAMES, trainingFromCulture, trainingFromNames } from "./learned";
import type { NameCulture, NamePart } from "./types";

const s = (text: string): NamePart => ({ text, slot: "start", concept: text });
const e = (text: string): NamePart => ({ text, slot: "end", concept: text });
const culture: NameCulture = {
  id: "c",
  name: "C",
  patterns: ["family", "given_short"],
  parts: [s("Bran"), s("Tal"), e("wick"), e("hild")],
};

describe("trainingFromNames", () => {
  it("splits, strips punctuation, lowercases, drops words under 3 letters and dedupes", () => {
    expect(trainingFromNames(["Anna-Marie O'Neil", "anna of Neil", "Jo"])).toEqual(["annamarie", "oneil", "anna", "neil"]);
  });
});

describe("trainingFromCulture", () => {
  it("holds the part texts and compound words, all lowercase", () => {
    const t = trainingFromCulture(culture);
    expect(t).toEqual(expect.arrayContaining(["bran", "tal", "wick", "hild", "branwick"]));
    expect(t.every((w) => w === w.toLowerCase())).toBe(true);
  });
  it("is stable across calls", () => {
    expect(trainingFromCulture(culture)).toEqual(trainingFromCulture(culture));
  });
});

describe("learnFrom", () => {
  const names = (n: number) => Array.from({ length: n }, (_, i) => `Name${String.fromCharCode(97 + i)}x`);
  it("is ok from exactly the minimum, not below", () => {
    expect(learnFrom(names(MIN_LEARNED_NAMES)).ok).toBe(true);
    expect(learnFrom(names(MIN_LEARNED_NAMES - 1)).ok).toBe(false);
    expect(learnFrom(names(5)).count).toBe(5);
  });
});
