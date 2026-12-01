import { describe, expect, it } from "vitest";
import { classlessStart, scoresAfterBonuses } from "./creationScores";

const scores = { str: 10, dex: 15, con: 13, int: 12, wis: 10, cha: 8 };

describe("scoresAfterBonuses", () => {
  const input = { scores, asiMode: "bonus" as const, customAsi: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }, structured: [], background: {} };

  it("adds structured species and background increases, capped at 20", () => {
    const out = scoresAfterBonuses({ ...input, scores: { ...scores, dex: 19 }, structured: [{ dexterity: 2 }, { str: 1 }], background: { con: 2 } });
    expect(out).toEqual({ str: 11, dex: 20, con: 15, int: 12, wis: 10, cha: 8 });
  });

  it("manual mode applies no species increase at all: the typed scores stand", () => {
    expect(scoresAfterBonuses({ ...input, asiMode: "manual", structured: [{ str: 2 }], customAsi: { ...input.customAsi, cha: 2 } })).toEqual(scores);
  });

  it("reads an ability by any spelling of its name, and ignores a figure that is not a number", () => {
    expect(scoresAfterBonuses({ ...input, structured: [{ Dexterity: 2, STR: 1, wis: "two" }] })).toEqual({ ...scores, dex: 17, str: 11 });
  });

  it("skips a species whose increases are free text even when it also lists a figure", () => {
    expect(scoresAfterBonuses({ ...input, structured: [{ str: 2, description: "+1 to any other score" }] })).toEqual(scores);
  });

  it("a custom distribution only ever adds", () => {
    const out = scoresAfterBonuses({ ...input, asiMode: "custom", customAsi: { ...input.customAsi, dex: -2, wis: 1 } });
    expect(out).toEqual({ ...scores, wis: 11 });
  });

  it("skips free-text species increases and honours a custom distribution instead of species ones", () => {
    expect(scoresAfterBonuses({ ...input, structured: [{ description: "two of your choice" }] })).toEqual(scores);
    const custom = scoresAfterBonuses({ ...input, asiMode: "custom", customAsi: { ...input.customAsi, cha: 2 }, structured: [{ str: 2 }] });
    expect(custom).toEqual({ ...scores, cha: 10 });
  });
});

describe("classlessStart", () => {
  const start = classlessStart({ scores, speed: 30 });

  it("gives 8 hit points, so the first class can record its change from 8, and writes no level (the database grants the first)", () => {
    expect(start).toMatchObject({ max_hp: 8, current_hp: 8 });
    // Catches a save that still writes the counter: the column is gone, so the whole insert would be refused.
    expect(start).not.toHaveProperty("unspent_levels");
  });

  it("carries no class, subclass, saving throw or level record: those come from the level that gives the class", () => {
    for (const key of ["class", "subclass", "level_choices", "saving_throw_proficiencies", "class_choices"]) {
      expect(start).not.toHaveProperty(key);
    }
    expect(start).toMatchObject({ ...scores, speed: 30, initiative_bonus: 0 });
  });

  it("carries no proficiency_bonus: the column is dropped, so an insert that names it is rejected (PGRST204)", () => {
    expect(start).not.toHaveProperty("proficiency_bonus");
  });
});
