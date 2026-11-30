import { describe, expect, it } from "vitest";
import { carryCapacity, carrySize, carrySizeFactor, carryTraitName } from "./carryCapacity.ts";
import { engineFeaturesOf } from "./features/classEngine.ts";
import { grantedFeatures } from "./features/characterFeatures.ts";
import type { ClassFeature } from "../types/feature.types.ts";
import type { PassiveEffect } from "../systems/dnd5e/engine/effects.types.ts";
import type { SpeciesSize } from "../types/species.types.ts";

/** A species trait row carrying these effects; its name says nothing about what it does. */
function trait(id: string, name: string, passive: PassiveEffect[]): ClassFeature {
  return { id, name, kind: "species_trait", mechanics: { passive } } as unknown as ClassFeature;
}

const heft = trait("t-heft", "Giant's Heft", [{ kind: "size", purpose: "carry", steps: 1 }]);
const plain = trait("t-eyes", "Keen Eyes", [{ kind: "sense", sense: "darkvision", feet: 60 }]);

/** What the engine reads of a species that lists these trait rows. */
function featuresOf(rows: ClassFeature[]) {
  return engineFeaturesOf(
    grantedFeatures({
      classes: [],
      species: { speciesName: "Test", subraceName: null, speciesMap: { "1": rows.map((r) => r.id) }, subraceMap: null },
      featuresById: new Map(rows.map((r) => [r.id, r])),
      classChoices: {},
      levelChoices: {},
      characterLevel: 1,
    }),
  );
}

const cap = (size: SpeciesSize | null, rows: ClassFeature[], str = 10) =>
  carryCapacity(str, carrySizeFactor(size, featuresOf(rows), "2014"), null);

describe("carry capacity follows the trait's effect and the size", () => {
  // Bug caught: capacity read off a trait's name or a flag, so a homebrew species with its own Powerful Build, or the
  // library's "Giant's Heft", carried 150 lb instead of 300 (#1288).
  it("doubles for a trait whose effect raises the carry size, whatever the trait is called", () => {
    expect(cap("medium", [plain, heft])).toBe(300);
    expect(cap("medium", [trait("t-x", "Powerful Build", [])])).toBe(150);
  });

  // The #1288 report: the library's Loxodon calls it "Heavy Frame", so no list of names could be right.
  it("doubles a Loxodon's capacity through its Heavy Frame trait, found by its effect", () => {
    expect(cap("medium", [trait("t-frame", "Heavy Frame", [{ kind: "size", purpose: "carry", steps: 1 }])])).toBe(300);
  });

  // Bug caught: matching the species' own name ("Goliath", "Half-Orc") instead of its traits' effects.
  it("does not double a species that has no such effect, whatever the species is called", () => {
    expect(cap("medium", [plain])).toBe(150);
  });

  it.each([
    ["small", false, 150],
    ["small", true, 150],
    ["medium", false, 150],
    ["medium", true, 300],
    ["large", false, 300],
    ["large", true, 600],
    ["tiny", false, 75],
    ["tiny", true, 150],
  ] as const)("a %s creature, as larger %s, carries %d at STR 10", (size, flag, expected) => {
    expect(cap(size, flag ? [heft] : [plain])).toBe(expected);
  });

  it("treats an unknown size as Medium", () => {
    expect(cap(null, [plain])).toBe(150);
    expect(cap(null, [heft])).toBe(300);
  });

  it("takes the largest raise, not the sum, when two traits both raise it", () => {
    const other = trait("t-other", "Broad Frame", [{ kind: "size", purpose: "carry", steps: 1 }]);
    expect(cap("medium", [heft, other])).toBe(300);
  });

  it("names the feature that raised the size, for the line that explains the capacity", () => {
    expect(carryTraitName("medium", featuresOf([plain, heft]), "2014")).toBe("Giant's Heft");
    expect(carryTraitName("medium", featuresOf([plain]), "2014")).toBeNull();
    expect(carrySize("large", featuresOf([heft]), "2014").value).toBe("huge");
  });
});

describe("carry override applies on the factored base", () => {
  const factor = 2;
  it.each([
    ["*2", 600],
    ["+30", 330],
    ["-10", 290],
    ["500", 500],
    ["lots", 300],
    ["   ", 300],
  ])("override %j on a base of 300", (override, expected) => {
    expect(carryCapacity(10, factor, override)).toBe(expected);
  });
});
