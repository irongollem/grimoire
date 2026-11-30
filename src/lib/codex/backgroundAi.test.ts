import { describe, expect, it } from "vitest";
import { backgroundInsertFromAi, sanitizeAbilityTrio, sanitizeSkills } from "./backgroundAi";
import type { ClassFeature } from "@/types/feature.types";

const magicInitiate: ClassFeature = {
  id: "feat-mi", user_id: null, campaign_id: null, name: "Magic Initiate", description: null,
  kind: "feat", feat_category: "origin", prerequisites: null, repeatable: true, ability_increase: null, mechanics: {},
  source: "srd-2024", prerequisite: null, tags: [], open5e_import: true, created_at: "", updated_at: "",
  conceptual_key: "magic_initiate", ruleset: "2024",
};
const FEATS = [magicInitiate];

const raw = {
  name: "Lamplighter",
  description: "You kept the lamps lit.",
  skill_proficiencies: ["insight", "Sleight of Hand", "Basket Weaving", "Stealth"],
  tool_proficiencies: ["Thieves' Tools", "Smith's Tools", "Nonsense"],
  languages: ["Elvish", "Klingon", "Dwarvish", "Gnomish"],
  equipment: "A lantern.\n\nTen gold.",
  feature_name: "Night Rounds",
  feature_description: "You know the alleys.",
  feat_grant_name: "Magic Initiate (Cleric)",
  feat_grant_description: "Two cantrips.",
  asi_ability_trio: ["Wisdom", "dexterity", "charisma"],
  suggested_characteristics: "Trait.",
  tags: ["City", "city"],
};

describe("backgroundInsertFromAi", () => {
  it("shapes a 2014 background: feature yes, feat and trio no", () => {
    const b = backgroundInsertFromAi(raw, { ruleset: "2014", feats: FEATS });
    expect(b.skill_proficiencies).toEqual(["Insight", "Sleight of Hand"]);
    expect(b.feature).toMatchObject({ name: "Night Rounds", mechanics: {} });
    expect(b.feature?.description).not.toBe("");
    expect(b.origin_feat).toBeNull();
    expect(b.origin_feat_unresolved).toBeNull();
    expect(b.asi_ability_trio).toBeNull();
    // Two proficiencies between tools and languages, never more.
    expect(b.tool_proficiencies).toEqual(["Thieves' Tools", "Smith's Tools"]);
    expect(b.languages).toEqual([]);
    expect(b.source).toBe("Grimoire:AI");
    expect(b.ruleset).toBe("2014");
    expect(b.tags).toEqual(["city"]);
  });

  it("shapes a 2024 background: feat, trio and one tool, no feature", () => {
    const b = backgroundInsertFromAi(raw, { ruleset: "2024", feats: FEATS });
    expect(b.feature).toBeNull();
    // The model's spelling is resolved to the feat row here; what is stored is its id.
    expect(b.origin_feat).toEqual({ feature_id: "feat-mi", variant: "Cleric" });
    expect(b.origin_feat_unresolved).toBeNull();
    expect(b.asi_ability_trio).toEqual(["wisdom", "dexterity", "charisma"]);
    expect(b.tool_proficiencies).toEqual(["Thieves' Tools"]);
    expect(b.languages).toEqual([]);
  });

  // Bug caught: storing the model's spelling of a feat no row matches, which nothing can ever resolve.
  it("clears an origin feat no row matches and records the name for the DM", () => {
    const b = backgroundInsertFromAi({ ...raw, feat_grant_name: "Lamplighter's Luck" }, { ruleset: "2024", feats: FEATS });
    expect(b.origin_feat).toBeNull();
    expect(b.origin_feat_unresolved).toBe("Lamplighter's Luck");
  });

  it("gives a 2014 background with one tool a language for its second proficiency", () => {
    const b = backgroundInsertFromAi(
      { ...raw, tool_proficiencies: ["Thieves' Tools"] },
      { ruleset: "2014", feats: FEATS },
    );
    expect(b.tool_proficiencies).toEqual(["Thieves' Tools"]);
    expect(b.languages).toEqual(["Elvish"]);
  });

  it("keeps at most six distinct tags, in lower case", () => {
    const b = backgroundInsertFromAi({ name: "X", tags: ["A", "a", "b", "c", "d", "e", "f", "g"] }, { ruleset: "2014", feats: FEATS });
    expect(b.tags).toEqual(["a", "b", "c", "d", "e", "f"]);
  });

  it("lists a tool once even when the model repeats it", () => {
    const b = backgroundInsertFromAi({ name: "X", tool_proficiencies: ["Thieves' Tools", "thieves' tools"] }, { ruleset: "2014", feats: FEATS });
    expect(b.tool_proficiencies).toEqual(["Thieves' Tools"]);
  });

  it("returns empty collections for junk", () => {
    const b = backgroundInsertFromAi({ name: "X" }, { ruleset: "2024", feats: FEATS });
    expect(b.skill_proficiencies).toEqual([]);
    expect(b.asi_ability_trio).toBeNull();
    expect(b.description).toBeNull();
  });
});

describe("sanitizers", () => {
  it("requires exactly three distinct abilities", () => {
    expect(sanitizeAbilityTrio(["strength", "strength", "wisdom"])).toBeNull();
    expect(sanitizeAbilityTrio(["strength", "wisdom"])).toBeNull();
    expect(sanitizeAbilityTrio(["a", "b", "c"])).toBeNull();
    expect(sanitizeAbilityTrio(["strength", "wisdom", "charisma", "dexterity"])).toBeNull();
    expect(sanitizeAbilityTrio("strength")).toBeNull();
  });
  it("caps skills at two", () => {
    expect(sanitizeSkills(["arcana", "history", "religion"])).toEqual(["Arcana", "History"]);
  });
  it("reads a skill by its key as well as its label, and never lists one twice", () => {
    expect(sanitizeSkills(["animal_handling"])).toEqual(["Animal Handling"]);
    expect(sanitizeSkills(["Arcana", "arcana", "history"])).toEqual(["Arcana", "History"]);
  });
});
