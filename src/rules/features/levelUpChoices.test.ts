import { describe, expect, it } from "vitest";
import type { ClassFeature } from "@/types/feature.types";
import type { GrantedFeature } from "./characterFeatures";
import { parseMechanics } from "./mechanics";
import type { ChoicePick, FeatureMechanics } from "./mechanics.types";
import {
  abilityDeltaFor,
  applyAbilityScoreIncreases,
  applyLevelChoices,
  choicesDue,
  optionsFor,
  swapsAvailableOnSheet,
  swapCandidates,
  swapsOffered,
  swapsTakenOnSheet,
  withSwap,
  type LevelChoiceRecord,
  type OptionContext,
  resolveSpellLists,
} from "./levelUpChoices";

function feat(id: string, name: string, extra: Partial<ClassFeature> = {}): ClassFeature {
  return { id, name, kind: "feat", mechanics: {}, ruleset: "2024", feat_category: "general", repeatable: false, prerequisites: null, ability_increase: null, ...extra } as unknown as ClassFeature;
}
function granted(id: string, name: string, mechanics: FeatureMechanics, className: string, levelsGained: number[], classLevel: number, key?: string): GrantedFeature {
  const feature = { id, name, kind: "feature", mechanics, conceptual_key: key ?? null } as unknown as ClassFeature;
  return { feature, mechanics: parseMechanics(mechanics).mechanics, grant: { kind: "class", className, subclassName: null, classLevel, levelsGained }, scalingValue: null };
}

const invocations = granted("inv", "Eldritch Invocations", {
  choices: [{ key: "eldritch_invocations", label: "Invocations", pick: { kind: "option", set: "eldritch_invocation" }, count: { kind: "known", values: { "2": 2, "5": 3, "7": 4 } }, replace_on_level_up: true }],
}, "Warlock", [2], 5);
const expertise = (levels: number[], lvl: number) => granted("exp", "Expertise", {
  choices: [{ key: "expertise", label: "Expertise", pick: { kind: "expertise", thieves_tools: true }, count: { kind: "per_grant", amount: 2 }, replace_on_level_up: false }],
}, "Rogue", levels, lvl);
const asi = (levels: number[], lvl: number, className = "Fighter") => granted("asi", "Ability Score Improvement", {
  choices: [{ key: "asi", label: "ASI", pick: { kind: "asi_or_feat" }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false }],
}, className, levels, lvl);

const base = { characterLevelAfter: 5, classChoices: {} };

describe("choicesDue", () => {
  // SRD 5.1 "Warlock" class table: invocations known 2 at 2nd, 3 at 5th; one may be swapped at each level
  it("Warlock 4 to 5 owes one invocation and may replace one", () => {
    const due = choicesDue({ ...base, granted: [invocations], className: "Warlock", fromLevel: 4, toLevel: 5, classChoices: { eldritch_invocations: ["A", "B"] } });
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ picks: 1, replaceAllowed: true, existing: ["A", "B"] });
  });

  it("offers replace-only when the known total did not change", () => {
    const due = choicesDue({ ...base, granted: [invocations], className: "Warlock", fromLevel: 5, toLevel: 6, classChoices: { eldritch_invocations: ["A", "B", "C"] } });
    expect(due).toMatchObject([{ picks: 0, replaceAllowed: true }]);
  });

  it("a class that did not level owes no replacement either, and a replacement needs a pick to replace and a live choice", () => {
    const known = { eldritch_invocations: ["A", "B"] };
    expect(choicesDue({ ...base, granted: [invocations], className: "Warlock", fromLevel: 5, toLevel: 5, classChoices: known })).toEqual([]);
    expect(choicesDue({ ...base, granted: [invocations], className: "Warlock", fromLevel: 5, toLevel: 6, classChoices: {} })).toEqual([]);
    // Level 1 lists no invocation count yet, so there is nothing to swap.
    expect(choicesDue({ ...base, granted: [invocations], className: "Warlock", fromLevel: 0, toLevel: 1, characterLevelAfter: 1, classChoices: known })).toEqual([]);
  });

  it("the origin feat's own choice is asked at creation only", () => {
    const skilled: GrantedFeature = {
      feature: feat("skilled", "Skilled"),
      mechanics: { choices: [{ key: "skilled", label: "Skills", pick: { kind: "skill", from: [] }, count: { kind: "per_grant", amount: 3 }, replace_on_level_up: false }] },
      grant: { kind: "feat", via: "origin", atLevel: null },
      scalingValue: null,
    };
    expect(choicesDue({ granted: [skilled], className: "Fighter", fromLevel: 0, toLevel: 1, characterLevelAfter: 1, classChoices: {} })).toMatchObject([{ picks: 3 }]);
    expect(choicesDue({ granted: [skilled], className: "Fighter", fromLevel: 3, toLevel: 4, characterLevelAfter: 4, classChoices: {} })).toEqual([]);
  });

  // SRD 5.1 "Rogue" Expertise: two skills at 1st level and two more at 6th
  it("Rogue owes 2 expertise at creation and 2 more at 6", () => {
    expect(choicesDue({ ...base, granted: [expertise([1], 1)], className: "Rogue", fromLevel: 0, toLevel: 1, characterLevelAfter: 1 })[0].picks).toBe(2);
    expect(choicesDue({ ...base, granted: [expertise([1, 6], 6)], className: "Rogue", fromLevel: 5, toLevel: 6, characterLevelAfter: 6 })[0].picks).toBe(2);
  });

  it("owes nothing when the class did not level or another class levelled", () => {
    expect(choicesDue({ ...base, granted: [expertise([1], 5)], className: "Rogue", fromLevel: 5, toLevel: 5 })).toEqual([]);
    expect(choicesDue({ ...base, granted: [expertise([1, 6], 6)], className: "Fighter", fromLevel: 5, toLevel: 6 })).toEqual([]);
  });

  it("Fighter 3 to 4 owes one asi_or_feat; 2024 Fighter 18 to 19 owes one epic boon", () => {
    expect(choicesDue({ ...base, granted: [asi([4], 4)], className: "Fighter", fromLevel: 3, toLevel: 4 })[0].picks).toBe(1);
    const boon = granted("boon", "Epic Boon", {
      choices: [{ key: "epic_boon", label: "Epic Boon", pick: { kind: "feat", categories: ["epic_boon"] }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false }],
    }, "Fighter", [19], 19);
    const due = choicesDue({ ...base, granted: [boon], className: "Fighter", fromLevel: 18, toLevel: 19, characterLevelAfter: 19 });
    expect(due).toMatchObject([{ picks: 1, choice: { pick: { kind: "feat" } } }]);
  });

  it("asks a feat's own choice the level it is taken, reading a legacy string as a pick", () => {
    const skilled: GrantedFeature = {
      feature: feat("skilled", "Skilled"),
      mechanics: { choices: [{ key: "skilled", label: "Skills", pick: { kind: "skill", from: [] }, count: { kind: "per_grant", amount: 3 }, replace_on_level_up: false }] },
      grant: { kind: "feat", via: "level", atLevel: 4 },
      scalingValue: null,
    };
    const due = choicesDue({ granted: [skilled], className: "Fighter", fromLevel: 3, toLevel: 4, characterLevelAfter: 4, classChoices: { skilled: "stealth" } });
    expect(due).toMatchObject([{ picks: 3, existing: ["stealth"] }]);
    expect(choicesDue({ granted: [skilled], className: "Fighter", fromLevel: 4, toLevel: 5, characterLevelAfter: 5, classChoices: {} })).toEqual([]);
  });
});

const scores = { str: 12, dex: 12, con: 10, int: 10, wis: 10, cha: 10 };
const ctx = (over: Partial<OptionContext> = {}): OptionContext => ({
  ruleset: "2024", className: "Fighter", classLevel: 4, characterLevel: 4, abilityScores: scores, skills: {},
  canCastSpells: false, armorProficiencies: new Set(), hasFightingStyleFeature: false, existing: [], takenFeatIds: [],
  feats: [], metamagic: [], wildShapeForms: [], masteryWeapons: [], infusions: [], spells: [], spellListVariant: null, ...over,
});

describe("optionsFor", () => {
  // Bug: infusions stored by name (or offered ungated), so a rename breaks the pick and a level-2 Artificer could take
  // a level-6 infusion. TCoE: each infusion names the Artificer level it needs. App convention: stored as the row id.
  it("offers each infusion by row id, name-sorted, locked below its own level", () => {
    const infusions = [
      { id: "id-b", name: "Replicate Magic Item", min_level: 2 },
      { id: "id-a", name: "Homunculus Servant", min_level: 6 },
    ];
    const options = optionsFor({ kind: "option", set: "artificer_infusion" }, ctx({ className: "Artificer", classLevel: 2, infusions }));
    expect(options).toEqual([
      { value: "id-a", label: "Homunculus Servant", unavailable: "Level 6" },
      { value: "id-b", label: "Replicate Magic Item", unavailable: null },
    ]);
  });

  // SRD 5.1 "Paladin" Fighting Style: Defense, Dueling, Great Weapon Fighting, Protection (no Archery)
  it("a Paladin's 2014 fighting styles exclude Archery", () => {
    const options = optionsFor({ kind: "option", set: "fighting_style" }, ctx({ ruleset: "2014", className: "Paladin" }));
    // What is stored is the key; the label is the display name.
    expect(options.map((o) => o.value)).toEqual(["defense", "dueling", "great-weapon-fighting", "protection"]);
    expect(options.map((o) => o.label)).toEqual(["Defense", "Dueling", "Great Weapon Fighting", "Protection"]);
  });

  // Bug caught: a species' trait offered where a feat is picked (a "dedicated" row treated as free), so a player could take
  // Powerful Build at level 4. The kind is the marker; a dedicated row is never a feat option, whatever it is called.
  it("never offers a species trait or a background feature as a feat, even one that looks like a feat", () => {
    const trait = feat("t", "Tough", { kind: "species_trait" as never, feat_category: null });
    const background = feat("b", "Alert", { kind: "background_feature" as never, feat_category: "origin" });
    const real = feat("f", "Lucky");
    const offered = optionsFor({ kind: "feat", categories: null }, ctx({ feats: [trait, background, real] })).map((o) => o.value);
    expect(offered).toEqual(["f"]);
  });

  it("Grappler 2024 is unavailable at Str 12 Dex 12 with the book's wording", () => {
    const grappler = feat("g", "Grappler", { prerequisites: { abilities: { any_of: { str: 13, dex: 13 } } } });
    const [o] = optionsFor({ kind: "feat", categories: ["general"] }, ctx({ feats: [grappler] }));
    expect(o.unavailable).toBe("Strength or Dexterity 13");
    const [ok] = optionsFor({ kind: "feat", categories: ["general"] }, ctx({ feats: [grappler], abilityScores: { ...scores, str: 13 } }));
    expect(ok.unavailable).toBeNull();
  });

  it("a non-repeatable feat already taken is unavailable; a repeatable one is not; other editions and categories drop out", () => {
    const feats = [feat("a", "Alert"), feat("t", "Tough", { repeatable: true }), feat("o", "Old", { ruleset: "2014" }), feat("e", "Boon", { feat_category: "epic_boon" })];
    const out = optionsFor({ kind: "feat", categories: ["general"] }, ctx({ feats, takenFeatIds: ["a", "t"] }));
    expect(out.map((o) => [o.value, o.unavailable])).toEqual([["a", "Already taken"], ["t", null]]);
  });

  it("an invocation is available at exactly its minimum level, not one below", () => {
    // "Mire the Mind" is a level 5 invocation with no other prerequisite.
    const at = (classLevel: number) => optionsFor({ kind: "option", set: "eldritch_invocation" }, ctx({ classLevel })).find((o) => o.value === "Mire the Mind")?.unavailable;
    expect(at(5)).toBeNull();
    expect(at(4)).toBe("Level 5");
  });

  it("a pact invocation is not blocked while the Pact Boon is not known", () => {
    const out = optionsFor({ kind: "option", set: "eldritch_invocation" }, ctx({ classLevel: 9 }));
    expect(out.find((o) => o.value === "Thirsting Blade")?.unavailable).toBeNull();
  });

  it("2024 fighting styles are feats, so the 2024 option list is empty", () => {
    expect(optionsFor({ kind: "option", set: "fighting_style" }, ctx({ ruleset: "2024" }))).toEqual([]);
  });

  it("expertise offers Thieves' Tools only when the feature allows it", () => {
    const out = optionsFor({ kind: "expertise", thieves_tools: false }, ctx({ skills: { stealth: "proficient" } }));
    expect(out.map((o) => o.value)).toEqual(["stealth"]);
  });

  it("expertise lists proficient, not-yet-expert skills plus Thieves' Tools", () => {
    const out = optionsFor({ kind: "expertise", thieves_tools: true }, ctx({ skills: { stealth: "proficient", arcana: "expertise", history: "none" } }));
    expect(out.map((o) => o.value)).toEqual(["stealth", "thieves_tools"]);
  });

  it("skills exclude proficiencies already held; chosen values are marked", () => {
    const out = optionsFor({ kind: "skill", from: ["stealth", "arcana"] }, ctx({ skills: { arcana: "proficient" } }));
    expect(out.map((o) => o.value)).toEqual(["stealth"]);
    const marked = optionsFor({ kind: "option", set: "favored_terrain" }, ctx({ ruleset: "2014", existing: ["Coast"] }));
    expect(marked.find((o) => o.value === "Coast")?.unavailable).toBe("Already chosen");
  });

  it("invocations respect the class level and a checkable pact", () => {
    const out = optionsFor({ kind: "option", set: "eldritch_invocation" }, ctx({ classLevel: 9, pactBoon: "Pact of the Tome" }));
    const blade = out.find((o) => o.unavailable === "Pact of the Blade");
    expect(blade).toBeDefined();
    expect(out.find((o) => o.value === "Agonizing Blast")?.unavailable).toBeNull();
    expect(out.some((o) => o.unavailable?.startsWith("Level"))).toBe(true);
  });

  it("asi_or_feat is not an option list", () => {
    expect(optionsFor({ kind: "asi_or_feat" }, ctx())).toEqual([]);
  });
});

describe("level records", () => {
  const record: LevelChoiceRecord = {
    choices: { eldritch_invocations: { added: ["D", "E"], removed: ["B"] }, expertise: { added: ["stealth"], removed: [] } },
    abilityIncreases: { str: 2 },
    feats: ["tough"],
    swaps: { primeval_awareness: "natural" },
  };

  it("applying a record swaps the replaced picks in place and appends the new ones, leaving the input alone", () => {
    const before = { eldritch_invocations: ["A", "B", "C"], feats: ["alert"], feature_swaps: { other: "x" }, unrelated: 1 };
    const applied = applyLevelChoices(before, record);
    expect(applied.eldritch_invocations).toEqual(["A", "D", "C", "E"]);
    expect(applied.feats).toEqual(["alert", "tough"]);
    expect(applied.feature_swaps).toEqual({ other: "x", primeval_awareness: "natural" });
    expect(before.eldritch_invocations).toEqual(["A", "B", "C"]);
  });

  it("a feat's increase is the capped delta: a score already at the cap gains nothing", () => {
    const f = feat("x", "Boon", { ability_increase: { abilities: ["str", "dex"], amount: 1, split: false, max: 20 } });
    const s = { ...scores, str: 20 };
    expect(abilityDeltaFor(s, f, { primary: "str" })).toEqual({});
    const delta = abilityDeltaFor(s, f, { primary: "dex" });
    expect(delta).toEqual({ dex: 1 });
    expect(applyAbilityScoreIncreases(s, delta)).toEqual({ ...s, dex: s.dex + 1 });
  });
});

describe("swapsOffered", () => {
  const natural = { id: "natural", name: "Primal Awareness", kind: "feature", mechanics: { replaces: "primeval_awareness", replaces_class: "Ranger" } } as unknown as ClassFeature;
  const prim = granted("prim", "Primeval Awareness", {}, "Ranger", [3], 3, "primeval_awareness");
  const input = { candidates: [natural], granted: [prim], className: "Ranger", fromLevel: 2, toLevel: 3, classChoices: {}, optionalRuleOn: true, ruleset: "2014" as const };

  it("offers the swap at the level the replaced feature is gained", () => {
    expect(swapsOffered(input)).toMatchObject([{ replacedKey: "Ranger:primeval_awareness", replacementId: "natural" }]);
  });
  it("offers nothing for a feature another class gained", () => {
    expect(swapsOffered({ ...input, className: "Druid" })).toEqual([]);
  });
  it("offers nothing when the rule is off, already swapped, or the level passed earlier", () => {
    expect(swapsOffered({ ...input, optionalRuleOn: false })).toEqual([]);
    expect(swapsOffered({ ...input, classChoices: { feature_swaps: { "Ranger:primeval_awareness": "natural" } } })).toEqual([]);
    expect(swapsOffered({ ...input, fromLevel: 3, toLevel: 4 })).toEqual([]);
  });
  it("offers nothing to a 2024 character, whose book has no such swaps", () => {
    expect(swapsOffered({ ...input, ruleset: "2024" })).toEqual([]);
  });
});

describe("swaps from the sheet", () => {
  const natural = { id: "natural", name: "Primal Awareness", kind: "feature", mechanics: { replaces: "primeval_awareness", replaces_class: "Ranger" } } as unknown as ClassFeature;
  const primeval = { id: "prim", name: "Primeval Awareness", kind: "feature", mechanics: {}, conceptual_key: "primeval_awareness" } as unknown as ClassFeature;
  // A level 5 Ranger who gained Primeval Awareness at 3, past the level up that offered it.
  const prim = granted("prim", "Primeval Awareness", {}, "Ranger", [3], 5, "primeval_awareness");
  const input = { candidates: [natural], granted: [prim], classChoices: {}, optionalRuleOn: true, ruleset: "2014" as const };

  it("offers a feature gained at an earlier level (a level 3 Ranger who already has Primeval Awareness)", () => {
    expect(swapsAvailableOnSheet(input)).toMatchObject([{ replacedKey: "Ranger:primeval_awareness", replacedFeatureName: "Primeval Awareness", replacementId: "natural" }]);
  });
  it("offers nothing once swapped, with the rule off, or for a 2024 character", () => {
    expect(swapsAvailableOnSheet({ ...input, classChoices: { feature_swaps: { "Ranger:primeval_awareness": "natural" } } })).toEqual([]);
    expect(swapsAvailableOnSheet({ ...input, optionalRuleOn: false })).toEqual([]);
    expect(swapsAvailableOnSheet({ ...input, ruleset: "2024" })).toEqual([]);
  });
  it("offers nothing for a feature the character does not have", () => {
    expect(swapsAvailableOnSheet({ ...input, granted: [] })).toEqual([]);
  });
  const rangerTable = [{ class_name: "Ranger", ruleset: "2014" as const, features: { "3": ["prim"] } }];
  const taken = { feature_swaps: { "Ranger:primeval_awareness": "natural" } };
  it("lists the swaps taken, naming the feature given up, so one can be undone", () => {
    expect(swapsTakenOnSheet({ features: [natural, primeval], classes: rangerTable, classChoices: taken, ruleset: "2014" })).toMatchObject([
      { replacedKey: "Ranger:primeval_awareness", replacedFeatureName: "Primeval Awareness", replacementName: "Primal Awareness" },
    ]);
    expect(swapsTakenOnSheet({ features: [natural, primeval], classes: rangerTable, classChoices: {}, ruleset: "2014" })).toEqual([]);
  });
  // Bug: a key shared by two classes (fighting-style) offered a Ranger option to a Paladin and applied to both.
  it("offers a Ranger option only against the Ranger's feature, not a Paladin's with the same key", () => {
    const paladinPrim = granted("pprim", "Paladin Awareness", {}, "Paladin", [3], 5, "primeval_awareness");
    expect(swapsAvailableOnSheet({ ...input, granted: [paladinPrim] })).toEqual([]);
    const both = swapsAvailableOnSheet({ ...input, granted: [paladinPrim, prim] });
    expect(both).toMatchObject([{ replacedKey: "Ranger:primeval_awareness", replacedFeatureId: "prim" }]);
  });
  it("a swap taken for one class does not hide the same key on another class", () => {
    const other = { ...natural, id: "n2", mechanics: { replaces: "primeval_awareness", replaces_class: "Paladin" } } as unknown as ClassFeature;
    const paladinPrim = granted("pprim", "Paladin Awareness", {}, "Paladin", [3], 5, "primeval_awareness");
    expect(swapsAvailableOnSheet({ ...input, candidates: [natural, other], granted: [prim, paladinPrim], classChoices: taken })).toMatchObject([
      { replacedKey: "Paladin:primeval_awareness", replacementId: "n2" },
    ]);
  });
  it("offers nothing at level up for an optional feature of another class", () => {
    const paladinOption = { ...natural, mechanics: { replaces: "primeval_awareness", replaces_class: "Paladin" } } as unknown as ClassFeature;
    expect(swapsOffered({ candidates: [paladinOption], granted: [granted("prim", "P", {}, "Ranger", [3], 3, "primeval_awareness")], className: "Ranger", fromLevel: 2, toLevel: 3, classChoices: {}, optionalRuleOn: true, ruleset: "2014" })).toEqual([]);
  });
  // Bug: "Back to X" named the first feature with the same key, whatever its class or edition.
  it("names the replaced feature from the swap's own class and edition", () => {
    const paladinPrim = { id: "pprim", name: "Paladin Awareness", kind: "feature", mechanics: {}, conceptual_key: "primeval_awareness", ruleset: "2014" } as unknown as ClassFeature;
    const ranger2024 = { ...primeval, id: "prim24", name: "Ranger 2024", ruleset: "2024" } as unknown as ClassFeature;
    const rangerPrim = { ...primeval, ruleset: "2014" } as unknown as ClassFeature;
    const classes = [
      { class_name: "Paladin", ruleset: "2014" as const, features: { "3": ["pprim"] } },
      { class_name: "Ranger", ruleset: "2014" as const, features: { "3": ["prim"] } },
      { class_name: "Ranger", ruleset: "2024" as const, features: { "3": ["prim24"] } },
    ];
    const [swap] = swapsTakenOnSheet({ features: [paladinPrim, ranger2024, natural, rangerPrim], classes, classChoices: taken, ruleset: "2014" });
    expect(swap.replacedFeatureName).toBe("Primeval Awareness");
  });
  // Bug: a swap whose rows could not be read was dropped, so the player could not undo it.
  it("still lists a swap whose rows cannot be read, with generic names and the key to undo it", () => {
    expect(swapsTakenOnSheet({ features: [], classes: [], classChoices: taken, ruleset: "2014" })).toEqual([
      { replacedKey: "Ranger:primeval_awareness", replacedFeatureName: "the original feature", replacementName: "An optional feature" },
    ]);
  });
  it("sets and removes one swap and leaves every other class_choices key alone", () => {
    const before = { feats: ["f"], feature_swaps: { other: "o" } };
    const taken = withSwap(before, "primeval_awareness", "natural");
    expect(taken).toEqual({ feats: ["f"], feature_swaps: { other: "o", primeval_awareness: "natural" } });
    expect(withSwap(taken, "primeval_awareness", null)).toEqual(before);
  });
});

describe("resolveSpellLists", () => {
  const pick: Extract<ChoicePick, { kind: "spell" }> = { kind: "spell", lists: ["Cleric", "Druid", "Wizard"], level: 0, free_cast: false };
  it("a single list is that list", () => {
    expect(resolveSpellLists({ ...pick, lists: ["Wizard"] }, "Cleric")).toEqual(["Wizard"]);
  });
  it("a variant picks its list, ignoring case", () => {
    expect(resolveSpellLists(pick, "druid")).toEqual(["Druid"]);
  });
  it("no variant, or one that names no list, is the union", () => {
    expect(resolveSpellLists(pick, null)).toEqual(["Cleric", "Druid", "Wizard"]);
    expect(resolveSpellLists(pick, "Bard")).toEqual(["Cleric", "Druid", "Wizard"]);
  });
});

describe("optionsFor spell picks", () => {
  const spells = [
    { id: "s1", name: "Light", level: 0, classes: ["Cleric", "Wizard"] },
    { id: "s2", name: "Druidcraft", level: 0, classes: ["Druid"] },
    { id: "s3", name: "Bless", level: 1, classes: ["Cleric"] },
    { id: "s4", name: "Fire Bolt", level: 0, classes: ["Wizard"] },
    { id: "s5", name: "Loose", level: 0, classes: null },
  ];
  const pick: Extract<ChoicePick, { kind: "spell" }> = { kind: "spell", lists: ["Cleric", "Druid", "Wizard"], level: 0, free_cast: false };

  it("filters by level and list, sorted by name", () => {
    expect(optionsFor(pick, ctx({ spells })).map((o) => o.label)).toEqual(["Druidcraft", "Fire Bolt", "Light"]);
    expect(optionsFor({ ...pick, level: 1 }, ctx({ spells })).map((o) => o.value)).toEqual(["s3"]);
  });
  it("a school-limited pick with no list offers that school's spells of the level from any class's list (Fey Touched)", () => {
    const pool = [
      { id: "d1", name: "Detect Magic", level: 1, school: "divination", classes: ["Cleric", "Wizard"] },
      { id: "e1", name: "Charm Person", level: 1, school: "enchantment", classes: ["Bard"] },
      { id: "v1", name: "Magic Missile", level: 1, school: "evocation", classes: ["Wizard"] },
      { id: "d2", name: "Locate Object", level: 2, school: "divination", classes: ["Bard"] },
      { id: "d3", name: "Classless Omen", level: 1, school: "Divination", classes: null },
      { id: "n1", name: "No School", level: 1, classes: ["Wizard"] },
    ];
    const fey: Extract<ChoicePick, { kind: "spell" }> = { kind: "spell", lists: [], level: 1, free_cast: true, schools: ["divination", "enchantment"] };
    expect(optionsFor(fey, ctx({ spells: pool })).map((o) => o.value)).toEqual(["e1", "d3", "d1"]);
    // Without schools the same open pick offers every school of the level.
    const { schools: _schools, ...open } = fey;
    // Charm Person, Classless Omen, Detect Magic, Magic Missile, No School.
    expect(optionsFor(open, ctx({ spells: pool })).map((o) => o.value)).toEqual(["e1", "d3", "d1", "v1", "n1"]);
  });
  it("schools still respect named lists", () => {
    const pool = [
      { id: "d1", name: "Detect Magic", level: 1, school: "divination", classes: ["Cleric"] },
      { id: "d2", name: "Identify", level: 1, school: "divination", classes: ["Wizard"] },
    ];
    const pick: Extract<ChoicePick, { kind: "spell" }> = { kind: "spell", lists: ["Wizard"], level: 1, free_cast: false, schools: ["divination"] };
    expect(optionsFor(pick, ctx({ spells: pool })).map((o) => o.value)).toEqual(["d2"]);
  });
  it("narrows to the variant's list", () => {
    expect(optionsFor(pick, ctx({ spells, spellListVariant: "Wizard" })).map((o) => o.value)).toEqual(["s4", "s1"]);
  });
});

describe("swapCandidates", () => {
  const row = (id: string, user_id: string | null, book: string | null, mechanics: object) =>
    ({ id, name: id, kind: "feature", user_id, source_document_key: book, conceptual_key: id, mechanics }) as unknown as ClassFeature;
  const replaces = { replaces: "favored_enemy", replaces_class: "Ranger" };

  // Bug caught: a table that never enabled Grimoire Options was offered its alternatives whenever the rule was on (#1296).
  it("offers an official alternative only from a book the table has enabled", () => {
    const official = row("foe", null, "grimoire-options", replaces);
    expect(swapCandidates([official], ["grimoire-options"]).map((f) => f.id)).toEqual(["foe"]);
    expect(swapCandidates([official], ["srd-2014"])).toEqual([]);
  });

  // Bug caught: the book gate hid a DM's own alternative, which has no book to enable.
  it("always offers the table's own alternative", () => {
    expect(swapCandidates([row("mine", "dm", null, replaces)], []).map((f) => f.id)).toEqual(["mine"]);
  });

  it("offers nothing that replaces nothing", () => {
    expect(swapCandidates([row("plain", null, "grimoire-options", {})], ["grimoire-options"])).toEqual([]);
  });
});
