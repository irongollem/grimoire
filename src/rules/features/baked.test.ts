import { describe, expect, it } from "vitest";
import type { Item } from "@/types/item.types";
import type { InventorySlot } from "@/types/inventory.types";
import { calculateAc, type AcMember, type WornGear } from "@/rules/armorClass";
import { d20Subject } from "@/rules/d20";
import { characterInitiativeExtra, characterInitiativeSource, initiativeRoll } from "@/rules/initiative";
import { jackOfAllTrades, skillCheckAnswer } from "@/rules/skillCheck";
import { activeToggles } from "@/rules/features/characterFeatures";
import { parseMechanics } from "@/rules/features/mechanics";
import { resolveD20, resolveSpeed } from "@/systems/dnd5e/engine/resolve";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";

/**
 * Armour that is part of the body (species traits and features) as the data the migration writes: one standard rule, in effects.
 * The JSON below is exactly what a trait row's `mechanics.passive` holds.
 */

const dex = { kind: "ability", ability: "dex" } as const;
const con = { kind: "ability", ability: "con" } as const;

export const CARAPACE: PassiveEffect[] = [
  { kind: "ac_base", label: "Carapace", base: 17, add: [], allows_shield: true },
  { kind: "armor_restriction", forbids: ["light", "medium", "heavy"] },
];
export const DRAW_IN: PassiveEffect[] = [
  { kind: "ac_bonus", add: [{ kind: "flat", value: 4 }], when: { toggle: "draw_in" } },
  { kind: "d20_mode", test: { roll: "save", abilities: ["str", "con"] }, mode: "advantage", when: { toggle: "draw_in" } },
  { kind: "d20_mode", test: { roll: "save", abilities: ["dex"] }, mode: "disadvantage", when: { toggle: "draw_in" } },
  { kind: "speed", mode: "all", op: "cap", value: [{ kind: "flat", value: 0 }], when: { toggle: "draw_in" } },
  { kind: "condition", name: "Prone", when: { toggle: "draw_in" } },
];
const SCALED_HIDE: PassiveEffect = { kind: "ac_base", label: "Scaled Hide", base: 13, add: [dex], allows_shield: true, when: { armor: "none" } };
const THICK_HIDE: PassiveEffect = { kind: "ac_base", label: "Thick Hide", base: 12, add: [con], allows_shield: true, when: { armor: "none" } };
const HOMEBREW_NATURAL: PassiveEffect = { kind: "ac_base", label: "Natural Armor", base: 12, add: [con], allows_shield: true };
const GLAZED_SKIN: PassiveEffect = { kind: "ac_bonus", add: [{ kind: "flat", value: 1 }], when: { armor: "none" } };

const feature = (name: string, passive: PassiveEffect[]): EngineFeature => ({ feature: { id: name, name }, mechanics: { passive } });
const member = (over: Partial<AcMember> = {}): AcMember => ({ id: "m", rule_effects: [], ruleset: "2014", level: 5, unspent_levels: 0, proficiency_bonus: 3, class_choices: {}, str: 10, dex: 14, con: 16, int: 10, wis: 10, cha: 10, ...over });
const item = (over: Partial<Item>): Item => ({ id: "i", user_id: "u", name: "Item", item_type: "armor", rarity: "mundane", armor: null, mechanics: {}, tags: [], description: "", ...over }) as Item;
const worn = (it: Item, slot: InventorySlot): WornGear => ({ item: it, slot, attuned: false, equipped: true, identified: true });
const LEATHER = worn(item({ name: "Leather Armor", armor: { kind: "body", category: "light", base: 11, dex: "full" } }), "body");
const SHIELD = worn(item({ id: "s", name: "Shield", item_type: "shield", armor: { kind: "shield", bonus: 2 } }), "off_hand");

describe("the data parses as written", () => {
  it("every trait below survives parseMechanics unchanged", () => {
    for (const passive of [CARAPACE, DRAW_IN, [SCALED_HIDE], [THICK_HIDE], [HOMEBREW_NATURAL], [GLAZED_SKIN]]) {
      const parsed = parseMechanics({ passive });
      expect(parsed.errors).toEqual([]);
      expect(parsed.mechanics.passive).toEqual(passive);
    }
  });
});

describe("armor_restriction (Shellfolk Carapace)", () => {
  // Bug caught: worn armour counted beside a body that forbids it, or its Dex taken, or the shield refused with the armour.
  it("is 17 with no Dex, takes a shield, and worn armour does not count, saying why", () => {
    const f = [feature("Carapace", CARAPACE)];
    expect(calculateAc(member(), [], f, []).total).toBe(17);
    expect(calculateAc(member(), [SHIELD], f, []).total).toBe(19);
    const armoured = calculateAc(member({ dex: 18 }), [LEATHER, SHIELD], f, []);
    expect(armoured.total).toBe(19);
    expect(armoured.notes).toContain("Your Carapace: armour does not count.");
    expect(armoured.parts.map((p) => p.label)).not.toContain("Leather Armor");
  });

  // Bug caught: a forbidden body armour still counting as worn for a `when` (so Unarmored-style effects stayed off), and shields forbidden along with armour.
  it("a body that forbids armour counts as unarmoured for every `when`, and can forbid a shield instead", () => {
    const glazed = feature("Glazed Skin", [GLAZED_SKIN]);
    const noArmour = feature("Carapace", [{ kind: "armor_restriction", forbids: ["light", "medium", "heavy"] }]);
    const chain = worn(item({ name: "Chain Mail", armor: { kind: "body", category: "heavy", base: 16, dex: "none" } }), "body");
    expect(calculateAc(member(), [chain], [glazed], []).total).toBe(16);
    // Forbidden, the chain mail is not worn: the plain base 10 + 2 and Glazed Skin's +1 (which asks for no armour) apply.
    expect(calculateAc(member(), [chain], [glazed, noArmour], []).total).toBe(13);
    const noShield = feature("Vow", [{ kind: "armor_restriction", forbids: ["shield"] }]);
    const r = calculateAc(member(), [LEATHER, SHIELD], [noShield], []);
    expect(r.total).toBe(13);
    expect(r.notes).toContain("Your Vow: a shield does not count.");
  });

  // Bug caught: a restriction behind a `when` applied anyway.
  it("honours the restriction's own `when`", () => {
    const f = [feature("Carapace", [{ kind: "armor_restriction", forbids: ["light"], when: { toggle: "draw_in" } }])];
    expect(calculateAc(member(), [LEATHER], f, []).total).toBe(13);
    expect(calculateAc(member({ class_choices: { draw_in_active: true } }), [LEATHER], f, []).total).toBe(12);
  });
});

describe("natural armour: Lizardfolk, Loxodon and the homebrew pair", () => {
  it("Scaled Hide 13 + Dex and Thick Hide 12 + Con apply only unarmoured, and take a shield", () => {
    expect(calculateAc(member({ dex: 14 }), [], [feature("Scaled Hide", [SCALED_HIDE])], []).total).toBe(15);
    expect(calculateAc(member(), [SHIELD], [feature("Scaled Hide", [SCALED_HIDE])], []).total).toBe(17);
    expect(calculateAc(member({ con: 16 }), [], [feature("Thick Hide", [THICK_HIDE])], []).total).toBe(15);
    // Leather 11 + 2 = 13 is replaced by the armour: the `when` hides the hide, and the hide would have given less than 15 anyway.
    expect(calculateAc(member({ con: 16 }), [LEATHER], [feature("Thick Hide", [THICK_HIDE])], []).total).toBe(13);
  });

  // Bug caught: the homebrew Loxodon's plain max (no `when`) behaving like the library one, or armour that is better being replaced by the hide.
  it("a hide with no `when` competes with worn armour by plain max; one with it is replaced", () => {
    const leatherPlus = worn(item({ name: "Studded Leather", armor: { kind: "body", category: "light", base: 12, dex: "full" } }), "body");
    const con20 = member({ con: 20, dex: 14 }); // hide 12 + 5 = 17; studded 12 + 2 = 14
    expect(calculateAc(con20, [leatherPlus], [feature("Natural Armor", [HOMEBREW_NATURAL])], []).total).toBe(17);
    expect(calculateAc(con20, [leatherPlus], [feature("Thick Hide", [THICK_HIDE])], []).total).toBe(14);
    const con8 = member({ con: 8, dex: 14 }); // hide 12 - 1 = 11 loses to 14
    expect(calculateAc(con8, [leatherPlus], [feature("Natural Armor", [HOMEBREW_NATURAL])], []).total).toBe(14);
  });

  // Bug caught: Glazed Skin converted to an `ac_base` of 1, which never wins and adds nothing.
  it("Glazed Skin is +1 only while unarmoured, and a flat +1 applies always", () => {
    const glazed = [feature("Glazed Skin", [GLAZED_SKIN])];
    expect(calculateAc(member(), [], glazed, []).total).toBe(13);
    expect(calculateAc(member(), [LEATHER], glazed, []).total).toBe(13);
    const warforged = [feature("Warforged", [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] }])];
    expect(calculateAc(member(), [LEATHER], warforged, []).total).toBe(14);
  });
});

describe("a toggled feature (Shellfolk Draw In)", () => {
  const f = [{ ...feature("Draw In", DRAW_IN) }];
  const on = { draw_in_active: true };
  const save = (ability: "str" | "dex" | "con", classChoices: Record<string, unknown>) =>
    resolveD20(d20Subject({ conditions: [], features: f, toggles: [...activeToggles(classChoices)] }), { ruleset: "2014", test: { roll: "save", ability } }).value.mode;

  // Bug caught: the toggle never reaching the subject (toggles were always empty), so Draw In did nothing on the sheet.
  it("adds 4 AC while drawn in and nothing while not", () => {
    expect(calculateAc(member({ class_choices: on }), [], f, []).total).toBe(16);
    expect(calculateAc(member(), [], f, []).total).toBe(12);
  });

  it("gives advantage on Strength and Constitution saves, disadvantage on Dexterity saves, only while on", () => {
    expect([save("str", on), save("con", on), save("dex", on)]).toEqual(["advantage", "advantage", "disadvantage"]);
    expect([save("str", {}), save("con", {}), save("dex", {})]).toEqual(["normal", "normal", "normal"]);
  });

  // Bug caught: the `condition` effect ignored, so a drawn-in creature was not Prone (its attackers got no advantage, its own attacks no disadvantage).
  it("imposes Prone on the bearer, once, so an attack against it from 5 feet has advantage and its own attacks disadvantage", () => {
    const bearer = d20Subject({ conditions: [], features: f, toggles: ["draw_in"] });
    const attack = resolveD20(bearer, { ruleset: "2014", test: { roll: "attack", delivery: "melee" } });
    expect(attack.value.mode).toBe("disadvantage");
    const against = resolveD20(d20Subject({ conditions: [] }), { ruleset: "2014", test: { roll: "attack", delivery: "melee", within_five_feet: true }, target: bearer });
    expect(against.value.mode).toBe("advantage");
    // Already Prone: not imposed a second time.
    const twice = resolveD20(d20Subject({ conditions: [{ name: "Prone" }], features: f, toggles: ["draw_in"] }), { ruleset: "2014", test: { roll: "attack", delivery: "melee" } });
    expect(twice.reasons.filter((r) => r.source.id === "prone")).toHaveLength(1);
  });

  it("stops the speed while on", () => {
    const speed = (toggles: string[]) => resolveSpeed({ ...d20Subject({ conditions: [], features: f, toggles }), speeds: { walk: 30 } }, { ruleset: "2014" }).value;
    expect(speed(["draw_in"])).toBe(0);
    expect(speed([])).toBe(30);
  });
});

describe("a switched-on toggle on a check and on initiative", () => {
  const focus = (): EngineFeature => ({ feature: { id: "focus", name: "Focus" }, mechanics: { passive: [
    { kind: "d20_bonus", test: { roll: "check" }, add: [{ kind: "flat", value: 3 }], when: { toggle: "focus" } },
    { kind: "d20_bonus", test: { roll: "initiative" }, add: [{ kind: "flat", value: 2 }], when: { toggle: "focus" } },
  ] } });
  const jack = jackOfAllTrades([focus()], "2014");
  const scores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
  const source = { ...scores, proficiency_bonus: 2, skill_proficiencies: {} };

  // Bug caught: a toggle on the sheet reaching AC and saves but not checks, so a feature that helps ability checks while on did nothing there.
  it("reaches a skill check from the member's choices, or from explicit toggles", () => {
    const on = { focus_active: true };
    expect(skillCheckAnswer({ ...source, class_choices: on }, "stealth", jack)?.modifier).toBe(3);
    expect(skillCheckAnswer({ ...source, class_choices: {} }, "stealth", jack)?.modifier).toBe(0);
    expect(skillCheckAnswer(source, "stealth", jack, { toggles: ["focus"] })?.modifier).toBe(3);
    expect(skillCheckAnswer(source, "stealth", jack)?.modifier).toBe(0);
  });

  // An initiative roll is also a Dexterity check, so the check bonus (3) and the initiative bonus (2) both apply: 5.
  // Bug caught: the initiative bonus baked when a combatant joins ignoring what is switched on, and a roll made under a toggle ignoring it.
  it("reaches the initiative a character carries and the initiative it rolls", () => {
    const member = (class_choices: Record<string, boolean>) => ({ ...scores, initiative_bonus: 0, proficiency_bonus: 2, wildshape_state: null, conditions: [], class_choices });
    expect(characterInitiativeExtra(member({ focus_active: true }), jack, scores)).toBe(5);
    expect(characterInitiativeExtra(member({}), jack, scores)).toBe(0);
    expect(characterInitiativeSource(member({ focus_active: true }), jack, scores).toggles).toEqual(["focus"]);
    expect(initiativeRoll({ dex_mod: 0, features: [focus()], toggles: ["focus"], conditions: [] }, "2014").bonus).toBe(5);
    expect(initiativeRoll({ dex_mod: 0, features: [focus()], conditions: [] }, "2014").bonus).toBe(0);
  });
});
