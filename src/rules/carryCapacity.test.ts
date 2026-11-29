import { describe, expect, it } from "vitest";
import { carriesAsLarger, carryCapacity, carrySizeFactor, carryTrait, traitTextCarriesAsLarger } from "./carryCapacity.ts";
import type { Species, SpeciesSize, SpeciesTrait } from "../types/species.types.ts";

const flagged: SpeciesTrait = { name: "Giant's Heft", description: "", carries_as_larger: true };
const plain: SpeciesTrait = { name: "Darkvision", description: "" };

function species(over: Partial<Pick<Species, "size" | "traits" | "subraces">> = {}) {
  return { size: "medium" as SpeciesSize | null, traits: [plain], subraces: null, ...over };
}
const sub = (name: string, traits: SpeciesTrait[], size?: SpeciesSize) => ({ name, description: "", traits, speed: null, size });

const cap = (s: ReturnType<typeof species> | null, subrace: string | null = null, str = 10) =>
  carryCapacity(str, carrySizeFactor(s, subrace), null);

describe("carry capacity follows the trait and the size", () => {
  it("doubles for a flagged trait whatever the species is called (the reported bug: 150 lb instead of 300)", () => {
    expect(cap(species({ traits: [plain, flagged] }))).toBe(300);
  });

  it("does not double a species named Goliath or Half-Orc that has no flagged trait (the name match is gone)", () => {
    // The factor takes no name at all; a named species with the trait absent is just a Medium one.
    expect(cap({ ...species(), name: "Goliath" } as ReturnType<typeof species>)).toBe(150);
    expect(cap({ ...species(), name: "Half-Orc" } as ReturnType<typeof species>)).toBe(150);
  });

  it("counts a flagged trait on the member's subrace, not on another subrace or on none", () => {
    const s = species({ subraces: [sub("Stout", [flagged]), sub("Slim", [plain])] });
    expect(cap(s, "Stout")).toBe(300);
    expect(cap(s, "Slim")).toBe(150);
    expect(cap(s, null)).toBe(150);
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
    expect(cap(species({ size, traits: flag ? [flagged] : [plain] }))).toBe(expected);
  });

  it("treats an unknown size and no species as Medium", () => {
    expect(cap(species({ size: null }))).toBe(150);
    expect(cap(species({ size: null, traits: [flagged] }))).toBe(300);
    expect(cap(null)).toBe(150);
  });

  it("lets a subrace's size replace the species' size", () => {
    expect(cap(species({ size: null, subraces: [sub("Big", [], "large")] }), "Big")).toBe(300);
  });

  it("only a literal true counts", () => {
    expect(carriesAsLarger(species({ traits: [{ ...flagged, carries_as_larger: false }] }), null)).toBe(false);
    expect(carryTrait(species({ traits: [plain, flagged] }), null)?.name).toBe("Giant's Heft");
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

describe("traitTextCarriesAsLarger", () => {
  // Bug caught: an Open5e refresh rebuilt a species' traits from text and the carrying flag went with the old row,
  // so the species fell back to 150 lb at STR 10 (#1288).
  it("reads the flag from the words of a trait under any name", () => {
    expect(traitTextCarriesAsLarger("Giant's Heft", "You count as one size larger when determining your carrying capacity and the weight you can push, drag, or lift.")).toBe(true);
    expect(traitTextCarriesAsLarger("Powerful Build", "")).toBe(true);
  });

  // Bug caught: a trait that only makes the creature larger, or only mentions carrying, doubling its capacity.
  it("needs both phrases, so a size trait or a carrying trait alone is not flagged", () => {
    expect(traitTextCarriesAsLarger("Enlarge", "You become one size larger and carry what you hold.")).toBe(false);
    expect(traitTextCarriesAsLarger("Grasping Snout", "Your trunk can carry an object of up to 10 pounds.")).toBe(false);
  });
});
