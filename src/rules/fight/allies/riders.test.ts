import { describe, expect, it } from "vitest";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { DamageRider, FeatureMechanics } from "@/rules/features/mechanics.types";
import type { AttackShape } from "@/rules/features/resolve";
import type { RulesetKey } from "@/types/ruleset.types";
import type { SpellSlotEntry } from "@/types/party.types";
import type { Json } from "@/types/database.generated";
import { NO_CASTING, type PlayerSheets } from "../playerSheet";
import { sheetsOf } from "@/test/playerSheets";
import { catalogueRow, grantedFromCatalogue, type ClassHeld } from "@/test/catalogueGrants";
import { allyWeaponDice, alwaysOnRiders, alwaysOnRidersSplit, oncePerTurnRiders, smiteFor, unconditionalOnceDice, weighedSneakDice } from "./riders";

function sheetOf(granted: readonly GrantedFeature[], over: { ruleset?: RulesetKey; slots?: SpellSlotEntry[]; resources?: Record<string, Json | undefined> } = {}): PlayerSheets {
  return sheetsOf({
    members: [{
      id: "pm-1", ruleset: over.ruleset ?? "2014", class_choices: {}, rule_effects: [],
      str: 16, dex: 14, con: 12, int: 10, wis: 10, cha: 14, proficiency_bonus: 4, saving_throw_proficiencies: [], speed: 30, levels_spent: 11, custom_attacks: [],
      spell_slots: over.slots ?? [{ level: 1, max: 4, used: 0, pool: "spellcasting", recovery: "long" }, { level: 2, max: 3, used: 0, pool: "spellcasting", recovery: "long" }],
      wildshape_state: null, resources_used: over.resources === undefined ? {} : over.resources as never,
    }],
    inventory: [], items: [], beasts: [], casting: NO_CASTING,
    granted: { "pm-1": granted },
  });
}

const official = (ruleset: RulesetKey, classes: ClassHeld[]) => grantedFromCatalogue(ruleset, classes);
const homebrew = (name: string, mechanics: FeatureMechanics, scalingValue: string | null = null, classLevel = 5): GrantedFeature => ({
  feature: catalogueRow(`hb-${name}`, name, mechanics), mechanics, scalingValue,
  grant: { kind: "class", className: "Wayfarer", subclassName: null, classLevel, levelsGained: [1] },
});
const rider = (over: Partial<DamageRider> = {}): DamageRider => ({ label: "Extra", dice: { kind: "fixed", expression: "1d8" }, applies_to: "melee_weapon", once_per_turn: false, auto: true, ...over });
const melee: AttackShape = { kind: "weapon", melee: true, finesse: false, ranged: false, usesStrength: true, hands: 1, otherWeapon: false };
const dagger: AttackShape = { kind: "weapon", melee: true, finesse: true, ranged: false, usesStrength: false, hands: 1, otherWeapon: false };
const raging = [{ name: "Raging" }];

describe("alwaysOnRidersSplit: what a roll shared by every target can carry (#1409)", () => {
  const spell: AttackShape = { kind: "spell", level: 3 };
  // A Fireball's damage is rolled once for all targets, so a rider naming no creature type is `general` (rides that roll) and one naming a type is `against` (dealt to the target of that kind).
  // Bug caught: an against-rider put on the shared roll, hitting every target whatever its kind, or a general one dealt per target.
  it("tells a rider that names no creature type from one the target's kind meets, and drops one it does not", () => {
    const sheets = sheetOf([homebrew("Spellsword", { riders: [rider({ label: "Any", applies_to: "spell", dice: { kind: "fixed", expression: "+2" } }), rider({ label: "Dragons", applies_to: "spell", dice: { kind: "fixed", expression: "1d6" }, against: ["dragon"] })] })]);
    expect(alwaysOnRidersSplit(sheets, "pm-1", spell, [], "dragon")).toEqual({ general: [{ dice: "2", type: null }], against: [{ dice: "1d6", type: null }] });
    expect(alwaysOnRidersSplit(sheets, "pm-1", spell, [], "beast")).toEqual({ general: [{ dice: "2", type: null }], against: [] });
    expect(alwaysOnRidersSplit(sheets, "pm-1", spell, [], null)).toEqual({ general: [{ dice: "2", type: null }], against: [] });
  });
});

describe("alwaysOnRiders: damage added to every hit", () => {
  // PHB 2014 "Rage": +2 damage on a Strength weapon attack while raging, not before. Bug caught: the rider applied with the toggle off, or never.
  it("adds Rage's damage only while the creature bears the toggle's condition", () => {
    const sheets = sheetOf(official("2014", [{ className: "Barbarian", levels: 5 }]));
    expect(alwaysOnRiders(sheets, "pm-1", melee, raging, null)).toEqual([{ dice: "2", type: null }]);
    expect(alwaysOnRiders(sheets, "pm-1", melee, [], null)).toEqual([]);
    expect(alwaysOnRiders(sheets, "pm-1", dagger, raging, null)).toEqual([]);
  });

  // PHB 2024 "Rage": the damage rides an Unarmed Strike too. PHB 2014 "Improved Divine Smite" / PHB 2024 "Radiant Strikes": every melee weapon hit, an Unarmed Strike in 2024.
  // Bug caught: the 2024 Radiant Strikes row missing (the 2014 row served both editions before), or a 2014 paladin striking with fists adding the die.
  it("adds the Paladin's extra 1d8 radiant to every melee hit, bare hands too in 2024", () => {
    const p14 = sheetOf(official("2014", [{ className: "Paladin", levels: 11 }]));
    const p24 = sheetOf(official("2024", [{ className: "Paladin", levels: 11 }]), { ruleset: "2024" });
    expect(alwaysOnRiders(p14, "pm-1", melee, [], null)).toEqual([{ dice: "1d8", type: "radiant" }]);
    expect(alwaysOnRiders(p14, "pm-1", { kind: "unarmed" }, [], null)).toEqual([]);
    expect(alwaysOnRiders(p24, "pm-1", { kind: "unarmed" }, [], null)).toEqual([{ dice: "1d8", type: "radiant" }]);
    expect(alwaysOnRiders(sheetOf(official("2014", [{ className: "Paladin", levels: 10 }])), "pm-1", melee, [], null)).toEqual([]);
  });

  // The smite's undead rider rides WITH the smite and is never on by itself (it was added to every hit before). Bug caught: a `with` rider always on.
  it("never adds a rider that rides with another, or one that costs something or is once per turn", () => {
    const sheets = sheetOf([homebrew("Spare", { riders: [rider({ with: "Other" }), rider({ cost: { kind: "spell_slot" }, dice: { kind: "slot", base: "2d8", base_level: 1, per_level: "1d8", max_dice: 5 } }), rider({ once_per_turn: true })] })]);
    expect(alwaysOnRiders(sheets, "pm-1", melee, [], null)).toEqual([]);
  });

  // A homebrew rider (any class, any name) with the same data is added, and its own damage type; against creature types it asks the target's. Bug caught: names, or `against` ignored.
  it("adds a homebrew rider, limited to the creature types it names", () => {
    const sheets = sheetOf([homebrew("Bane", { riders: [rider({ damage_type: "necrotic", against: ["undead"] })] })]);
    expect(alwaysOnRiders(sheets, "pm-1", melee, [], "undead")).toEqual([{ dice: "1d8", type: "necrotic" }]);
    expect(alwaysOnRiders(sheets, "pm-1", melee, [], "beast")).toEqual([]);
    expect(alwaysOnRiders(sheets, "pm-1", melee, [], null)).toEqual([]);
  });

  // A flat rider adds its modifier, never doubled, and a scaling rider reads the feature's value at its level ("+3" is the number 3). Bug caught: the sign left on the dice.
  it("works out a flat rider from the character and a scaling one from its level table", () => {
    const flat = homebrew("Might", { riders: [rider({ dice: { kind: "flat", add: [{ kind: "ability", ability: "str" }] } })] });
    const scaled = homebrew("Surge", { riders: [rider({ dice: { kind: "scaling" } })] }, "+3");
    expect(alwaysOnRiders(sheetOf([flat, scaled]), "pm-1", melee, [], null)).toEqual([{ dice: "3", type: null }, { dice: "3", type: null }]);
  });

  // Colossus Slayer's "target below its maximum" is only in words: a rider without `auto` is the browser picker's, and a creature the app plays never adds it.
  // Bug caught: every rider added to every hit, whatever its words say.
  it("adds a rider that does not say it applies by itself to nothing", () => {
    const { auto: _auto, ...plain } = rider();
    expect(alwaysOnRiders(sheetOf([homebrew("Slayer", { riders: [plain] })]), "pm-1", melee, [], null)).toEqual([]);
    const rage = { ...plain, requires_toggle: "rage" };
    expect(alwaysOnRiders(sheetOf([homebrew("Fury", { toggle: { key: "rage", label: "Rage", ends_on: "short_rest", condition: "Raging" }, riders: [rage] })]), "pm-1", melee, raging, null)).toEqual([]);
  });

  // The name with no rider data does nothing. Bug caught: Rage or Radiant Strikes found by its name.
  it("adds nothing for features named Rage or Radiant Strikes that carry no riders", () => {
    expect(alwaysOnRiders(sheetOf([homebrew("Rage", {}), homebrew("Radiant Strikes", {})]), "pm-1", melee, raging, null)).toEqual([]);
  });
});

describe("oncePerTurnRiders: Sneak Attack and its kind", () => {
  // PHB 2014 / 2024 "Sneak Attack": 3d6 at 5th level, on a finesse or ranged weapon, waiting on advantage or an ally. Bug caught: the dice read at the character's level, not the Rogue's.
  it("reads the dice and the condition from the official row, for the attacks it rides", () => {
    const sheets = sheetOf(official("2014", [{ className: "Rogue", levels: 5 }]));
    expect(oncePerTurnRiders(sheets, "pm-1", dagger)).toEqual([{ dice: "3d6", type: null, needs: "advantage_or_adjacent_ally" }]);
    expect(oncePerTurnRiders(sheets, "pm-1", melee)).toEqual([]);
    expect(oncePerTurnRiders(sheets, "pm-1", null)).toEqual([]);
  });

  // A rider with no condition applies once per turn with nothing to wait for; the tactics weigh only the ones that wait. Bug caught: every once-per-turn rider needing advantage.
  it("keeps a rider with no condition apart from the ones that wait on one", () => {
    const sheets = sheetOf([homebrew("Hex Dart", { riders: [rider({ once_per_turn: true, dice: { kind: "fixed", expression: "1d4" } })] }), homebrew("Cut", { riders: [rider({ once_per_turn: true, needs: "advantage_or_adjacent_ally" })] })]);
    const riders = oncePerTurnRiders(sheets, "pm-1", melee);
    expect(riders.map((r) => r.needs)).toEqual([null, "advantage_or_adjacent_ally"]);
    expect(weighedSneakDice(riders)).toBe("1d8");
  });

  // Bug caught: a once-per-turn rider with a condition only in words (a wounded target) added by the app, or weighed by the tactics.
  it("takes no once-per-turn rider that does not say it applies by itself", () => {
    const { auto: _auto, ...plain } = rider({ once_per_turn: true, needs: "advantage_or_adjacent_ally" });
    expect(oncePerTurnRiders(sheetOf([homebrew("Slayer", { riders: [plain] })]), "pm-1", melee)).toEqual([]);
  });

  // The tactics weigh the riders that wait on nothing too (an `auto` once-per-turn rider with no `needs`), apart from the ones that wait on a condition.
  it("weighs a rider that waits on nothing apart from one that waits on a condition", () => {
    const sheets = sheetOf([homebrew("Spark", { riders: [rider({ once_per_turn: true, dice: { kind: "fixed", expression: "1d4" } }), rider({ once_per_turn: true, needs: "advantage_or_adjacent_ally" })] })]);
    const riders = oncePerTurnRiders(sheets, "pm-1", melee);
    expect(unconditionalOnceDice(riders)).toBe("1d4");
    expect(weighedSneakDice(riders)).toBe("1d8");
  });

  // Bug caught: a rider with no once_per_turn, or one with a cost, taken for Sneak Attack; a name with no data.
  it("takes only a free once-per-turn rider", () => {
    const sheets = sheetOf([homebrew("Sneak Attack", { riders: [rider({ once_per_turn: false }), rider({ once_per_turn: true, requires_toggle: "x" })] })]);
    expect(oncePerTurnRiders(sheets, "pm-1", melee)).toEqual([]);
  });
});

describe("smiteFor: a rider that costs a spell slot", () => {
  // PHB 2014 "Divine Smite": 2d8 at a 1st-level slot, +1d8 per level above, +1d8 against a fiend or an undead. Bug caught: the undead die on every hit, or the lowest slot not taken.
  it("spends the lowest unspent slot for the slot dice and adds the rider that rides with it against the right target", () => {
    const sheets = sheetOf(official("2014", [{ className: "Paladin", levels: 5 }]), { slots: [{ level: 1, max: 2, used: 2, pool: "spellcasting", recovery: "long" }, { level: 2, max: 2, used: 0, pool: "spellcasting", recovery: "long" }] });
    expect(smiteFor(sheets, "pm-1", melee, "humanoid")).toEqual({ slotLevel: 2, dice: [{ dice: "3d8", type: "radiant" }], needsBonusAction: false, free: null });
    expect(smiteFor(sheets, "pm-1", melee, "undead")?.dice).toEqual([{ dice: "3d8", type: "radiant" }, { dice: "1d8", type: "radiant" }]);
    expect(smiteFor(sheets, "pm-1", { kind: "unarmed" }, "undead")).toBeNull();
  });

  // PHB 2024 "Paladin's Smite": one free cast without a slot while a use is left, then a slot; the cast is a Bonus Action in 2024. Bug caught: the 2024 row without the rider, or the free cast skipped or spent twice.
  it("casts the 2024 smite free while the use is left and with a slot after, needing the Bonus Action", () => {
    const fresh = sheetOf(official("2024", [{ className: "Paladin", levels: 5 }]), { ruleset: "2024" });
    expect(smiteFor(fresh, "pm-1", melee, null)).toMatchObject({ slotLevel: null, dice: [{ dice: "2d8", type: "radiant" }], needsBonusAction: true, free: expect.objectContaining({ action: null }) });
    const used = sheetOf(official("2024", [{ className: "Paladin", levels: 5 }]), { ruleset: "2024", resources: { paladins_smite: { used: 1, rest: "long" } } });
    expect(smiteFor(used, "pm-1", melee, null)).toMatchObject({ slotLevel: 1, free: null });
  });

  // Bug caught: any ready free cast paying for the smite, so a free Misty Step bought a smite with no slot left and spent its own use.
  it("does not let a free cast of another spell pay for a smite", () => {
    const step = homebrew("Fey Step", { uses: { key: "fey_step", label: "Fey Step", amount: { kind: "fixed", value: 1 }, recharge: "long", pool: false, free_spell: "srd_misty-step" } });
    const spent = { paladins_smite: { used: 1, rest: "long" } };
    const sheets = sheetOf([...official("2024", [{ className: "Paladin", levels: 5 }]), step], { ruleset: "2024", resources: spent, slots: [{ level: 1, max: 2, used: 2, pool: "spellcasting", recovery: "long" }] });
    expect(smiteFor(sheets, "pm-1", melee, null)).toBeNull();
  });

  // No slot and no free cast: no smite. Bug caught: a smite offered with nothing to pay it.
  it("is none with no slot left and no free cast", () => {
    expect(smiteFor(sheetOf(official("2014", [{ className: "Paladin", levels: 5 }]), { slots: [{ level: 1, max: 2, used: 2, pool: "spellcasting", recovery: "long" }] }), "pm-1", melee, null)).toBeNull();
  });

  // A smite and the rider that rides with it are the ally's choice and follow the smite: neither needs `auto`.
  // Bug caught: the smite or its companion die dropped for lack of `auto`.
  it("needs no `auto` on the smite or on the rider that rides with it", () => {
    const smite = { label: "Blow", cost: { kind: "spell_slot" as const }, damage_type: "fire", dice: { kind: "slot" as const, base: "1d6", base_level: 1, per_level: "1d6", max_dice: 4 } };
    const extra = { label: "Blow (undead)", with: "Blow", against: ["undead"], dice: { kind: "fixed" as const, expression: "1d4" } };
    const plain = (r: Partial<DamageRider>): DamageRider => { const { auto: _a, ...rest } = rider(r); return rest; };
    const sheets = sheetOf([homebrew("Searing", { riders: [plain(smite), plain(extra)] })]);
    expect(smiteFor(sheets, "pm-1", melee, "undead")?.dice).toHaveLength(2);
  });

  // A homebrew rider that costs a slot on another class works; the name Divine Smite with no data does not.
  it("works from the data, and not from the name", () => {
    const hb = homebrew("Searing Blow", { riders: [rider({ label: "Blow", cost: { kind: "spell_slot" }, damage_type: "fire", dice: { kind: "slot", base: "1d6", base_level: 1, per_level: "1d6", max_dice: 4 } })] });
    expect(smiteFor(sheetOf([hb]), "pm-1", melee, null)).toMatchObject({ slotLevel: 1, dice: [{ dice: "1d6", type: "fire" }] });
    expect(smiteFor(sheetOf([homebrew("Divine Smite", {})]), "pm-1", melee, null)).toBeNull();
  });
});

describe("allyWeaponDice: what the held features do to the weapon's dice", () => {
  const twoHands: AttackShape = { ...melee, hands: 2 };
  const gwf = (which: "weapon" | "all", extra: { reroll_up_to?: number; treat_below_as?: number }) =>
    sheetOf([homebrew("Great Weapon Fighting", { weapon_dice: [{ applies_to: "melee_two_hands", which, ...extra }] })]);

  // RULE Great Weapon Fighting (SRD 5.1; SRD 5.2): only a two-handed melee attack. Bug caught: the style riding a one-handed swing, or a creature with none getting rules.
  it("hands the held rules to a two-handed melee attack only", () => {
    expect(allyWeaponDice(gwf("weapon", { reroll_up_to: 2 }), "pm-1", twoHands)?.weapon.rerollUpTo).toBe(2);
    expect(allyWeaponDice(gwf("all", { treat_below_as: 3 }), "pm-1", twoHands)?.all.treatBelowAs).toBe(3);
    expect(allyWeaponDice(gwf("weapon", { reroll_up_to: 2 }), "pm-1", melee)).toBeNull();
    expect(allyWeaponDice(gwf("weapon", { reroll_up_to: 2 }), "pm-1", null)).toBeNull();
    expect(allyWeaponDice(sheetOf([]), "pm-1", twoHands)).toBeNull();
  });
});
