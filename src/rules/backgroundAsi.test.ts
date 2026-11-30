import { describe, it, expect } from "vitest";
import {
  abilityBonusesForChoice,
  isValidAsiChoice,
  parseBackgroundAsiChoice,
  originFeatBlockMessage,
  originFeatOptions,
  resolveOriginFeat,
  trioToSaveKeys,
  unresolvedOriginFeatMessage,
  withOriginFeat,
  type BackgroundAsiChoice,
} from "@/rules/backgroundAsi";
import type { AbilityScoreKey } from "@/types/background.types";
import type { ClassFeature } from "@/types/feature.types";

const ACOLYTE_TRIO: AbilityScoreKey[] = ["intelligence", "wisdom", "charisma"];

describe("trioToSaveKeys", () => {
  it("maps full ability names to abbreviated SaveKeys", () => {
    expect(trioToSaveKeys(ACOLYTE_TRIO)).toEqual(["int", "wis", "cha"]);
  });

  it("returns an empty array for null/undefined", () => {
    expect(trioToSaveKeys(null)).toEqual([]);
    expect(trioToSaveKeys(undefined)).toEqual([]);
  });
});

describe("isValidAsiChoice", () => {
  it("accepts a well-formed plus2plus1 choice within the trio", () => {
    const choice: BackgroundAsiChoice = { mode: "plus2plus1", primary: "int", secondary: "wis" };
    expect(isValidAsiChoice(choice, ACOLYTE_TRIO)).toBe(true);
  });

  it("rejects plus2plus1 with the same ability picked twice", () => {
    const choice: BackgroundAsiChoice = { mode: "plus2plus1", primary: "int", secondary: "int" };
    expect(isValidAsiChoice(choice, ACOLYTE_TRIO)).toBe(false);
  });

  it("rejects plus2plus1 with an ability outside the trio", () => {
    const choice: BackgroundAsiChoice = { mode: "plus2plus1", primary: "int", secondary: "str" };
    expect(isValidAsiChoice(choice, ACOLYTE_TRIO)).toBe(false);
  });

  it("rejects an incomplete plus2plus1 choice", () => {
    expect(isValidAsiChoice({ mode: "plus2plus1", primary: "int" }, ACOLYTE_TRIO)).toBe(false);
  });

  it("accepts plus1plus1plus1 with no per-ability picks required", () => {
    expect(isValidAsiChoice({ mode: "plus1plus1plus1" }, ACOLYTE_TRIO)).toBe(true);
  });

  it("rejects any choice when the trio is malformed", () => {
    expect(isValidAsiChoice({ mode: "plus1plus1plus1" }, ["intelligence", "wisdom"])).toBe(false);
  });

  it("rejects any choice when the trio has more than three abilities", () => {
    expect(isValidAsiChoice({ mode: "plus1plus1plus1" }, ["strength", "dexterity", "constitution", "wisdom"])).toBe(false);
  });

  it("rejects a null choice", () => {
    expect(isValidAsiChoice(null, ACOLYTE_TRIO)).toBe(false);
  });
});

// 2024 PHB background ASI: +2/+1 or +1/+1/+1 across the background's three listed abilities
describe("abilityBonusesForChoice", () => {
  it("splits +2/+1 across the chosen abilities", () => {
    const choice: BackgroundAsiChoice = { mode: "plus2plus1", primary: "cha", secondary: "wis" };
    expect(abilityBonusesForChoice(choice, ACOLYTE_TRIO)).toEqual({ cha: 2, wis: 1 });
  });

  it("gives +1 to all three trio abilities in plus1plus1plus1 mode", () => {
    expect(abilityBonusesForChoice({ mode: "plus1plus1plus1" }, ACOLYTE_TRIO)).toEqual({
      int: 1, wis: 1, cha: 1,
    });
  });

  it("returns no bonuses for an incomplete choice", () => {
    expect(abilityBonusesForChoice({ mode: "plus2plus1", primary: "int" }, ACOLYTE_TRIO)).toEqual({});
  });

  it("returns no bonuses when there is no choice at all", () => {
    expect(abilityBonusesForChoice(null, ACOLYTE_TRIO)).toEqual({});
  });
});

describe("parseBackgroundAsiChoice", () => {
  it("round-trips a valid stored choice", () => {
    const raw = { mode: "plus2plus1", primary: "int", secondary: "wis" };
    expect(parseBackgroundAsiChoice(raw)).toEqual({ mode: "plus2plus1", primary: "int", secondary: "wis" });
  });

  it("rejects an unrecognised mode", () => {
    expect(parseBackgroundAsiChoice({ mode: "plus3" })).toBeNull();
  });

  it("drops an unrecognised ability key rather than trusting it", () => {
    expect(parseBackgroundAsiChoice({ mode: "plus2plus1", primary: "not-an-ability" })).toEqual({
      mode: "plus2plus1", primary: undefined, secondary: undefined,
    });
  });

  it("rejects non-object input", () => {
    expect(parseBackgroundAsiChoice(null)).toBeNull();
    expect(parseBackgroundAsiChoice("plus2plus1")).toBeNull();
    expect(parseBackgroundAsiChoice(undefined)).toBeNull();
  });
});

describe("resolveOriginFeat", () => {
  const magicInitiate: ClassFeature = {
    id: "feat-1", user_id: null, campaign_id: null,
    name: "Magic Initiate", description: null,
    kind: "feat", feat_category: "origin", prerequisites: null, repeatable: true,
    ability_increase: null, mechanics: {},
    source: "srd-2024", prerequisite: null, tags: [], open5e_import: true,
    created_at: "", updated_at: "", conceptual_key: "magic_initiate",
  };

  it("finds the feat row by the id the background holds and keeps the variant", () => {
    const resolved = resolveOriginFeat({ feature_id: "feat-1", variant: "Cleric" }, [magicInitiate]);
    expect(resolved?.feature).toBe(magicInitiate);
    expect(resolved?.originFeat.variant).toBe("Cleric");
  });

  // Bug caught: a lookup by spelling. A homebrew feat renamed to something unlike its key is still the grant.
  it("finds a renamed feat: the id is the link, the name plays no part", () => {
    const renamed: ClassFeature = { ...magicInitiate, id: "h1", name: "Hedge-Witch's Primer", conceptual_key: "something_else", user_id: "u1" };
    expect(resolveOriginFeat({ feature_id: "h1", variant: null }, [magicInitiate, renamed])?.feature).toBe(renamed);
  });

  it("returns feature: null (not the whole result) when no readable row has the id", () => {
    const resolved = resolveOriginFeat({ feature_id: "gone", variant: null }, [magicInitiate]);
    expect(resolved).not.toBeNull();
    expect(resolved?.feature).toBeNull();
  });

  it("returns null only when there is no origin feat at all", () => {
    expect(resolveOriginFeat(null, [magicInitiate])).toBeNull();
  });

  it("does not take a row that is not a feat, even under the id", () => {
    const feature: ClassFeature = { ...magicInitiate, kind: "feature" };
    expect(resolveOriginFeat({ feature_id: "feat-1", variant: null }, [feature])?.feature).toBeNull();
  });
});

describe("originFeatOptions", () => {
  const base: ClassFeature = {
    id: "x", user_id: null, campaign_id: null, name: "Alert", description: null,
    kind: "feat", feat_category: "origin", prerequisites: null, repeatable: false,
    ability_increase: null, mechanics: {}, source: null, prerequisite: null, tags: [], open5e_import: false,
    created_at: "", updated_at: "", ruleset: "2024",
  };

  // Bug caught: a picker over every feat, offering a General feat or the 2014 feat of the same name as an origin feat.
  it("offers only origin feats of the edition", () => {
    const options = originFeatOptions([
      { ...base, id: "origin24", name: "Skilled" },
      { ...base, id: "general24", name: "Grappler", feat_category: "general" },
      { ...base, id: "origin14", name: "Alert", ruleset: "2014" },
      { ...base, id: "feature24", name: "Rage", kind: "feature" },
      { ...base, id: "any", name: "Hedge Lore", ruleset: null },
    ], "2024");
    expect(options.map((f) => f.id)).toEqual(["any", "origin24"]);
  });

  // Bug caught: the picker asked for category "origin" while the migration also linked feats of no category (homebrew),
  // so a background's linked homebrew feat could not be picked again.
  it("offers a feat of no category, as the migration resolves them", () => {
    const options = originFeatOptions([{ ...base, id: "homebrew", name: "Hedge Lore", feat_category: null }], "2024");
    expect(options.map((f) => f.id)).toEqual(["homebrew"]);
  });
});

describe("originFeatBlockMessage", () => {
  const feat = { id: "f1", kind: "feat" } as ClassFeature;

  // Bug caught: a cleared grant (origin_feat null, name kept in origin_feat_unresolved) blocked nothing, so a character
  // was made without the feat its background grants.
  it("blocks a background whose grant was cleared, naming the feat, even while feats load", () => {
    const bg = { origin_feat: null, origin_feat_unresolved: "Skilled" };
    expect(originFeatBlockMessage(bg, [feat])).toContain("Skilled");
    expect(originFeatBlockMessage(bg, undefined)).toContain("Skilled");
  });

  it("blocks an id no readable feat has, and waits for the feats to load", () => {
    const bg = { origin_feat: { feature_id: "gone", variant: null }, origin_feat_unresolved: null };
    expect(originFeatBlockMessage(bg, [feat])).toBe(unresolvedOriginFeatMessage());
    expect(originFeatBlockMessage(bg, undefined)).toBeNull();
  });

  it("does not block a resolved feat or a background that grants none", () => {
    expect(originFeatBlockMessage({ origin_feat: { feature_id: "f1", variant: null }, origin_feat_unresolved: null }, [feat])).toBeNull();
    expect(originFeatBlockMessage({ origin_feat: null, origin_feat_unresolved: null }, [feat])).toBeNull();
  });
});

describe("withOriginFeat", () => {
  it("records the id, puts it in feats first and keeps the variant", () => {
    const out = withOriginFeat({ feats: ["levelfeat"] }, { featId: "alert", variant: "Wizard" });
    expect(out).toEqual({ feats: ["alert", "levelfeat"], origin_feat_id: "alert", origin_feat_variant: "Wizard" });
  });

  it("swaps the previous origin feat out and leaves other feats alone", () => {
    const before = { feats: ["alert", "levelfeat"], origin_feat_id: "alert", origin_feat_variant: "Wizard" };
    const out = withOriginFeat(before, { featId: "skilled", variant: null });
    expect(out).toEqual({ feats: ["skilled", "levelfeat"], origin_feat_id: "skilled" });
  });

  it("takes the origin feat back when there is no next one", () => {
    const out = withOriginFeat({ feats: ["alert"], origin_feat_id: "alert", fighting_style: ["x"] }, null);
    expect(out).toEqual({ fighting_style: ["x"] });
  });

  it("removes only the first occurrence of an id also taken at a level", () => {
    const out = withOriginFeat({ feats: ["alert", "alert"], origin_feat_id: "alert" }, null);
    expect(out).toEqual({ feats: ["alert"] });
  });
});
