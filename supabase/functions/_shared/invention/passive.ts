// What an invention's declared mechanics do to the person who holds the item, as passive effects (#911 wave 5b).
//
// The draft keeps `mechanics` as the model declared them, for the DM to read and for the budget check. The item the DM
// approves also needs them as data in the rule engine's vocabulary, so the draft carries the same list a second time as
// `passive`, worked out here once, when the draft is built (never at run time), and the approve function copies it into
// `items.mechanics`. An effect holds while the item is equipped, and only while attuned when the item asks for attunement.
//
// Not mapped to a held-item effect, on purpose: `attack_bonus` and `extra_damage` (a weapon's own magic belongs to that
// weapon, and a held-item effect would bonus every attack; `inventionWeaponMagic` below writes them as `mechanics.weapon`), `healing`, `spell` and `charges` (not passive), `minor` (prose). An `advantage` whose
// target the engine cannot name stays in the item's text and is reported back in `unmapped`.

import type { PassiveEffect } from "../../../../src/systems/dnd5e/engine/effects.types.ts";
import { parseItemMechanics } from "../../../../src/rules/items/itemRules.ts";
import { DAMAGE_TYPES } from "../../../../src/types/damage.types.ts";
import type { WeaponMagic } from "../../../../src/types/itemRules.types.ts";
import type { InventionMechanic } from "./types.ts";

const ABILITIES: Record<string, "str" | "dex" | "con" | "int" | "wis" | "cha"> = {
  strength: "str", str: "str", dexterity: "dex", dex: "dex", constitution: "con", con: "con",
  intelligence: "int", int: "int", wisdom: "wis", wis: "wis", charisma: "cha", cha: "cha",
};

const SKILL_KEYS = [
  "acrobatics", "animal_handling", "arcana", "athletics", "deception", "history", "insight", "intimidation", "investigation",
  "medicine", "nature", "perception", "performance", "persuasion", "religion", "sleight_of_hand", "stealth", "survival",
] as const;

type Test = Extract<PassiveEffect, { kind: "d20_mode" }>["test"];

/** The d20 Test an advantage names, when it names one the engine has; null for anything else (it stays prose). */
function testFor(on: string): Test | null {
  const text = on.toLowerCase().replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
  if (text === "initiative" || text === "initiative rolls") return { roll: "initiative" };
  if (text === "death saving throws" || text === "death saves") return { roll: "death_save" };
  if (text === "saving throws" || text === "all saving throws" || text === "saves") return { roll: "save" };
  const save = /^(\w+) (?:saving throws?|saves?)$/.exec(text);
  if (save?.[1] !== undefined && ABILITIES[save[1]] !== undefined) return { roll: "save", abilities: [ABILITIES[save[1]]] };
  const check = /^(\w+) (?:checks?|ability checks?)$/.exec(text);
  if (check?.[1] !== undefined && ABILITIES[check[1]] !== undefined) return { roll: "check", abilities: [ABILITIES[check[1]]] };
  const skill = SKILL_KEYS.find((key) => text === key.replace(/_/g, " ") || text === `${key.replace(/_/g, " ")} checks`);
  if (skill !== undefined) return { roll: "check", skills: [skill] };
  return null;
}

export interface InventionPassive {
  passive: PassiveEffect[];
  /** The advantage targets that stayed prose, one sentence each, for the draft's adjustments. */
  unmapped: string[];
}

export function inventionPassive(mechanics: InventionMechanic[], opts: { attuned: boolean }): InventionPassive {
  const when = opts.attuned ? { when: { attuned: true } } : {};
  const passive: PassiveEffect[] = [];
  const unmapped: string[] = [];
  for (const m of mechanics) {
    switch (m.kind) {
      case "ac_bonus":
        passive.push({ kind: "ac_bonus", add: [{ kind: "flat", value: m.value }], ...when });
        break;
      case "save_bonus":
        passive.push({ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: m.value }], ...when });
        break;
      case "resistance":
        passive.push({ kind: "defense", level: "resistance", damage_types: [m.damage_type.toLowerCase()], ...(m.unless === undefined ? {} : { unless: m.unless }), ...when });
        break;
      case "advantage": {
        const test = testFor(m.on);
        if (test === null) unmapped.push(`Advantage on ${m.on} is in the item's text only, not applied automatically.`);
        else passive.push({ kind: "d20_mode", test, mode: "advantage", ...when });
        break;
      }
      default:
        break;
    }
  }
  return { passive, unmapped };
}

/**
 * A weapon's or ammunition's own magic from what the invention declared (#1359): `attack_bonus` is its bonus to attack and damage
 * rolls and `extra_damage` damage it adds on a hit, and either makes its damage magical. Null for any other item, whose
 * `attack_bonus` stays in the text, and for a declaration that does not parse (a damage type the engine has no name for): that
 * stays in the text too, said in `unmapped`.
 */
export function inventionWeaponMagic(mechanics: InventionMechanic[], itemType: string): { weapon: WeaponMagic | null; unmapped: string[] } {
  const unmapped: string[] = [];
  if (itemType !== "weapon" && itemType !== "ammunition") return { weapon: null, unmapped };
  const weapon: WeaponMagic = {};
  for (const m of mechanics) {
    // "+N to attack and damage rolls", as the draft reads. The budget allows one such entry.
    if (m.kind === "attack_bonus") {
      weapon.attack = m.value;
      weapon.damage = m.value;
    }
    if (m.kind === "extra_damage") {
      const type = DAMAGE_TYPES.find((t) => t === m.damage_type.toLowerCase());
      if (type === undefined) unmapped.push(`Extra ${m.damage_type} damage is in the item's text only, not applied automatically.`);
      else weapon.extra = [...(weapon.extra === undefined ? [] : weapon.extra), { label: "Extra damage", dice: m.dice, type }];
    }
  }
  if (weapon.attack === undefined && weapon.extra === undefined) return { weapon: null, unmapped };
  weapon.magical = true;
  const parsed = parseItemMechanics({ weapon });
  if (parsed.errors.length > 0) return { weapon: null, unmapped: [...unmapped, "The weapon's bonuses are in the item's text only, not applied automatically."] };
  return { weapon, unmapped };
}
