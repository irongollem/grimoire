import { describe, expect, it } from "vitest";
import { sanitizeAbilityIncreases, sanitizeSpeed, speciesInsertFromAi } from "./speciesAi";

const raw = {
  name: "  Ashkin ",
  description: "Born of cinders.\n\nThey run warm.",
  size: "Medium",
  avg_height: "5 ft",
  avg_weight: "150 lb",
  speed: { walk: 33, fly: 400, swim: -10, bogus: 5, climb: "fast" },
  ability_score_increases: { Dexterity: 2, con: 1, luck: 5, wis: 9 },
  traits: [
    { name: "Ember Sight", description: "You see in dim light." },
    { name: "", description: "nameless" },
    { name: "Empty", description: "" },
  ],
  languages: ["Common", "common", "Ignan", ""],
  subraces: [{ name: "Cinder", description: "Ash.", traits: [{ name: "Soot", description: "Dark." }], ability_score_increases: { int: 1 } }],
  natural_armor_ac: 13,
  is_shapeshifter: true,
  tags: ["Fire", "fire", "Planar"],
};
const ctx = { ruleset: "2014" as const, campaignId: "c1" };

describe("speciesInsertFromAi", () => {
  it("keeps ASI and subraces for 2014 and validates the rest", () => {
    const s = speciesInsertFromAi(raw, ctx);
    expect(s.name).toBe("Ashkin");
    expect(s.size).toBe("medium");
    expect(s.speed).toEqual({ walk: 35, fly: 120, swim: 0 });
    expect(s.ability_score_increases).toEqual({ dex: 2, con: 1 });
    expect(s.subraces).toHaveLength(1);
    expect(s.subraces?.[0].ability_score_increases).toEqual({ int: 1 });
    // The one trait the model wrote, the trait its `is_shapeshifter` becomes, and the Natural Armor trait its `natural_armor_ac` becomes.
    expect(s.traits.map((t) => t.name)).toEqual(["Ember Sight", "Shapechanger", "Natural Armor"]);
    expect(s.traits[0]?.mechanics).toEqual({});
    expect(s.languages).toEqual(["Common", "Ignan"]);
    expect(s.tags).toEqual(["fire", "planar"]);
    expect(s).not.toHaveProperty("is_shapeshifter");
    expect(s.traits.filter((t) => t.mechanics.passive?.some((e) => e.kind === "unlocks" && e.system === "disguise"))).toHaveLength(1);
    expect(s.source).toBe("Grimoire:AI");
    expect(s.ruleset).toBe("2014");
    expect(s.campaign_id).toBe("c1");
    expect(s.granted_spells).toEqual([]);
  });

  it("nulls ASI and subraces for 2024", () => {
    const s = speciesInsertFromAi(raw, { ruleset: "2024", campaignId: null });
    expect(s.ability_score_increases).toBeNull();
    expect(s.subraces).toBeNull();
    expect(s.ruleset).toBe("2024");
    expect(s.traits.map((t) => t.name)).toEqual(["Ember Sight", "Shapechanger", "Natural Armor"]);
  });

  it("defaults unknown enums and junk to null", () => {
    const s = speciesInsertFromAi({ name: "X", size: "gargantuan", speed: "fast", natural_armor_ac: 99 }, ctx);
    expect(s.size).toBeNull();
    expect(s.speed).toEqual({ walk: 30 });
    expect(s.description).toBeNull();
    expect(s.traits).toEqual([]);
  });

  it("gives a trait whose words state a darkvision range a sense effect", () => {
    const s = speciesInsertFromAi({ name: "X", traits: [{ name: "Cat Eyes", description: "You have darkvision out to 60 feet." }] }, ctx);
    expect(s.traits[0]!.mechanics).toEqual({ passive: [{ kind: "sense", sense: "darkvision", feet: 60 }] });
  });

  it("keeps a subrace's own size, speed and languages, sanitized", () => {
    const s = speciesInsertFromAi(
      {
        name: "X",
        speed: { walk: 30 },
        subraces: [
          { name: "Small", size: "Small", speed: { walk: 22, swim: 25 }, languages: ["Gnomish", "gnomish", "", "A", "B", "C", "D"] },
          { name: "Plain", size: "huge", speed: "fast", languages: [] },
        ],
      },
      ctx,
    );
    expect(s.subraces?.[0]).toMatchObject({ size: "small", speed: { walk: 20, swim: 25 }, languages: ["Gnomish", "A", "B", "C"] });
    expect(s.subraces?.[1]).not.toHaveProperty("size");
    expect(s.subraces?.[1]).not.toHaveProperty("speed");
    expect(s.subraces?.[1]).not.toHaveProperty("languages");
  });

  it("defaults the walk speed to 30 unless the species or every subrace has one", () => {
    const sub = (walk?: number) => ({ name: walk ? `W${walk}` : "None", ...(walk ? { speed: { walk } } : {}) });
    expect(speciesInsertFromAi({ name: "X", speed: { fly: 30 } }, ctx).speed).toEqual({ fly: 30, walk: 30 });
    expect(speciesInsertFromAi({ name: "X", subraces: [sub(25), sub(30)] }, ctx).speed).toBeNull();
    expect(speciesInsertFromAi({ name: "X", subraces: [sub(25), sub()] }, ctx).speed).toEqual({ walk: 30 });
  });

  it("caps traits at 10, subraces at 4, languages at 6, tags at 6 and a subrace's traits at 6", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => `W${i}`);
    const traits = (n: number) => many(n).map((name) => ({ name, description: "d" }));
    const s = speciesInsertFromAi(
      {
        name: "X",
        traits: traits(12),
        languages: many(8),
        tags: many(8),
        subraces: many(6).map((name) => ({ name, traits: traits(8) })),
      },
      ctx,
    );
    expect(s.traits).toHaveLength(10);
    expect(s.languages).toHaveLength(6);
    expect(s.tags).toHaveLength(6);
    expect(s.subraces).toHaveLength(4);
    expect(s.subraces?.[0].traits).toHaveLength(6);
  });

  it.each([
    [9, null],
    [10, 10],
    [20, 20],
    [21, null],
  ])("makes a natural armor AC from 10 to 20 an ac_base effect on a trait, and nothing outside it (%i -> %s)", (ac, expected) => {
    const passive = speciesInsertFromAi({ name: "X", natural_armor_ac: ac }, ctx).traits.flatMap((t) => t.mechanics.passive ?? []);
    expect(passive).toEqual(
      expected === null ? [] : [{ kind: "ac_base", label: "Natural Armor", base: expected, add: [], allows_shield: true }],
    );
  });

  // Bug caught: a truthy word ("true") read as the model's yes, or the answer lost now that it is no flag on the species.
  const unlocksDisguise = (t: { mechanics: { passive?: { kind: string; system?: string }[] } }) =>
    t.mechanics.passive?.some((e) => e.kind === "unlocks" && e.system === "disguise") === true;

  it("is a shapeshifter only when the model says true, not a truthy word", () => {
    expect(speciesInsertFromAi({ name: "X", is_shapeshifter: "true" }, ctx).traits.some(unlocksDisguise)).toBe(false);
    expect(speciesInsertFromAi({ name: "X", is_shapeshifter: true }, ctx).traits.map((t) => t.name)).toEqual(["Shapechanger"]);
  });

  // Bug caught: the answer became a second trait beside the one the model had already written in those words.
  it("puts the disguise on the trait whose words say it, instead of adding another", () => {
    const s = speciesInsertFromAi(
      { name: "X", is_shapeshifter: true, traits: [{ name: "Faces", description: "You can change your appearance at will." }, { name: "Soot", description: "Dark." }] },
      ctx,
    );
    expect(s.traits.map((t) => [t.name, unlocksDisguise(t)])).toEqual([["Faces", true], ["Soot", false]]);
  });

  it("gives a subrace with no description an empty one", () => {
    expect(speciesInsertFromAi({ name: "X", subraces: [{ name: "Plain" }] }, ctx).subraces?.[0].description).toBe("");
  });

  it("carries provenance and the image", () => {
    const prov = { generatorType: "species_generation", provider: "p", model: "m", generatedAt: "t", edited: false };
    const s = speciesInsertFromAi({ name: "X", ai_provenance: prov }, { ...ctx, imageUrl: "u" });
    expect(s.ai_provenance).toBe(prov);
    expect(s.image_url).toBe("u");
  });
});

describe("sanitizers", () => {
  it("rounds speeds to multiples of five", () => {
    expect(sanitizeSpeed({ walk: 32 })).toEqual({ walk: 30 });
    expect(sanitizeSpeed(null)).toBeNull();
  });
  it("folds numeric bonuses into the text when a rider is present, so the editor keeps them", () => {
    expect(sanitizeAbilityIncreases({ cha: 2, description: " +1 to two others " })).toEqual({
      description: "+2 CHA, +1 to two others",
    });
    expect(sanitizeAbilityIncreases({ description: "+1 to two others" })).toEqual({ description: "+1 to two others" });
    expect(sanitizeAbilityIncreases({ dex: 2, wis: 1 })).toEqual({ dex: 2, wis: 1 });
    expect(sanitizeAbilityIncreases({})).toBeNull();
  });
  it("keeps a 2014 bonus of +1 or +2 and drops +0 and +3", () => {
    expect(sanitizeAbilityIncreases({ str: 0, dex: 1, con: 2, int: 3 })).toEqual({ dex: 1, con: 2 });
  });
  it("ignores a blank rider and keeps the numeric bonuses as they are", () => {
    expect(sanitizeAbilityIncreases({ cha: 2, description: "   " })).toEqual({ cha: 2 });
    expect(sanitizeAbilityIncreases({ cha: 2, description: 5 })).toEqual({ cha: 2 });
  });
});
