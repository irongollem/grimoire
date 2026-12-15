import { describe, expect, it } from "vitest";
import { patternsFor, renderName } from "./patterns";
import type { NameCulture, NamePart } from "./types";

const s = (text: string): NamePart => ({ text, slot: "start", concept: text });
const e = (text: string): NamePart => ({ text, slot: "end", concept: text });
const culture = (patterns: NameCulture["patterns"], parts: NamePart[]): NameCulture => ({ id: "c", name: "C", patterns, parts });

describe("renderName", () => {
  it("capitalises each word's first letter, joins compounds bare and words by a space", () => {
    expect(renderName([{ parts: [s("bran"), e("wick")] }, { parts: [s("oak")] }])).toBe("Branwick Oak");
  });
});

describe("patternsFor", () => {
  const all = ["family", "given_short", "given_compound", "given_family"] as const;
  it("keeps the culture's patterns of the asked kind", () => {
    expect(patternsFor(culture(all, [s("a"), e("b")]), "given")).toEqual(["given_short", "given_compound"]);
  });
  it("drops patterns whose compound has no end part", () => {
    expect(patternsFor(culture(all, [s("a")]), "given")).toEqual(["given_short"]);
  });
  it("falls back to every buildable pattern when none fits the kind", () => {
    expect(patternsFor(culture(["family", "given_short"], [s("a"), e("b")]), "both")).toEqual(["family", "given_short"]);
  });
  it("yields nothing when nothing is buildable", () => {
    expect(patternsFor(culture(all, [e("b")]), "given")).toEqual([]);
    expect(patternsFor(culture([], [s("a")]), "given")).toEqual([]);
  });
});
