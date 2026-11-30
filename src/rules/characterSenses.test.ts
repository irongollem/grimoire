import { describe, expect, it } from "vitest";
import { characterSenses, formatSenses } from "@/rules/characterSenses";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";

/** Every sense at 0: what a character or a senses string without that sense has. */
const NONE = { blindsight: 0, darkvision: 0, tremorsense: 0, truesight: 0, devilsSight: 0 };

/** What the engine reads of a species whose trait row carries a sense effect (#911 wave 3a). */
const elf: EngineFeature[] = [{ feature: { id: "t1", name: "Keen Eyes" }, mechanics: { passive: [{ kind: "sense", sense: "darkvision", feet: 60 }] } }];
const human: EngineFeature[] = [];
const ruleset = "2014" as const;

describe("characterSenses", () => {
  it("reads species darkvision", () => {
    expect(characterSenses({ features: elf, ruleset, senses: null })).toEqual({ ...NONE, darkvision: 60 });
  });
  it("reads the character's own senses", () => {
    expect(characterSenses({ features: human, ruleset, senses: "blindsight 10 ft., truesight 30 ft." })).toEqual({ ...NONE,
      blindsight: 10,
      truesight: 30,
    });
  });
  it("takes the better source, never the sum", () => {
    expect(characterSenses({ features: elf, ruleset, senses: "darkvision 120 ft." }).darkvision).toBe(120);
    expect(characterSenses({ features: elf, ruleset, senses: "darkvision 30 ft." }).darkvision).toBe(60);
  });
  it("works without a species", () => {
    expect(characterSenses({ features: null, ruleset, senses: "tremorsense 20" })).toEqual({ ...NONE, tremorsense: 20 });
    expect(characterSenses({ ruleset, senses: undefined })).toEqual({ ...NONE });
  });
});

describe("characterSenses devil's sight", () => {
  it("reads it with or without a number", () => {
    expect(characterSenses({ features: null, ruleset, senses: "Devil's Sight 60 ft." }).devilsSight).toBe(60);
    expect(characterSenses({ features: null, ruleset, senses: "darkvision 60 ft., Devil\u2019s Sight" }).devilsSight).toBe(120);
    expect(characterSenses({ features: null, ruleset, senses: "darkvision 60 ft." }).devilsSight).toBe(0);
  });
});

describe("formatSenses devil's sight", () => {
  it("lists it after the other senses", () => {
    expect(formatSenses({ ...NONE, darkvision: 60, devilsSight: 120 })).toBe("Darkvision 60 ft., devil's sight 120 ft.");
    expect(formatSenses({ ...NONE, devilsSight: 120 })).toBe("Devil's sight 120 ft.");
  });
});

describe("formatSenses", () => {
  it("lists in a fixed order", () => {
    expect(formatSenses({ ...NONE, darkvision: 60, blindsight: 10 })).toBe("Blindsight 10 ft., darkvision 60 ft.");
  });
  it("is empty when there are none", () => {
    expect(formatSenses(NONE)).toBe("");
  });
});
