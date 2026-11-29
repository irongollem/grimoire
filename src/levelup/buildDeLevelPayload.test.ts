import { describe, expect, it } from "vitest";
import type { CharacterClass } from "@/types/multiclass.types";
import type { LevelChoiceEntry, PartyMember } from "@/types/party.types";
import { buildDeLevelPayload } from "./buildDeLevelPayload";

const member = {
  level: 4, max_hp: 30, current_hp: 30, hit_dice_remaining: 4, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10,
  spell_slots: [], class_resources: {}, class_choices: {},
  tool_proficiencies: ["Thieves' Tools", "Lute"], languages: ["Common", "Elvish"],
  skill_proficiencies: { nature: "proficient", stealth: "proficient" }, weapon_masteries: [],
  level_choices: {
    2: { feature_spells: ["old"], record: { choices: {}, abilityIncreases: {}, feats: [], swaps: {} } },
    4: {},
  },
} as unknown as PartyMember;

const classRow = { id: "cc1", class_name: "Rogue", levels: 4, is_primary: true } as unknown as CharacterClass;

function entry(extra: Partial<LevelChoiceEntry>): LevelChoiceEntry {
  return {
    class_name: "Rogue", class_definition_id: "d", is_new_class: false, hp_gained: 6,
    record: { choices: {}, abilityIncreases: {}, feats: [], swaps: {} },
    skills: {}, masteries: { added: [], removed: [] }, ...extra,
  };
}

const run = (e: LevelChoiceEntry) =>
  buildDeLevelPayload({
    member, entry: e, classRow, characterClasses: [classRow], ruleset: "2024", rowCasting: () => null, classResources: {},
  });

describe("buildDeLevelPayload records", () => {
  // Bug caught (#1309): the HP taken back was recomputed from today's scores, so a CON edited since the level
  // changed what came off. The record says what the level added, and exactly that comes off.
  it("takes back exactly the HP the level recorded, whatever the scores are now", () => {
    const conRaised = { ...member, con: 16 } as PartyMember;
    const { memberUpdate } = buildDeLevelPayload({
      member: conRaised, entry: entry({ hp_gained: 10, record: { choices: {}, abilityIncreases: { con: 2 }, feats: [], swaps: {} } }),
      classRow, characterClasses: [classRow], ruleset: "2024", rowCasting: () => null, classResources: {},
    });
    expect(memberUpdate.max_hp).toBe(20);
  });

  // Bug caught (#1309): a subclass option chosen at a level stayed on the class row after the level went.
  it("clears the subclass option the level chose, and only then", () => {
    expect(run(entry({ subclass_variant: "Air" })).classOp).toMatchObject({ clear_subclass_variant: true });
    expect(run(entry({})).classOp).toMatchObject({ clear_subclass_variant: false });
  });
});

describe("buildDeLevelPayload feature grants", () => {
  it("removes exactly the tools and languages the level granted, and reverts the granted skill", () => {
    const { memberUpdate } = run(
      entry({ granted_profs: { tools: ["Lute"], languages: ["Elvish"] }, skills: { nature: { from: null, to: "proficient" } } }),
    );
    expect(memberUpdate.tool_proficiencies).toEqual(["Thieves' Tools"]);
    expect(memberUpdate.languages).toEqual(["Common"]);
    expect(memberUpdate.skill_proficiencies).toEqual({ stealth: "proficient" });
  });

  it("leaves tools and languages alone when nothing was granted", () => {
    const { memberUpdate } = run(entry({}));
    expect(memberUpdate).not.toHaveProperty("languages");
    expect(memberUpdate).not.toHaveProperty("tool_proficiencies");
  });

  it("deletes the spells the level's features added, but not ones an earlier level added too", () => {
    expect(run(entry({ feature_spells: ["new", "old"] })).spellIds).toEqual(["new"]);
  });
});

describe("buildDeLevelPayload follows the levels spent, not the character's level", () => {
  // Level 9 with 4 unspent: five levels sit on class rows, so the last spent level is 5.
  const holding = {
    ...member,
    level: 9, unspent_levels: 4, hit_dice_remaining: 9,
    level_choices: { 4: { feature_spells: ["old"] }, 5: {} },
  } as unknown as PartyMember;
  const fiveRogue = { id: "cc1", class_name: "Rogue", levels: 5, is_primary: true } as unknown as CharacterClass;
  const runHolding = () =>
    buildDeLevelPayload({
      member: holding, entry: entry({}), classRow: fiveRogue, characterClasses: [fiveRogue], ruleset: "2024",
      rowCasting: () => null, classResources: {},
    });

  it("never sends level: the database derives it from the rows", () => {
    // Fails on a payload that writes `level`: the column does not exist and the write is rejected.
    expect(runHolding().memberUpdate).not.toHaveProperty("level");
  });

  it("removes the level_choices key of the last spent level and keeps the others", () => {
    expect(Object.keys(runHolding().memberUpdate.level_choices as object)).toEqual(["4"]);
  });

  it("drops the proficiency bonus to the one for spent - 1 and clamps hit dice to it", () => {
    const { memberUpdate } = runHolding();
    expect(memberUpdate.proficiency_bonus).toBe(2); // level 4
    expect(memberUpdate.hit_dice_remaining).toBe(4); // 9 held dice, clamped to the 4 levels that remain
  });
});

describe("buildDeLevelPayload saving throws", () => {
  const holder = { ...member, saving_throw_proficiencies: ["wis", "str", "dex"] } as unknown as PartyMember;
  const runWith = (e: LevelChoiceEntry) =>
    buildDeLevelPayload({
      member: holder, entry: e, classRow, characterClasses: [classRow], ruleset: "2024", rowCasting: () => null, classResources: {},
    }).memberUpdate;

  // Bug caught (#1309): taking back a first class left its saving throws on the character.
  it("removes exactly the saves the level recorded, and keeps one the character held before", () => {
    expect(runWith(entry({ saves: ["str", "dex"] })).saving_throw_proficiencies).toEqual(["wis"]);
  });

  // Bug caught (#1309): a de-level of a level with no saves wrote the column anyway, wiping saves from another source.
  it("leaves the column out of the update when the level recorded none", () => {
    expect(runWith(entry({}))).not.toHaveProperty("saving_throw_proficiencies");
  });
});
