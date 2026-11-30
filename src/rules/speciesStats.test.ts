import { describe, expect, it } from "vitest";
import {
  asiToString,
  darkvisionFeet,
  naturalArmorBase,
  effectiveLanguages,
  effectiveSize,
  effectiveSpeed,
  findSubrace,
  setSpeedMode,
  speciesHasWalkSpeed,
  speciesSizeFromSubrace,
  speedLabels,
  subraceStatPills,
  withWalkSpeed,
  walkSpeedFromSubrace,
} from "@/rules/speciesStats";
import type { SpeciesStatsSource } from "@/rules/speciesStats";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";

const darakhul: SpeciesStatsSource = {
  size: null,
  speed: null,
  languages: ["Common", "Darakhul"],
  subraces: [
    { name: "Dwarf Heritage", size: "medium", speed: { walk: 25 }, languages: ["Dwarvish"] },
    { name: "Halfling Heritage", size: "small", speed: { walk: 25 }, languages: ["Halfling"] },
  ],
};

const minotaur: SpeciesStatsSource = {
  size: "medium",
  speed: { walk: 30 },
  languages: ["Common", "Minotaur"],
  subraces: [
    { name: "Bhain Kwai", speed: { swim: 25 } },
    { name: "Boghaid" },
  ],
};

describe("findSubrace", () => {
  it("finds by name and treats no name as no subrace", () => {
    expect(findSubrace(minotaur, "Boghaid")?.name).toBe("Boghaid");
    expect(findSubrace(minotaur, "")).toBeNull();
    expect(findSubrace(minotaur, null)).toBeNull();
    expect(findSubrace(minotaur, "Unknown")).toBeNull();
  });
});

describe("effective stats", () => {
  it("takes a deferred size and speed from the subrace", () => {
    expect(effectiveSize(darakhul, "Halfling Heritage")).toBe("small");
    expect(effectiveSpeed(darakhul, "Dwarf Heritage")).toEqual({ walk: 25 });
  });

  it("is the parent's when no subrace is chosen", () => {
    expect(effectiveSize(darakhul)).toBeNull();
    expect(effectiveSpeed(darakhul)).toBeNull();
    expect(effectiveSize(minotaur, "Boghaid")).toBe("medium");
  });

  it("adds a subrace's speed mode to the parent's", () => {
    expect(effectiveSpeed(minotaur, "Bhain Kwai")).toEqual({ walk: 30, swim: 25 });
  });

  it("adds a subrace's languages after the parent's, each once", () => {
    expect(effectiveLanguages(darakhul, "Dwarf Heritage")).toEqual(["Common", "Darakhul", "Dwarvish"]);
    expect(effectiveLanguages({ ...minotaur, subraces: [{ name: "X", languages: ["Common"] }] }, "X")).toEqual([
      "Common",
      "Minotaur",
    ]);
  });
});

describe("speciesHasWalkSpeed", () => {
  it("holds for a species with its own walk speed", () => {
    expect(speciesHasWalkSpeed(minotaur)).toBe(true);
    expect(walkSpeedFromSubrace(minotaur)).toBe(false);
  });

  it("holds when every subrace states one", () => {
    expect(speciesHasWalkSpeed(darakhul)).toBe(true);
    expect(walkSpeedFromSubrace(darakhul)).toBe(true);
  });

  it("fails when one subrace leaves it unstated, or there are no subraces", () => {
    const gap = { ...darakhul, subraces: [...(darakhul.subraces ?? []), { name: "Ravenfolk" }] };
    expect(speciesHasWalkSpeed(gap)).toBe(false);
    expect(speciesHasWalkSpeed({ speed: null, subraces: [] })).toBe(false);
    expect(speciesHasWalkSpeed({ speed: { fly: 30 }, subraces: null })).toBe(false);
  });
});

describe("a species with null languages", () => {
  it("grants none of its own, and still adds its subrace's", () => {
    const noLanguages: SpeciesStatsSource = { ...minotaur, languages: null };
    expect(effectiveLanguages(noLanguages, "")).toEqual([]);
    expect(effectiveLanguages({ ...noLanguages, subraces: [{ name: "S", languages: ["Elvish"] }] }, "S")).toEqual(["Elvish"]);
  });
});

describe("withWalkSpeed", () => {
  const walking = { name: "A", ability_score_increases: null, speed: { walk: 30 } };
  const swimming = { ...walking, speed: { swim: 20 } };

  it("leaves a species with a walking speed alone", () => {
    const fields = { speed: { walk: 25 } };
    expect(withWalkSpeed(fields, null)).toBe(fields);
  });

  it("leaves a species whose every subrace walks alone", () => {
    const fields = { speed: null };
    expect(withWalkSpeed(fields, [walking, walking])).toBe(fields);
  });

  it("adds walk 30 and keeps other modes otherwise", () => {
    expect(withWalkSpeed({ speed: { swim: 25 } }, null).speed).toEqual({ swim: 25, walk: 30 });
    expect(withWalkSpeed({ speed: null }, [walking, swimming]).speed).toEqual({ walk: 30 });
  });
});

describe("subrace display helpers", () => {
  it("reads a size left to the subraces", () => {
    expect(speciesSizeFromSubrace(darakhul)).toBe(true);
    expect(speciesSizeFromSubrace(minotaur)).toBe(false);
  });

  it("labels speeds, leaving out zero and absent modes", () => {
    expect(speedLabels({ walk: 30, fly: 0, swim: 20 })).toEqual(["Walk 30ft", "Swim 20ft"]);
    expect(speedLabels(null)).toEqual([]);
  });

  it("lists a subrace's size (capitalised), speeds and languages", () => {
    expect(subraceStatPills({ name: "H", size: "small", speed: { walk: 25, fly: 0 }, languages: ["Halfling"] }))
      .toEqual(["Small", "Walk 25ft", "Lang: Halfling"]);
    expect(subraceStatPills({ name: "B" })).toEqual([]);
  });
});

describe("setSpeedMode", () => {
  it("sets a mode without touching the others or the input", () => {
    const speed = { walk: 30 };
    expect(setSpeedMode(speed, "fly", "40")).toEqual({ walk: 30, fly: 40 });
    expect(speed).toEqual({ walk: 30 });
  });

  it("removes the mode for an empty, non-numeric, null or negative entry", () => {
    for (const raw of ["", "abc", null, "-5", -5, "-1", -1]) {
      expect(setSpeedMode({ walk: 30, fly: 40 }, "fly", raw)).toEqual({ walk: 30 });
    }
  });

  it("accepts a number as well as text", () => {
    expect(setSpeedMode({}, "swim", 25)).toEqual({ swim: 25 });
  });
});

describe("darkvisionFeet and naturalArmorBase read the species' trait rows (#911 wave 3a)", () => {
  /** What the engine reads of a species whose trait rows carry these effects. */
  function featuresOf(...traits: Array<{ name: string; passive: PassiveEffect[] }>): EngineFeature[] {
    return traits.map((t, i) => ({ feature: { id: `t${i}`, name: t.name }, mechanics: { passive: t.passive } }));
  }
  const sense = (feet: number): PassiveEffect => ({ kind: "sense", sense: "darkvision", feet });

  // Bug caught: reading the range out of the trait's prose by its name, which gave a homebrew "Night Eyes" nothing and an
  // official trait whose text said "120 feet" in a Tiptap mark the wrong number.
  it("is the range of the sense effect, whatever the trait is called", () => {
    expect(darkvisionFeet(featuresOf({ name: "Night Eyes", passive: [sense(90)] }), "2014")).toBe(90);
  });

  it("is zero for a trait named Darkvision that carries no effect: the name is not read", () => {
    expect(darkvisionFeet(featuresOf({ name: "Darkvision", passive: [] }), "2014")).toBe(0);
  });

  it("takes the better range when the species and its subrace both grant one, never the sum", () => {
    expect(darkvisionFeet(featuresOf({ name: "Darkvision", passive: [sense(60)] }, { name: "Superior Darkvision", passive: [sense(120)] }), "2014")).toBe(120);
  });

  it("is zero without any sense effect", () => {
    expect(darkvisionFeet(featuresOf({ name: "Lucky", passive: [] }), "2014")).toBe(0);
    expect(darkvisionFeet([], "2014")).toBe(0);
  });

  // Bug caught: seeding the AC form from a column the species no longer has, so natural armour was never offered.
  it("seeds natural armour from the ac_base effect, and from nothing else", () => {
    const natural: PassiveEffect = { kind: "ac_base", label: "Natural Armor", base: 13, add: [{ kind: "ability", ability: "dex" }], allows_shield: true };
    expect(naturalArmorBase(featuresOf({ name: "Scaled Hide", passive: [natural] }), "2014")).toBe(13);
    expect(naturalArmorBase(featuresOf({ name: "Natural Armor", passive: [] }), "2014")).toBeNull();
    expect(naturalArmorBase([], "2014")).toBeNull();
  });
});

describe("asiToString", () => {
  it("reads the free text a DM typed", () => {
    expect(asiToString({ description: "Two of your choice" })).toBe("Two of your choice");
  });

  it("writes an imported map as +N ABILITY, in order", () => {
    expect(asiToString({ dex: 2, int: 1 })).toBe("+2 DEX, +1 INT");
  });

  it("is an empty string for no increases", () => {
    expect(asiToString(null)).toBe("");
  });
});
