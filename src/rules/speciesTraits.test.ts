import { describe, expect, it } from "vitest";
import type { ClassFeature } from "@/types/feature.types";
import { featureMapOfDrafts, refreshedFeatureMap, refreshedTraitDrafts, traitLevelsOf } from "./speciesTraits";

describe("featureMapOfDrafts", () => {
  // Bug caught: every trait listed at level 1 whatever the homebrewer set, so a level 3 spell was given to a level 1 character.
  it("lists each saved row at its draft's level, and at level 1 when the draft names none", () => {
    expect(featureMapOfDrafts([{ level: 3 }, {}, { level: 3 }, { level: 5 }], ["a", "b", "c", "d"])).toEqual({
      "1": ["b"],
      "3": ["a", "c"],
      "5": ["d"],
    });
  });

  it("is empty for no rows", () => {
    expect(featureMapOfDrafts([], [])).toEqual({});
  });
});

describe("traitLevelsOf", () => {
  // Bug caught: the editor reopening every trait at level 1, so the next save moved a level 5 trait down to level 1.
  it("gives each id the lowest level it is listed at and skips keys that are not levels", () => {
    const levels = traitLevelsOf({ "5": ["a", "b"], "1": ["b"], x: ["c"], "0": ["d"] });
    expect(levels.get("a")).toBe(5);
    expect(levels.get("b")).toBe(1);
    expect(levels.has("c")).toBe(false);
    expect(levels.has("d")).toBe(false);
  });

  it("reads nothing from no map", () => {
    expect(traitLevelsOf(null).size).toBe(0);
  });
});

describe("refreshedFeatureMap", () => {
  // Bug caught: a library re-seed moved every trait to level 1 and dropped the spells a species gives.
  it("keeps each row's level and the rows no book names, lists a new one at level 1 and drops what the book dropped", () => {
    const before = { "1": ["a", "gone"], "3": ["b", "innate"] };
    expect(refreshedFeatureMap(before, ["a", "b", "new"], (id) => id !== "innate")).toEqual({ "1": ["a", "new"], "3": ["b", "innate"] });
    expect(refreshedFeatureMap(null, ["a"], () => true)).toEqual({ "1": ["a"] });
  });
});

describe("refreshedTraitDrafts", () => {
  const row = (id: string, name: string, mechanics: unknown = {}) => ({ id, name, description: "old", mechanics }) as unknown as ClassFeature;
  const spells = { grants: { spells: [{ spell_id: "srd_hellish_rebuke" }] } };

  // Bug caught: importing a species again deleted the spells its DM gave it and moved a level 3 trait to level 1.
  it("rewrites the words, keeps what a row does and its level, and keeps a row the publisher does not name", () => {
    const drafts = refreshedTraitDrafts(
      [{ name: "Darkvision", description: "new", mechanics: {} }, { name: "Brand new", description: "x", mechanics: {} }],
      [row("dv", " darkvision ", spells), row("innate", "Innate spells", spells)],
      { "1": ["innate"], "3": ["dv"] },
    );
    expect(drafts).toMatchObject([
      { id: "dv", name: "Darkvision", description: "new", level: 3, mechanics: spells },
      { name: "Brand new", description: "x" },
      { id: "innate", name: "Innate spells", description: "old", level: 1, mechanics: spells },
    ]);
    expect(drafts).toHaveLength(3);
  });
});
