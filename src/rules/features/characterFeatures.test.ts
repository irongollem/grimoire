import { describe, expect, it } from "vitest";
import type { ClassFeature } from "@/types/feature.types";
import type { FeatureEffect, FeatureMechanics } from "./mechanics.types";
import { DEFENSE_EFFECT } from "./catalogue/passives";
import {
  poolLabel,
  actionsByActivation,
  chosenFeatAbility,
  activeToggles,
  damageRidersFor,
  featIdsOf,
  featureIdsNeeded,
  grantedFeatures,
  mapsUnlock,
  poolHolder,
  poolLevel,
  resourcePools,
  type GrantedClassInput,
} from "./characterFeatures";

function feature(id: string, name: string, mechanics: FeatureMechanics, kind: "feature" | "feat" = "feature"): ClassFeature {
  return { id, name, kind, mechanics } as unknown as ClassFeature;
}

const sneak = feature("sneak", "Sneak Attack", {
  scaling: { label: "Sneak Attack", values: { "1": "1d6", "3": "2d6", "5": "3d6" } },
  riders: [{ label: "Sneak Attack", dice: { kind: "scaling" }, applies_to: "finesse_or_ranged", once_per_turn: true }],
});
const asi = feature("asi", "Ability Score Improvement", {});
const actionSurge = feature("surge", "Action Surge", {
  activation: "special",
  uses: { key: "action_surge", label: "Action Surge", amount: { kind: "by_level", values: { "2": 1, "17": 2 } }, recharge: "short", pool: false },
});
const channelCleric = feature("cd_cleric", "Channel Divinity", {
  uses: { key: "channel_divinity", label: "Channel Divinity", amount: { kind: "by_level", values: { "2": 1, "6": 2, "18": 3 } }, recharge: "short", pool: false },
});
const channelPaladin = feature("cd_paladin", "Channel Divinity (Paladin)", {
  uses: { key: "channel_divinity", label: "Channel Divinity", amount: { kind: "by_level", values: { "3": 1 } }, recharge: "short", pool: false },
});
const bardic = feature("bardic", "Bardic Inspiration", {
  activation: "bonus_action",
  uses: { key: "bardic_inspiration", label: "Bardic Inspiration", amount: { kind: "ability_mod", ability: "cha", min: 1 }, recharge: "long", recharge_from: { level: 5, recharge: "short" }, pool: false },
});
const rage = feature("rage", "Rage", {
  activation: "bonus_action",
  toggle: { key: "rage", label: "Rage", ends_on: "long_rest" },
  uses: { key: "rage", label: "Rage", amount: { kind: "unlimited_from", level: 20, below: { kind: "by_level", values: { "1": 2, "3": 3, "6": 4, "12": 5, "17": 6 } } }, recharge: "long", short_rest_regain: 1, pool: false },
  riders: [{ label: "Rage", dice: { kind: "fixed", expression: "+2" }, applies_to: "melee_strength", once_per_turn: false, requires_toggle: "rage" }],
});
const cunning = feature("cunning", "Cunning Action", {
  activation: "bonus_action",
  actions: [{ name: "Dash", activation: "bonus_action" }, { name: "Stunning", activation: "action", spends: { key: "ki", amount: 1 } }],
});
const grappler = feature("grappler", "Grappler", {}, "feat");
const tough = feature("tough", "Tough", {}, "feat");

const byId = (...fs: ClassFeature[]) => new Map(fs.map((f) => [f.id, f]));
const klass = (over: Partial<GrantedClassInput>): GrantedClassInput => ({
  className: "Rogue", subclassName: null, levels: 5, classMap: null, subclassMap: null, ...over,
});
const base = { classChoices: {}, levelChoices: {}, characterLevel: 5 };
const scores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
const ctx = (over: Partial<typeof scores> = {}, characterLevel = 5) => ({ proficiencyBonus: 3, abilityScores: { ...scores, ...over }, characterLevel });

describe("grantedFeatures", () => {
  it("a Rogue 5 has one Sneak Attack at 3d6 and the ASI gained at 4", () => {
    const out = grantedFeatures({
      ...base,
      classes: [klass({ classMap: { "1": ["sneak"], "4": ["asi"], "8": ["asi"] } })],
      featuresById: byId(sneak, asi),
    });
    expect(out).toHaveLength(2);
    const s = out[0];
    expect(s.scalingValue).toBe("3d6");
    expect(s.grant).toMatchObject({ kind: "class", levelsGained: [1] });
    expect(out[1].grant).toMatchObject({ levelsGained: [4] });
  });

  it("collects every level a repeated id is gained at", () => {
    const out = grantedFeatures({ ...base, classes: [klass({ levels: 9, classMap: { "4": ["asi"], "8": ["asi"] } })], featuresById: byId(asi) });
    expect(out).toHaveLength(1);
    expect(out[0].grant).toMatchObject({ levelsGained: [4, 8] });
  });

  it("keeps class and subclass grants separate and skips unresolvable ids", () => {
    const out = grantedFeatures({
      ...base,
      classes: [klass({ classMap: { "1": ["sneak", "missing"] }, subclassMap: { "3": ["cunning"] }, subclassName: "Thief" })],
      featuresById: byId(sneak, cunning),
    });
    expect(out.map((g) => g.grant.kind)).toEqual(["class", "subclass"]);
  });

  it("lists a repeatable feat taken twice as two entries, with the origin feat marked", () => {
    const out = grantedFeatures({
      classes: [],
      featuresById: byId(tough, grappler),
      classChoices: { feats: ["tough", "grappler", "tough"], origin_feat_id: "tough" },
      levelChoices: { "4": { asi: { feat_id: "grappler" } }, "8": { asi: { feat_id: "tough" } } },
      characterLevel: 8,
    });
    expect(out).toHaveLength(3);
    expect(out[0].grant).toEqual({ kind: "feat", via: "origin", atLevel: null });
    const level = out.slice(1).map((g) => g.grant);
    expect(level).toContainEqual({ kind: "feat", via: "level", atLevel: 4 });
    expect(level).toContainEqual({ kind: "feat", via: "level", atLevel: 8 });
  });

  // Telekinetic: each time the feat is taken, its level's record says which ability it raised
  it("gives a feat the ability its own level's record names, so a feat taken twice keeps both", () => {
    const out = grantedFeatures({
      classes: [],
      featuresById: byId(tough),
      classChoices: { feats: ["tough", "tough"] },
      levelChoices: {
        "4": { record: { feats: ["tough"], featAbilityChoices: { tough: "int" } } },
        "8": { record: { feats: ["tough"], featAbilityChoices: { tough: "cha" } } },
      },
      characterLevel: 8,
    });
    expect(out.map((g) => g.featAbility)).toEqual(["int", "cha"]);
  });

  it("leaves a feat without an ability when its level has none recorded, or an origin feat", () => {
    const out = grantedFeatures({
      classes: [],
      featuresById: byId(tough, grappler),
      classChoices: { feats: ["tough", "grappler"], origin_feat_id: "tough" },
      levelChoices: { "4": { record: { featAbilityChoices: { tough: "int" }, feats: ["grappler"] } } },
      characterLevel: 4,
    });
    expect(out[0].featAbility).toBeUndefined();
    expect(out[1].featAbility).toBeUndefined();
  });

  it("ignores a stored ability that is not one", () => {
    expect(chosenFeatAbility({ featAbilityChoices: { tough: "luck" } }, "tough")).toBeNull();
    expect(chosenFeatAbility({ featAbilityChoices: "int" }, "tough")).toBeNull();
    expect(chosenFeatAbility(null, "tough")).toBeNull();
    // A level whose feat has no ability recorded (an older level, or one where the score was not asked for).
    expect(chosenFeatAbility({ feats: ["tough"] }, "tough")).toBeNull();
    expect(chosenFeatAbility({ featAbilityChoices: { tough: "wis" } }, "tough")).toBe("wis");
  });

  it("carries the ability onto the feat's action entries", () => {
    const shove = feature("shove", "Telekinetic", { activation: "bonus_action", effect: { kind: "save", save: { ability: "str", dc_ability: "feat_ability_increase", success: "none" } } }, "feat");
    const granted = grantedFeatures({
      classes: [],
      featuresById: byId(shove),
      classChoices: { feats: ["shove"] },
      levelChoices: { "4": { record: { feats: ["shove"], featAbilityChoices: { shove: "wis" } } } },
      characterLevel: 4,
    });
    const entry = actionsByActivation(granted, 4).bonus_action[0];
    expect(entry.featAbility).toBe("wis");
    expect(actionsByActivation(grantedFeatures({ classes: [], featuresById: byId(shove), classChoices: { feats: ["shove"] }, levelChoices: {}, characterLevel: 4 }), 4).bonus_action[0].featAbility).toBeNull();
  });

  it("ignores a feats value that is not a string array", () => {
    const out = grantedFeatures({ ...base, classes: [], featuresById: byId(tough), classChoices: { feats: [1, "tough"] } });
    expect(out).toEqual([]);
  });
});

describe("alternative class feature swaps", () => {
  const prim = { ...feature("prim", "Primeval Awareness", {}), conceptual_key: "primeval_awareness" } as ClassFeature;
  const natural = feature("natural", "Primal Awareness", { replaces: "primeval_awareness" });
  const ranger = klass({ className: "Ranger", levels: 3, classMap: { "3": ["prim", "natural"] } });

  it("keeps the original and ignores an unswapped optional feature", () => {
    const out = grantedFeatures({ ...base, classes: [ranger], featuresById: byId(prim, natural) });
    expect(out.map((g) => g.feature.id)).toEqual(["prim"]);
  });

  it("a Ranger 3 with a swap shows the replacement at level 3 and not the original", () => {
    const classChoices = { feature_swaps: { "Ranger:primeval_awareness": "natural" } };
    const out = grantedFeatures({
      ...base,
      classChoices,
      classes: [klass({ className: "Ranger", levels: 3, classMap: { "3": ["prim"] } })],
      featuresById: byId(prim, natural),
    });
    expect(out.map((g) => g.feature.id)).toEqual(["natural"]);
    expect(out[0].grant).toMatchObject({ levelsGained: [3] });
    expect(featureIdsNeeded([ranger], classChoices)).toContain("natural");
  });
});

describe("featureIdsNeeded", () => {
  it("gathers class, subclass and feat ids once", () => {
    const ids = featureIdsNeeded([klass({ classMap: { "1": ["a"], "4": ["a"] }, subclassMap: { "3": ["b"] } })], { feats: ["c", "a"] });
    expect(ids.sort()).toEqual(["a", "b", "c"]);
  });
});

describe("resourcePools", () => {
  const grant = (features: ClassFeature[], classes: GrantedClassInput[], characterLevel: number) =>
    grantedFeatures({ ...base, characterLevel, classes, featuresById: byId(...features) });

  // SRD 5.1 "Fighter" Action Surge: one use, two from 17th level
  it("Fighter 17 has 2 Action Surge uses", () => {
    const g = grant([actionSurge], [klass({ className: "Fighter", levels: 17, classMap: { "2": ["surge"] } })], 17);
    expect(resourcePools(g, ctx({}, 17))[0]).toMatchObject({ key: "action_surge", max: 2 });
  });

  // PHB 2014 "Multiclassing" (Channel Divinity): the feature gained again gives no additional uses
  it("Cleric 6 / Paladin 3 share one Channel Divinity pool at the larger max", () => {
    const g = grant(
      [channelCleric, channelPaladin],
      [klass({ className: "Cleric", levels: 6, classMap: { "2": ["cd_cleric"] } }), klass({ className: "Paladin", levels: 3, classMap: { "3": ["cd_paladin"] } })],
      9,
    );
    const pools = resourcePools(g, ctx({}, 9));
    expect(pools).toHaveLength(1);
    expect(pools[0].max).toBe(2);
    expect(pools[0].sources).toEqual(["Channel Divinity", "Channel Divinity (Paladin)"]);
  });

  // PHB 2014 "Multiclassing" (Channel Divinity): gaining a feature again gives no additional uses, so a shared pool keeps the better of its sources
  it("a shared pool with an unlimited source is unlimited, whichever feature is listed first", () => {
    const unlimitedRage = feature("rage_u", "Primal Fury", {
      uses: { key: "rage", label: "Rage", amount: { kind: "unlimited_from", level: 1, below: { kind: "fixed", value: 1 } }, recharge: "long", pool: false },
    });
    const g = grant(
      [rage, unlimitedRage],
      [klass({ className: "Barbarian", levels: 3, classMap: { "1": ["rage"] } }), klass({ className: "Fury", levels: 3, classMap: { "1": ["rage_u"] } })],
      6,
    );
    expect(resourcePools(g, ctx({}, 6))[0].max).toBe("unlimited");
  });

  // Fails if a ranger below 10th is shown "0 / 0 Tireless": Deft Explorer's uses are 0 until 10th level, so there is no pool to show yet.
  it("a pool with no uses at this level is left out until a level gives it some", () => {
    const deft = feature("deft", "Deft Explorer", {
      uses: { key: "tireless", label: "Tireless", amount: { kind: "by_level", values: { "1": 0, "10": 4 } }, recharge: "long", pool: false },
    });
    const at = (level: number) => resourcePools(grant([deft], [klass({ className: "Ranger", levels: level, classMap: { "1": ["deft"] } })], level), ctx({}, level));
    expect(at(9)).toEqual([]);
    expect(at(10)[0]).toMatchObject({ key: "tireless", max: 4 });
  });

  it("a shared pool regains the larger short-rest amount of its sources", () => {
    const strongRage = feature("rage_s", "Strong Rage", {
      uses: { key: "rage", label: "Rage", amount: { kind: "fixed", value: 1 }, recharge: "long", short_rest_regain: 2, pool: false },
    });
    const g = grant(
      [rage, strongRage],
      [klass({ className: "Barbarian", levels: 3, classMap: { "1": ["rage"] } }), klass({ className: "Fury", levels: 3, classMap: { "1": ["rage_s"] } })],
      6,
    );
    expect(resourcePools(g, ctx({}, 6))[0].shortRestRegain).toBe(2);
  });

  // SRD 5.1 "Bard" Bardic Inspiration (Charisma modifier uses) and Font of Inspiration (short rest from 5th)
  it("Bard 5 with Cha 16 has 3 Bardic Inspiration, back on a short rest", () => {
    const g = grant([bardic], [klass({ className: "Bard", levels: 5, classMap: { "1": ["bardic"] } })], 5);
    expect(resourcePools(g, ctx({ cha: 16 }))[0]).toMatchObject({ max: 3, recharge: "short" });
  });

  it("Bard 4 still recharges on a long rest", () => {
    const g = grant([bardic], [klass({ className: "Bard", levels: 4, classMap: { "1": ["bardic"] } })], 4);
    expect(resourcePools(g, ctx({ cha: 16 }, 4))[0].recharge).toBe("long");
  });

  // SRD 5.1 "Barbarian" Rage: unlimited rages at 20th level
  it("Barbarian 20 Rage is unlimited", () => {
    const g = grant([rage], [klass({ className: "Barbarian", levels: 20, classMap: { "1": ["rage"] } })], 20);
    const pools = resourcePools(g, ctx({}, 20));
    expect(pools[0].max).toBe("unlimited");
  });
});

describe("actionsByActivation", () => {
  it("lists sub-actions in place of a feature that only groups them, and the toggle key", () => {
    const g = grantedFeatures({ ...base, classes: [klass({ classMap: { "1": ["cunning", "rage"] } })], featuresById: byId(cunning, rage) });
    const acts = actionsByActivation(g, 5);
    expect(acts.bonus_action.map((a) => a.name)).toEqual(["Dash", "Rage"]);
    expect(acts.bonus_action.find((a) => a.name === "Dash")?.isSubAction).toBe(true);
    expect(acts.bonus_action.find((a) => a.name === "Rage")?.toggleKey).toBe("rage");
    expect(acts.action[0]).toMatchObject({ name: "Stunning", spends: { key: "ki", amount: 1 } });
  });

  const thunder: FeatureEffect = {
    kind: "save",
    save: { ability: "con", dc_ability: "cha", success: "none" },
    dice: { "3": "1d6", "10": "2d6" },
    damage_type: "thunder",
  };

  // Bug caught: a switch that names no action listed nowhere, so its effects could never be turned on.
  it("lists a feature with a switch but no activation under special", () => {
    const shell = feature("shell", "Shell Up", { toggle: { key: "shell_up", label: "Shell Up", ends_on: "short_rest" } });
    const g = grantedFeatures({ ...base, classes: [klass({ classMap: { "1": ["shell"] } })], featuresById: byId(shell) });
    expect(actionsByActivation(g, 5).special).toMatchObject([{ name: "Shell Up", toggleKey: "shell_up" }]);
  });

  it("lists a feature with an effect but no activation under special, carrying its effect and granting class", () => {
    const psychic = feature("psychic", "Psychic Blades", { effect: thunder });
    const g = grantedFeatures({ ...base, classes: [klass({ className: "Bard", levels: 12, classMap: { "1": ["psychic"] } })], featuresById: byId(psychic) });
    const acts = actionsByActivation(g, 12);
    expect(acts.special).toHaveLength(1);
    expect(acts.special[0]).toMatchObject({ name: "Psychic Blades", effect: thunder, effectLevel: 12, className: "Bard", isSubAction: false });
  });

  it("carries a sub-action's effect, and lists a grouping feature that also has its own effect", () => {
    const cannon = feature("cannon", "Eldritch Cannon", {
      effect: thunder,
      actions: [{ name: "Flamethrower", activation: "action", effect: { ...thunder, damage_type: "fire" } }],
    });
    const g = grantedFeatures({ ...base, classes: [klass({ className: "Artificer", levels: 5, classMap: { "1": ["cannon"] } })], featuresById: byId(cannon) });
    const acts = actionsByActivation(g, 5);
    expect(acts.special.map((a) => a.name)).toEqual(["Eldritch Cannon"]);
    const flame = acts.action.find((a) => a.name === "Flamethrower");
    expect(flame).toMatchObject({ isSubAction: true, className: "Artificer", effectLevel: 5 });
    expect(flame?.effect?.damage_type).toBe("fire");
  });

  it("spends a feature's own use when it is used, unless it names another cost; a sub-action costs only what it names", () => {
    const own = { key: "surge", label: "Action Surge", amount: { kind: "fixed", value: 1 }, recharge: "short", pool: false } as const;
    const surge = feature("surge", "Action Surge", { activation: "special", uses: own });
    const eye = feature("eye", "The Third Eye", {
      uses: { ...own, key: "third_eye", label: "The Third Eye" },
      actions: [{ name: "Darkvision", activation: "action" }, { name: "Free", activation: "action", spends: { key: "ki", amount: 2 } }],
    });
    const hands = feature("hands", "Lay on Hands", { activation: "action", uses: { ...own, key: "lay_on_hands", pool: true } });
    const g = grantedFeatures({ ...base, classes: [klass({ classMap: { "1": ["surge", "eye", "hands"] } })], featuresById: byId(surge, eye, hands) });
    const acts = actionsByActivation(g, 5);
    expect(acts.special.find((a) => a.name === "Action Surge")?.spends).toEqual({ key: "surge", amount: 1 });
    expect(acts.action.find((a) => a.name === "Darkvision")?.spends).toBeNull();
    expect(acts.action.find((a) => a.name === "Free")?.spends).toEqual({ key: "ki", amount: 2 });
    // A feature that groups sub-actions is still not listed of its own.
    expect(acts.action.some((a) => a.name === "The Third Eye")).toBe(false);
    // A pool is spent in chosen amounts: nothing is assumed.
    expect(acts.action.find((a) => a.name === "Lay on Hands")?.spends).toBeNull();
  });

  it("reads a feat's effect at the character's level, with no granting class", () => {
    const talent = feature("talent", "Fey Touched", { activation: "action", effect: thunder }, "feat");
    const g = grantedFeatures({ ...base, classes: [], featuresById: byId(talent), classChoices: { feats: ["talent"] }, characterLevel: 8 });
    expect(actionsByActivation(g, 8).action[0]).toMatchObject({ className: null, effectLevel: 8 });
  });
});

describe("riders and toggles", () => {
  const g = grantedFeatures({ ...base, classes: [klass({ className: "Barbarian", classMap: { "1": ["rage", "sneak"] } })], featuresById: byId(rage, sneak) });
  const melee = { kind: "weapon", melee: true, finesse: false, ranged: false, usesStrength: true, hands: 1, otherWeapon: false } as const;
  const bow = { kind: "weapon", melee: false, finesse: false, ranged: true, usesStrength: false, hands: 1, otherWeapon: false } as const;

  it("activeToggles reads <key>_active", () => {
    expect([...activeToggles({ rage_active: true, ki_active: false, other: true })]).toEqual(["rage"]);
  });

  it("offers Rage for a melee Strength weapon only while raging", () => {
    expect(damageRidersFor(g, melee, new Set()).map((r) => r.rider.label)).toEqual([]);
    expect(damageRidersFor(g, melee, new Set(["rage"])).map((r) => r.rider.label)).toEqual(["Rage"]);
  });

  it("does not offer Rage for a ranged weapon but does offer Sneak Attack at its scaling", () => {
    const offered = damageRidersFor(g, bow, new Set(["rage"]));
    expect(offered.map((r) => r.rider.label)).toEqual(["Sneak Attack"]);
    expect(offered[0].dice).toBe("3d6");
  });
});

describe("poolLabel", () => {
  it("names a pool the character lacks in capitalised words, never the raw key (it printed 'channel divinity not available')", () => {
    expect(poolLabel([], "channel_divinity")).toBe("Channel Divinity");
  });
});

describe("fighting styles and given features", () => {
  const fighter: GrantedClassInput = { className: "Fighter", subclassName: null, levels: 3, classMap: null, subclassMap: null };
  const grant = (classChoices: Record<string, unknown>, classes = [fighter], extra: ClassFeature[] = []) =>
    grantedFeatures({ classes, featuresById: new Map(extra.map((f) => [f.id, f])), classChoices, levelChoices: {}, characterLevel: 3 });

  // Bug caught: a chosen style reaching no resolver (Defense was found by name in the AC code), so Archery and Defense did nothing for the sheet or the fight.
  it("a chosen fighting style is a feature granted by the class that offers it, carrying the style's effects", () => {
    const got = grant({ fighting_style: ["defense", "archery"] });
    expect(got.map((g) => [g.feature.id, g.feature.name])).toEqual([["option:fighting_style:defense", "Defense"], ["option:fighting_style:archery", "Archery"]]);
    expect(got[0]!.grant).toMatchObject({ kind: "class", className: "Fighter", classLevel: 3 });
    expect(got[0]!.mechanics.passive).toEqual([DEFENSE_EFFECT]);
    expect(got[1]!.mechanics.passive).toEqual([{ kind: "d20_bonus", test: { roll: "attack", weapon: "ranged", with: "weapon" }, add: [{ kind: "flat", value: 2 }] }]);
  });

  // RULE Dueling, Great Weapon Fighting, Two-Weapon Fighting (SRD 5.1 "Fighting Style"). Bug caught: the three styles granted as bare names, so a Dueling fighter lost the +2,
  // a Great Weapon Fighter kept its 1s and the two-weapon fighter never added the modifier to the second attack.
  it("grants Dueling's rider, Great Weapon Fighting's dice rule and Two-Weapon Fighting's effect", () => {
    const got = grant({ fighting_style: ["dueling", "great-weapon-fighting", "two-weapon-fighting"] });
    const [dueling, gwf, twf] = got;
    expect(dueling!.mechanics.riders).toEqual([{ label: "Dueling", dice: { kind: "fixed", expression: "2" }, applies_to: "one_handed_alone", once_per_turn: false, auto: true }]);
    expect(gwf!.mechanics.weapon_dice).toEqual([{ applies_to: "melee_two_hands", which: "weapon", reroll_up_to: 2 }]);
    expect(twf!.mechanics.passive).toEqual([{ kind: "offhand_damage" }]);
    const sword = { kind: "weapon", melee: true, finesse: false, ranged: false, usesStrength: true } as const;
    // The +2 is offered with one weapon in one hand and not with a second weapon in the other.
    expect(damageRidersFor(got, { ...sword, hands: 1, otherWeapon: false }, new Set()).map((r) => r.rider.label)).toEqual(["Dueling"]);
    expect(damageRidersFor(got, { ...sword, hands: 1, otherWeapon: true }, new Set())).toEqual([]);
  });

  // Bug caught: a style the character's classes do not offer (Archery on a Paladin) granted anyway, or a display name or the old single string still read.
  it("grants nothing for a style no class of theirs offers, a name that is not a key, or the old single string", () => {
    expect(grant({ fighting_style: ["archery"] }, [{ ...fighter, className: "Paladin" }])).toEqual([]);
    expect(grant({ fighting_style: ["Defense"] })).toEqual([]);
    expect(grant({ fighting_style: "defense" })).toEqual([]);
  });

  it("a style two of the character's classes offer is granted once", () => {
    expect(grant({ fighting_style: ["defense", "defense"] }, [fighter, { ...fighter, className: "Paladin" }])).toHaveLength(1);
  });

  const bespoke = feature("bespoke", "Bespoke", { passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] }] });

  // Bug caught: a feature given to one character counted as a feat (listed in feats, taking a level), or not read at all.
  it("`granted_features` are read as granted, not as feats, and their rows are fetched", () => {
    const got = grant({ granted_features: ["bespoke", "bespoke", "missing"] }, [], [bespoke]);
    expect(got).toHaveLength(1);
    expect(got[0]!.grant).toEqual({ kind: "granted", atLevel: null });
    expect(featureIdsNeeded([], { granted_features: ["bespoke"], feats: ["asi"] })).toEqual(["asi", "bespoke"]);
    expect(featIdsOf({ granted_features: ["bespoke"] })).toEqual([]);
  });
});

// A pool the rule hangs on (#911 wave 9): holding it is the gate, whatever the class is called.
describe("poolLevel and poolHolder", () => {
  const points = (key: string) => ({ key, label: key, amount: { kind: "class_level", multiplier: 1 }, recharge: "long", pool: true }) as const;
  const sorceryPool = feature("fom", "Font of Magic", { uses: points("sorcery_points") });
  const tinyPool = feature("tiny", "Spark", { uses: points("sorcery_points") }, "feat");
  const ki = feature("ki", "Ki", { uses: points("ki_points") });
  const levelOf = (g: ReturnType<typeof grantedFeatures>, keys: string[]) => poolLevel(g, keys);

  // Bug caught: the sorcery card keyed on the class NAME, so a custom class that grants the pool had none.
  it("a custom class that grants the sorcery pool counts at its own level", () => {
    const got = grantedFeatures({ ...base, characterLevel: 9, classes: [klass({ className: "Wild Mage", levels: 9, classMap: { "2": ["fom"] } })], featuresById: byId(sorceryPool) });
    expect(levelOf(got, ["sorcery_points", "innate_sorcery"])).toBe(9);
    expect(poolHolder(got, ["sorcery_points"])).toEqual({ className: "Wild Mage", level: 9 });
  });

  // Bug caught: a class that is merely called Monk got the ki list and a level, though nothing it grants holds the pool.
  it("a class named Monk without the pool has none", () => {
    const got = grantedFeatures({ ...base, classes: [klass({ className: "Monk", levels: 6, classMap: { "1": ["asi"] } })], featuresById: byId(asi) });
    expect(levelOf(got, ["ki_points"])).toBe(0);
    expect(poolHolder(got, ["ki_points"])).toBeNull();
  });

  // Bug caught: a feat carrying a few sorcery points made its bearer a sorcerer (the pool read off any grant, not a class's).
  it("a feat that carries sorcery points does not make a sorcerer", () => {
    const got = grantedFeatures({ classes: [klass({ className: "Fighter", levels: 5 })], featuresById: byId(tinyPool), classChoices: { feats: ["tiny"] }, levelChoices: {}, characterLevel: 5 });
    expect(got).toHaveLength(1);
    expect(levelOf(got, ["sorcery_points"])).toBe(0);
  });

  it("takes the highest level among the classes that hold the pool", () => {
    const got = grantedFeatures({
      ...base,
      classes: [klass({ className: "Monk", levels: 3, classMap: { "1": ["ki"] } }), klass({ className: "Disciple", levels: 7, classMap: { "1": ["ki"] } })],
      featuresById: byId(ki),
    });
    expect(poolHolder(got, ["ki_points"])).toEqual({ className: "Disciple", level: 7 });
  });
});

describe("mapsUnlock", () => {
  const book = feature("book", "Spellcasting", { passive: [{ kind: "unlocks", system: "spellbook" }] });
  const plain = feature("plain", "Spellcasting", {});

  // Bug caught: the level-up wizard counted a spellbook by the class name "Wizard".
  it("a class whose map grants the spellbook row by the level has a spellbook, whatever it is called", () => {
    expect(mapsUnlock([{ "1": ["book"] }], 1, byId(book), "spellbook")).toBe(true);
  });

  it("a row granted at a later level is not held yet, and a row without the unlock is not a spellbook", () => {
    expect(mapsUnlock([{ "5": ["book"] }], 4, byId(book), "spellbook")).toBe(false);
    expect(mapsUnlock([{ "1": ["plain"] }], 20, byId(plain), "spellbook")).toBe(false);
  });

  it("reads the subclass map too, and a map or id that is missing grants nothing", () => {
    expect(mapsUnlock([null, { "3": ["book"] }], 3, byId(book), "spellbook")).toBe(true);
    expect(mapsUnlock([{ "1": ["missing"] }, undefined], 3, byId(book), "spellbook")).toBe(false);
  });
});
