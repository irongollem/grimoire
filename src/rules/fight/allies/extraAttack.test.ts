import { describe, expect, it } from "vitest";
import type { Item } from "@/types/item.types";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { RulesetKey } from "@/types/ruleset.types";
import type { Json } from "@/types/database.generated";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { FeatureMechanics } from "@/rules/features/mechanics.types";
import { NO_CASTING, type PlayerSheets } from "../playerSheet";
import { sheetsOf } from "@/test/playerSheets";
import { catalogueRow, grantedFromCatalogue, type ClassHeld } from "@/test/catalogueGrants";
import { attacksPerAttackAction } from "./features";
import { allyStatBlock } from "./statBlock";

const LEVELS = (classes: readonly ClassHeld[]) => classes.reduce((sum, c) => sum + c.levels, 0);

function sheetOf(granted: readonly GrantedFeature[], ruleset: RulesetKey, choices: Record<string, Json | undefined> = {}, levels = 5): PlayerSheets {
  return sheetsOf({
    members: [{
      id: "pm-1", ruleset, class_choices: choices, rule_effects: [],
      str: 14, dex: 14, con: 12, int: 10, wis: 10, cha: 16, proficiency_bonus: 3, saving_throw_proficiencies: [], speed: 30, levels_spent: levels, custom_attacks: [], spell_slots: [],
      wildshape_state: null, resources_used: {},
    }],
    inventory: [], items: [], beasts: [], casting: NO_CASTING,
    granted: { "pm-1": granted },
  });
}

const melee = { pactWeapon: true };
/** The attacks one Attack action makes for a character holding what these classes grant (from the catalogue's own entries). */
const times = (classes: ClassHeld[], ruleset: RulesetKey = "2014", choices: Record<string, unknown> = {}, attack = melee) =>
  attacksPerAttackAction(sheetOf(grantedFromCatalogue(ruleset, classes, choices), ruleset, choices as Record<string, Json | undefined>, LEVELS(classes)), "pm-1", attack);

/** A feature a homebrew class grants: any name, any class, only its data counts. */
const homebrew = (name: string, mechanics: FeatureMechanics, className: string, classLevel: number, kind: "class" | "subclass" = "class"): GrantedFeature => ({
  feature: catalogueRow(`hb-${name}`, name, mechanics), mechanics, scalingValue: null,
  grant: { kind, className, subclassName: kind === "subclass" ? "Wing" : null, classLevel, levelsGained: [classLevel] },
});
const extra = (count: Record<string, number>, only?: "pact_weapon"): FeatureMechanics => ({ passive: [{ kind: "attacks_per_action", count, ...(only === undefined ? {} : { only }) }] });

describe("attacksPerAttackAction: Extra Attack read from the rows a class grants", () => {
  // PHB 2014 "Extra Attack": Barbarian, Monk, Paladin and Ranger make two attacks from 5th level. Bug caught: a catalogue row that loses its attacks_per_action
  // (the data is the only source), or a count read at the wrong level.
  it.each(["Barbarian", "Monk", "Paladin", "Ranger"])("gives a 5th-level %s two attacks and a 4th-level one a single attack, in both editions", (className) => {
    for (const ruleset of ["2014", "2024"] as const) {
      expect(times([{ className, levels: 5 }], ruleset)).toBe(2);
      expect(times([{ className, levels: 4 }], ruleset)).toBe(1);
    }
  });

  // PHB 2014 Fighter table: two at 5th, three at 11th, four at 20th (one row in 2014, three rows in 2024). Bug caught: the Fighter's later counts missing in either edition.
  it.each(["2014", "2024"] as const)("gives a Fighter two, three and four attacks at 5th, 11th and 20th level (%s)", (ruleset) => {
    expect([4, 5, 10, 11, 19, 20].map((levels) => times([{ className: "Fighter", levels }], ruleset))).toEqual([1, 2, 2, 3, 3, 4]);
  });

  // PHB 2014 "Extra Attack": extra attacks from more than one source don't add. Bug caught: Barbarian 5 / Fighter 5 attacking three times.
  it("does not add the Extra Attack of two classes", () => {
    expect(times([{ className: "Barbarian", levels: 5 }, { className: "Fighter", levels: 5 }])).toBe(2);
    expect(times([{ className: "Fighter", levels: 11 }, { className: "Monk", levels: 5 }])).toBe(3);
  });

  // The level a row reads is the level in the class that grants it. Bug caught: the character's total level (Fighter 3 / Barbarian 4 is 7th level, with no Extra Attack).
  it("reads the class level, not the character level", () => {
    expect(times([{ className: "Fighter", levels: 3 }, { className: "Barbarian", levels: 4 }])).toBe(1);
  });

  // The rule is the row's data, not the class's name: a homebrew class with the same data attacks twice, from the level its own table gives it.
  // Bug caught: a class-name table (a class nobody has heard of attacking once).
  it("gives a homebrew class with the data its own count", () => {
    const grant = (level: number) => sheetOf([homebrew("Twin Strike", extra({ "6": 2 }), "Grovewarden", level)], "2014");
    expect(attacksPerAttackAction(grant(6), "pm-1", melee)).toBe(2);
    expect(attacksPerAttackAction(grant(5), "pm-1", melee)).toBe(1);
  });

  // A homebrew subclass row works the same (a college that attacks twice from 6th level). Bug caught: only class rows read.
  it("reads a homebrew subclass row", () => {
    expect(attacksPerAttackAction(sheetOf([homebrew("Wing Strike", extra({ "6": 2 }), "Bard", 6, "subclass")], "2014"), "pm-1", melee)).toBe(2);
  });

  // The name alone does nothing: a row called Extra Attack with no data, and a class called Fighter that grants nothing, attack once.
  // Bug caught: a rule recognised by a feature or class name.
  it("does nothing for a feature named Extra Attack with no data, or a class named Fighter that grants none", () => {
    expect(attacksPerAttackAction(sheetOf([homebrew("Extra Attack", {}, "Fighter", 20)], "2014"), "pm-1", melee)).toBe(1);
    expect(attacksPerAttackAction(sheetOf([], "2014"), "pm-1", melee)).toBe(1);
  });
});

describe("attacksPerAttackAction: a Warlock's Thirsting Blade", () => {
  const warlock = (levels: number): ClassHeld[] => [{ className: "Warlock", levels }];
  const blade2014 = { pact_boon: ["Pact of the Blade"], eldritch_invocations: ["Thirsting Blade"] };

  // PHB 2014 "Eldritch Invocations: Thirsting Blade" (5th-level Warlock, Pact of the Blade): attack twice with the pact weapon.
  it("makes two attacks with the pact weapon at 5th Warlock level with the Pact of the Blade and the invocation", () => {
    expect(times(warlock(5), "2014", blade2014)).toBe(2);
  });

  // Bug caught: the invocation read at 4th level, which the book forbids (the effect starts at 5th).
  it("does nothing below 5th Warlock level", () => {
    expect(times(warlock(4), "2014", blade2014)).toBe(1);
  });

  // The invocation needs the pact: a Warlock of the Tome who somehow lists it has no pact weapon. Bug caught: the pact weapon not required.
  it("does nothing without the Pact of the Blade, or without the invocation", () => {
    expect(times(warlock(5), "2014", { pact_boon: ["Pact of the Tome"], eldritch_invocations: ["Thirsting Blade"] })).toBe(1);
    expect(times(warlock(5), "2014", { pact_boon: ["Pact of the Blade"], eldritch_invocations: ["Agonizing Blast"] })).toBe(1);
  });

  // PHB 2024: Pact of the Blade is itself an invocation, so the pact is read from the invocation list there.
  it("reads the Pact of the Blade from the invocation list as well (2024)", () => {
    expect(times(warlock(5), "2024", { eldritch_invocations: ["Pact of the Blade", "Thirsting Blade"] })).toBe(2);
  });

  // The invocation names the pact weapon only: a bow or bare hands keep one attack. Bug caught: it applying to every attack.
  it("applies to the pact weapon only", () => {
    expect(times(warlock(5), "2014", blade2014, { pactWeapon: false })).toBe(1);
  });

  // A homebrew feature with the same two pieces of data (an unlock and a pact-weapon-only count) does the same on a class nobody has heard of.
  // Bug caught: Thirsting Blade or Pact of the Blade recognised by a name.
  it("works from the data on a homebrew class", () => {
    const pact = homebrew("Bound Steel", { passive: [{ kind: "unlocks", system: "pact_weapon" }] }, "Vowsworn", 1);
    const twice = homebrew("Second Cut", extra({ "5": 2 }, "pact_weapon"), "Vowsworn", 5);
    expect(attacksPerAttackAction(sheetOf([pact, twice], "2014"), "pm-1", melee)).toBe(2);
    expect(attacksPerAttackAction(sheetOf([pact, twice], "2014"), "pm-1", { pactWeapon: false })).toBe(1);
    // The count without the pact: nothing is bound, so the pact-weapon-only count never applies.
    expect(attacksPerAttackAction(sheetOf([twice], "2014"), "pm-1", melee)).toBe(1);
  });

  // The same words with no data do nothing: options named Thirsting Blade and Pact of the Blade picked under a choice that is not the invocation's.
  // Bug caught: a pick read by its name from any `class_choices` key.
  it("grants nothing for a pick stored under a key no held choice offers", () => {
    expect(times(warlock(5), "2014", { some_other_pick: ["Pact of the Blade", "Thirsting Blade"] })).toBe(1);
  });
});

const LONGSWORD = { id: "ls", name: "Longsword", item_type: "weapon", armor: null, mechanics: {}, properties: ["versatile"], tags: [], subtype: null, charges: null, weapon_range: null, damage_rolls: [{ dice: "1d8", type: "slashing" }] } as unknown as Item;
const SHORTBOW = { id: "bow", name: "Shortbow", item_type: "weapon", armor: null, mechanics: {}, properties: ["ammunition", "two-handed"], tags: [], subtype: "Shortbow", charges: null, weapon_range: "80/320", damage_rolls: [{ dice: "1d6", type: "piercing" }] } as unknown as Item;
const held = (id: string, itemId: string, name: string, slot: string) => ({ id, item_id: itemId, library_item_id: null, name, quantity: 1, carried_by: "pm-1", slot }) as unknown as PartyInventoryItem;
const arrows = { id: "ar", item_id: null, library_item_id: null, name: "Arrows", quantity: 20, carried_by: "pm-1", slot: null, location: "belt", is_container: false, container_id: null, current_charges: null, quality: "standard" } as unknown as PartyInventoryItem;

function warlockSheets(choices: Record<string, Json | undefined>, levels = 5): PlayerSheets {
  const base = sheetOf(grantedFromCatalogue("2014", [{ className: "Warlock", levels }], choices), "2014", choices, levels);
  return { ...base, inventory: [held("inv-sword", "ls", "Longsword", "main_hand"), held("inv-bow", "bow", "Shortbow", "off_hand"), arrows], items: [LONGSWORD, SHORTBOW] };
}

describe("allyStatBlock: Thirsting Blade on the block", () => {
  const names = (b: ReturnType<typeof allyStatBlock>) => (b?.actions ?? []).filter((a) => a.name.startsWith("Extra Attack")).map((a) => a.name);

  // Bug caught: Thirsting Blade lost between the rule and the block (no Multiattack offered), or offered for the bow too.
  it("offers a two-swing Multiattack for the held melee weapon and not for the bow", () => {
    const block = allyStatBlock(warlockSheets({ pact_boon: ["Pact of the Blade"], eldritch_invocations: ["Thirsting Blade"] }), "pm-1");
    expect(names(block)).toEqual(["Extra Attack (Longsword)"]);
    expect((block?.actions ?? []).find((a) => a.name === "Extra Attack (Longsword)")?.structured.multiattack).toEqual([{ action: "Longsword", count: 2 }]);
  });

  it("offers no Multiattack without the invocation", () => {
    expect(names(allyStatBlock(warlockSheets({ pact_boon: ["Pact of the Blade"] }), "pm-1"))).toEqual([]);
  });
});
