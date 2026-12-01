import { describe, expect, it } from "vitest";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { FeatureMechanics } from "@/rules/features/mechanics.types";
import type { RulesetKey } from "@/types/ruleset.types";
import type { Json } from "@/types/database.generated";
import { NO_CASTING, type PlayerSheets } from "../playerSheet";
import { sheetsOf } from "@/test/playerSheets";
import { catalogueRow, grantedFromCatalogue, type ClassHeld } from "@/test/catalogueGrants";
import {
  conditionToggle, extraActionFeature, featureReady, featureSpend, featureUse, monkTraining, selfHeal, strikeActions, toggleCondition, toggleOnSheet, toggleRides, unarmedDie,
} from "./features";

function sheetOf(granted: readonly GrantedFeature[], over: { ruleset?: RulesetKey; levels?: number; resources?: Record<string, Json | undefined>; choices?: Record<string, Json | undefined>; str?: number; dex?: number } = {}): PlayerSheets {
  return sheetsOf({
    members: [{
      id: "pm-1", ruleset: over.ruleset ?? "2014", class_choices: over.choices ?? {}, rule_effects: [],
      str: over.str ?? 16, dex: over.dex ?? 14, con: 12, int: 10, wis: 10, cha: 10, proficiency_bonus: 3, saving_throw_proficiencies: [], speed: 30, levels_spent: over.levels ?? 5, custom_attacks: [], spell_slots: [],
      wildshape_state: null, resources_used: over.resources === undefined ? {} : over.resources as never,
    }],
    inventory: [], items: [], beasts: [], casting: NO_CASTING,
    granted: { "pm-1": granted },
  });
}

const official = (ruleset: RulesetKey, classes: ClassHeld[], choices: Record<string, unknown> = {}) => grantedFromCatalogue(ruleset, classes, choices);

/** A feature on a class nobody has heard of: only its data counts. */
const homebrew = (name: string, mechanics: FeatureMechanics, classLevel: number): GrantedFeature => ({
  feature: catalogueRow(`hb-${name}`, name, mechanics), mechanics, scalingValue: null,
  grant: { kind: "class", className: "Wayfarer", subclassName: null, classLevel, levelsGained: [1] },
});
const uses = (key: string, max: number, recharge: "short" | "long" = "short"): FeatureMechanics["uses"] => ({ key, label: key, amount: { kind: "fixed", value: max }, recharge, pool: false });

describe("selfHeal: a Bonus Action whose effect heals", () => {
  // PHB 2014 "Second Wind" and 2024 "Second Wind": 1d10 + the Fighter level. Bug caught: the dice or the level read from anywhere but the row's own effect.
  it.each(["2014", "2024"] as const)("reads 1d10 plus the class level from the official row (%s)", (ruleset) => {
    const heal = selfHeal(sheetOf(official(ruleset, [{ className: "Fighter", levels: 7 }]), { ruleset }), "pm-1");
    expect(heal).toMatchObject({ name: "Second Wind", counts: { 10: 1 }, modifier: 7 });
  });

  // A homebrew bonus-action heal with other dice and an ability add, on any class: the data decides, not the name. Bug caught: Second Wind's 1d10 hardcoded.
  it("reads a homebrew feature's own dice and addends", () => {
    const row = homebrew("Catch Breath", { activation: "bonus_action", uses: uses("breath", 1), effect: { kind: "heal", dice: { "1": "2d6" }, add: [{ kind: "ability", ability: "con" }] } }, 3);
    expect(selfHeal(sheetOf([row]), "pm-1")).toMatchObject({ name: "Catch Breath", counts: { 6: 2 }, modifier: 1 });
  });

  // Bug caught: the heal found by name (a row named Second Wind with no effect healing), or offered with no use left, or for an Action rather than a Bonus Action.
  it("offers nothing for the name without the data, with no use left, or for another kind of action", () => {
    expect(selfHeal(sheetOf([homebrew("Second Wind", { activation: "bonus_action", uses: uses("sw", 1) }, 5)]), "pm-1")).toBeNull();
    expect(selfHeal(sheetOf(official("2014", [{ className: "Fighter", levels: 5 }]), { resources: { second_wind: { used: 1, rest: "short" } } }), "pm-1")).toBeNull();
    expect(selfHeal(sheetOf([homebrew("Mend", { activation: "action", uses: uses("mend", 1), effect: { kind: "heal", dice: { "1": "1d8" } } }, 5)]), "pm-1")).toBeNull();
  });
});

describe("extraActionFeature: an effect that is one more action", () => {
  // PHB 2014 "Action Surge": a Fighter from 2nd level, one use before a short rest. Bug caught: the row losing its extra_action effect, or offered at 1st level.
  it("is found on the official row from the level it is granted, and not before", () => {
    expect(extraActionFeature(sheetOf(official("2014", [{ className: "Fighter", levels: 2 }])), "pm-1")?.granted.feature.name).toBe("Action Surge");
    expect(extraActionFeature(sheetOf(official("2014", [{ className: "Fighter", levels: 1 }])), "pm-1")).toBeNull();
  });

  // Bug caught: the feature found by its name, or one with no uses left offered.
  it("is the data's, with a use left", () => {
    expect(extraActionFeature(sheetOf([homebrew("Surge of Will", { uses: uses("will", 1), effect: { kind: "extra_action" } }, 2)]), "pm-1")?.granted.feature.name).toBe("Surge of Will");
    expect(extraActionFeature(sheetOf([homebrew("Action Surge", { uses: uses("surge", 1) }, 2)]), "pm-1")).toBeNull();
    expect(extraActionFeature(sheetOf([homebrew("Surge of Will", { uses: uses("will", 1), effect: { kind: "extra_action" } }, 2)], { resources: { will: { used: 1, rest: "short" } } }), "pm-1")).toBeNull();
  });
});

describe("strikeActions: Bonus Actions of unarmed strikes", () => {
  // PHB 2014 "Flurry of Blows": two unarmed strikes for a Ki point; PHB 2024: the same, three from 10th level; "Martial Arts": one free strike.
  // Bug caught: the counts or the cost lost from the rows.
  it("reads the costed Flurry and the free Martial Arts strike from the rows", () => {
    const monk = (ruleset: RulesetKey, levels: number) => strikeActions(sheetOf(official(ruleset, [{ className: "Monk", levels }]), { ruleset }), "pm-1").map((a) => [a.name, a.count, a.costed]).sort();
    expect(monk("2014", 5)).toEqual([["Flurry of Blows", 2, true], ["Martial Arts", 1, false]]);
    expect(monk("2024", 10)).toEqual([["Flurry of Blows", 3, true], ["Martial Arts", 1, false]]);
  });

  // The costed one needs its pool: no Ki left, no Flurry. Bug caught: the pool ignored.
  it("offers the costed strikes only while the pool has points", () => {
    const spent = sheetOf(official("2014", [{ className: "Monk", levels: 5 }]), { resources: { ki_points: { used: 5, rest: "short" } } });
    expect(strikeActions(spent, "pm-1").map((a) => a.name)).toEqual(["Martial Arts"]);
  });

  // The cost is the sub-action's own amount from the pool, not one point: a strike that spends 2 of 4 leaves 2, and one that has only 1 left is not ready.
  // Bug caught: every sub-action charged one use.
  it("pays the sub-action's own amount from the pool", () => {
    const dear = homebrew("Dear Strike", {
      uses: { key: "ki_points", label: "Ki", amount: { kind: "fixed", value: 4 }, recharge: "short", pool: true },
      actions: [{ name: "Dear Strike", activation: "bonus_action", spends: { key: "ki_points", amount: 2 }, effect: { kind: "unarmed_strikes", count: { "1": 2 } } }],
    }, 3);
    const sheets = sheetOf([dear]);
    const ref = { featureId: dear.feature.id, action: "Dear Strike" };
    expect(featureSpend(sheets, "pm-1", ref)).toEqual({ used: { ki_points: { used: 2, rest: "short" } }, key: "ki_points", max: 4 });
    const low = sheetOf([dear], { resources: { ki_points: { used: 3, rest: "short" } } });
    expect(featureReady(featureUse(low, "pm-1", ref))).toBe(false);
  });

  // A homebrew bonus action with the same effect on another class works; the name Flurry of Blows with no effect does nothing. Bug caught: a feature found by its name.
  it("works from the data and not from the name", () => {
    const real = homebrew("Quick Hands", { actions: [{ name: "Quick Hands", activation: "bonus_action", effect: { kind: "unarmed_strikes", count: { "1": 3 } } }] }, 1);
    expect(strikeActions(sheetOf([real]), "pm-1")).toEqual([expect.objectContaining({ name: "Quick Hands", count: 3, costed: false })]);
    const named = homebrew("Flurry of Blows", { actions: [{ name: "Flurry of Blows", activation: "bonus_action", spends: { key: "ki_points", amount: 1 } }] }, 5);
    expect(strikeActions(sheetOf([named]), "pm-1")).toEqual([]);
  });
});

describe("unarmedDie and monkTraining: the die of bare hands", () => {
  // PHB 2014 "Martial Arts": d4 at 1st level, d6 at 5th; PHB 2024: 1d6, 1d8. Bug caught: the die read by the feature's label, or at the wrong level.
  it("reads the die from the row marked as the unarmed die", () => {
    expect(unarmedDie(sheetOf(official("2014", [{ className: "Monk", levels: 5 }])), "pm-1")).toBe("d6");
    expect(unarmedDie(sheetOf(official("2024", [{ className: "Monk", levels: 5 }]), { ruleset: "2024" }), "pm-1")).toBe("1d8");
  });

  // A homebrew scaling with the use and any label is the die; a scaling labelled Martial Arts Die with no use is not. Bug caught: the label match.
  it("is the scaling's use and not its label", () => {
    const marked: GrantedFeature = { ...homebrew("Knuckle Craft", { scaling: { label: "Knuckles", values: { "1": "1d4" }, use: "unarmed_die" } }, 1), scalingValue: "1d4" };
    const labelled: GrantedFeature = { ...homebrew("Martial Arts", { scaling: { label: "Martial Arts Die", values: { "1": "1d4" } } }, 1), scalingValue: "1d4" };
    expect(unarmedDie(sheetOf([marked]), "pm-1")).toBe("1d4");
    expect(unarmedDie(sheetOf([labelled]), "pm-1")).toBeNull();
    expect(monkTraining(sheetOf([marked]), "pm-1")).toEqual({ die: "1d4", ruleset: "2014" });
    expect(monkTraining(sheetOf([labelled]), "pm-1")).toBeNull();
  });
});

describe("conditionToggle: a toggle that gives a condition", () => {
  const rageSheet = (ruleset: RulesetKey = "2014", over: Parameters<typeof sheetOf>[1] = {}) => sheetOf(official(ruleset, [{ className: "Barbarian", levels: 5 }]), { ruleset, ...over });

  // PHB 2014 and 2024 "Rage": the toggle puts Raging on. Bug caught: the row losing its condition (the fight would start nothing).
  it("is found on the official rows with the condition they give", () => {
    for (const ruleset of ["2014", "2024"] as const) expect(conditionToggle(rageSheet(ruleset), "pm-1")).toMatchObject({ key: "rage", condition: "Raging" });
  });

  // The Rage riders ride a Strength melee attack and, in 2024, an unarmed strike. Bug caught: the rider's toggle key and the toggle's drifting apart.
  it("rides the attacks its riders ride", () => {
    const toggle = conditionToggle(rageSheet(), "pm-1");
    expect(toggle !== null && toggleRides(rageSheet(), "pm-1", toggle, { kind: "weapon", melee: true, finesse: false, ranged: false, usesStrength: true, hands: 1, otherWeapon: false })).toBe(true);
    expect(toggle !== null && toggleRides(rageSheet(), "pm-1", toggle, { kind: "unarmed" })).toBe(false);
    const t24 = conditionToggle(rageSheet("2024"), "pm-1");
    expect(t24 !== null && toggleRides(rageSheet("2024"), "pm-1", t24, { kind: "unarmed" })).toBe(true);
  });

  // The toggle's cost is its pool's: a use is paid, and 2014 Rage at 20th level is unlimited. Bug caught: a use charged from the wrong pool, or one that cannot be paid read as ready.
  it("pays its own pool through the sheet's spend", () => {
    const sheets = rageSheet();
    const toggle = conditionToggle(sheets, "pm-1");
    expect(toggle).not.toBeNull();
    const ref = (toggle as NonNullable<typeof toggle>).ref;
    expect(featureReady(featureUse(sheets, "pm-1", ref))).toBe(true);
    expect(featureSpend(sheets, "pm-1", ref)).toMatchObject({ used: { rage_uses: { used: 1 } }, key: "rage_uses", max: 3 });
    const empty = rageSheet("2014", { resources: { rage_uses: { used: 3, rest: "long" } } });
    expect(featureReady(featureUse(empty, "pm-1", ref))).toBe(false);
  });

  // A homebrew toggle with another condition works the same, and the condition is the toggle's own; with no condition it is no fight toggle.
  // Bug caught: Rage recognised by its name or its condition hardcoded.
  it("works for a homebrew toggle and its own condition, and not for one without a condition", () => {
    const frenzy = homebrew("Frenzy", { activation: "bonus_action", uses: uses("frenzy", 2, "long"), toggle: { key: "frenzy", label: "Frenzy", spends: { key: "frenzy", amount: 1 }, ends_on: "short_rest", condition: "Frenzied" } }, 3);
    const toggle = conditionToggle(sheetOf([frenzy]), "pm-1");
    expect(toggle).toMatchObject({ key: "frenzy", condition: "Frenzied" });
    expect(toggle === null ? null : toggleCondition(toggle, "tam", "2024")).toEqual({ name: "Frenzied", source: { id: "tam", spell: "Frenzy" }, ends: { kind: "rounds", remaining: 10 } });
    const plain = homebrew("Rage", { activation: "bonus_action", uses: uses("rage", 2, "long"), toggle: { key: "rage", label: "Rage", ends_on: "short_rest" } }, 3);
    expect(conditionToggle(sheetOf([plain]), "pm-1")).toBeNull();
  });

  // A player who raged by hand before the fight (`rage_active`): found through the toggle's key. Bug caught: the sheet's flag read by a fixed key.
  it("sees a toggle the sheet already has on, by its key", () => {
    expect(toggleOnSheet(rageSheet("2014", { choices: { rage_active: true } }), "pm-1")?.key).toBe("rage");
    expect(toggleOnSheet(rageSheet("2014", { choices: { frenzy_active: true } }), "pm-1")).toBeNull();
    const frenzy = homebrew("Frenzy", { uses: uses("frenzy", 2, "long"), toggle: { key: "frenzy", label: "Frenzy", ends_on: "short_rest", condition: "Frenzied" } }, 3);
    expect(toggleOnSheet(sheetOf([frenzy], { choices: { frenzy_active: true } }), "pm-1")?.key).toBe("frenzy");
  });

  // PHB 2014 "Rage" lasts ten rounds, 2024 until the end of the bearer's next turn: the one condition whose end the book states by edition.
  it("gives Raging its edition's end", () => {
    const toggle = { condition: "Raging", label: "Rage" };
    expect(toggleCondition(toggle, "tam", "2014").ends).toEqual({ kind: "rounds", remaining: 10 });
    expect(toggleCondition(toggle, "tam", "2024").ends).toEqual({ kind: "turn", at: "end", of: "self" });
  });
});
