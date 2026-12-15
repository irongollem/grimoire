import { describe, expect, it } from "vitest";
import { isCultureTable, withoutCultures, cultureProblem, defaultRows, partProblem, tidyParts, togglePattern, unbuildablePatterns, newPart } from "./cultureEditor";
import type { RollTableEntry } from "@/types/rollTable.types";

const part = (over: Partial<RollTableEntry>): RollTableEntry => ({ ...newPart("start"), label: "gull", concept: "bird", ...over });

describe("togglePattern", () => {
  // Bug caught: letting the last pattern go, leaving a culture that builds nothing.
  it("refuses to turn off the last pattern", () => {
    expect(togglePattern(["family"], "family")).toEqual({ patterns: ["family"], refused: true });
  });
  it("turns one off while another stays on", () => {
    expect(togglePattern(["family", "given_short"], "family")).toEqual({ patterns: ["given_short"], refused: false });
  });
  // Bug caught: patterns stored in press order, so two cultures with the same shapes differ.
  it("turns one on in the chips' order, not the order pressed", () => {
    expect(togglePattern(["given_short"], "family").patterns).toEqual(["family", "given_short"]);
  });
});

describe("part validation", () => {
  // Bug caught: a part with no concept saved, which the name card then shows as an unglossed syllable.
  it("blocks a part without a concept, and one with only blanks", () => {
    expect(partProblem(part({ concept: "   " }))).toContain("needs a concept");
    expect(partProblem(part({ concept: undefined }))).toContain("needs a concept");
    expect(partProblem(part({ label: " " }))).toContain("text");
    expect(partProblem(part({}))).toBeNull();
  });
  it("blocks the culture on the first bad part, and on no patterns", () => {
    expect(cultureProblem(["family"], [part({}), part({ concept: "" })])).toContain("needs a concept");
    expect(cultureProblem([], [part({})])).toContain("at least one pattern");
    expect(cultureProblem(["family"], [part({})])).toBeNull();
  });
  it("saves text and concept trimmed, weight 1", () => {
    const [p] = tidyParts([part({ label: " Gull ", concept: " bird ", weight: 4 })]);
    expect([p.label, p.concept, p.weight]).toEqual(["Gull", "bird", 1]);
  });
});

describe("unbuildablePatterns", () => {
  it("flags a compound pattern that has starts but no ends", () => {
    expect(unbuildablePatterns(["given_short", "family"], [part({})])).toEqual(["family"]);
  });
});

// Source: src/lib/names/defaults.ts HUMAN_GRID (design frame 12: Coastal is the coast default).
describe("defaultRows", () => {
  it("lists every biome and era where a library culture is the human default", () => {
    expect(defaultRows("grimoire_names_coastal")).toEqual([
      "Coast · every era",
      "Swamp · Late medieval",
      "City · Early medieval, Late medieval",
    ]);
  });
  // Bug caught: the card shown for a DM's own copy, whose uuid no grid cell names.
  it("is empty for a culture the grid does not name", () => {
    expect(defaultRows("11111111-1111-4111-8111-111111111111")).toEqual([]);
  });
});

describe("withoutCultures", () => {
  // Bug caught: a culture offered to place, link or roll as if its parts were an entry list; or an ordinary table (null or absent patterns) dropped.
  it("drops tables with name patterns and keeps the rest", () => {
    const list = [{ id: "a", name_patterns: ["family"] }, { id: "b", name_patterns: null }, { id: "c" }];
    expect(withoutCultures(list).map((t) => t.id)).toEqual(["b", "c"]);
    expect(isCultureTable({ name_patterns: [] })).toBe(true);
  });
});
