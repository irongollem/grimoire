import { parseExpression } from "../../lib/dice/dice.ts";
import { DAMAGE_TYPES } from "../../types/damage.types.ts";
import { MONSTER_TYPES } from "../../types/monster.types.ts";
import { ARMOR_CATEGORIES, type ArmorCategory, type ItemArmor, type ItemMechanics, type WeaponExtraDamage, type WeaponMagic } from "../../types/itemRules.types.ts";
import { parsePassive } from "../features/parsePassive.ts";
import { isMember, isRecord, type Rec } from "../features/parsePrimitives.ts";

/**
 * `armor` and `mechanics` of an item read from untrusted jsonb (#911 wave 5b). Strict, unlike a feature's passive list:
 * a key or value this app does not know is refused, because an item that wears as something other than what was written
 * would give a wrong AC with nothing to say so. Pure and edge-importable; the library importer and the editors validate with it.
 */

export interface ParsedItemArmor {
  value: ItemArmor | null;
  errors: string[];
}

export interface ParsedItemMechanics {
  value: ItemMechanics;
  errors: string[];
}

const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

function unknownKeys(value: Rec, allowed: readonly string[], path: string, errors: string[]): void {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) errors.push(`${path}.${key}: unknown key`);
}

/** An item's `armor`. `null` is valid and means "not armour"; anything unreadable gives `value: null` and the reasons in `errors`. */
export function parseItemArmor(value: unknown): ParsedItemArmor {
  if (value === null) return { value: null, errors: [] };
  const errors: string[] = [];
  if (!isRecord(value)) return { value: null, errors: ["armor: expected an object or null"] };
  if (value.kind === "shield") {
    unknownKeys(value, ["kind", "bonus"], "armor", errors);
    if (!isInt(value.bonus, -10, 20)) errors.push("armor.bonus: expected a whole number from -10 to 20");
    return errors.length > 0 ? { value: null, errors } : { value: { kind: "shield", bonus: value.bonus as number }, errors };
  }
  if (value.kind !== "body") return { value: null, errors: [`armor.kind: expected body or shield, got '${String(value.kind)}'`] };
  unknownKeys(value, ["kind", "category", "base", "dex", "strength", "stealth_disadvantage"], "armor", errors);
  if (!isMember(ARMOR_CATEGORIES, value.category)) errors.push("armor.category: expected light, medium or heavy");
  if (!isInt(value.base, 0, 40)) errors.push("armor.base: expected a whole number from 0 to 40");
  const dexOk = value.dex === "full" || value.dex === "none" || isInt(value.dex, 0, 10);
  if (!dexOk) errors.push("armor.dex: expected full, none or a whole-number cap from 0 to 10");
  if (value.strength !== undefined && !isInt(value.strength, 1, 30)) errors.push("armor.strength: expected a whole number from 1 to 30");
  if (value.stealth_disadvantage !== undefined && value.stealth_disadvantage !== true) errors.push("armor.stealth_disadvantage: expected true, or leave it out");
  if (errors.length > 0) return { value: null, errors };
  return {
    value: {
      kind: "body",
      category: value.category as ArmorCategory,
      base: value.base as number,
      dex: value.dex as "full" | "none" | number,
      ...(value.strength === undefined ? {} : { strength: value.strength as number }),
      ...(value.stealth_disadvantage === true ? { stealth_disadvantage: true as const } : {}),
    },
    errors,
  };
}

function parseExtra(value: unknown, path: string, errors: string[]): WeaponExtraDamage | null {
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  const before = errors.length;
  unknownKeys(value, ["label", "dice", "type", "against", "on", "choice"], path, errors);
  if (typeof value.label !== "string" || value.label.trim() === "") errors.push(`${path}.label: expected a name`);
  if (typeof value.dice !== "string" || parseExpression(value.dice) === null) errors.push(`${path}.dice: expected dice or a number`);
  if (value.type !== undefined && !isMember(DAMAGE_TYPES, value.type)) errors.push(`${path}.type: not a damage type`);
  const against = value.against;
  // A closed list: the extra is matched to a creature's type word for word, so "dragons" would save and never apply.
  if (against !== undefined && !(Array.isArray(against) && against.length > 0 && against.every((k) => isMember(MONSTER_TYPES, k)))) {
    errors.push(`${path}.against: expected creature types (${MONSTER_TYPES.join(", ")})`);
  }
  if (value.on !== undefined && value.on !== "natural_20") errors.push(`${path}.on: expected natural_20`);
  if (value.choice !== undefined && value.choice !== true) errors.push(`${path}.choice: expected true, or leave it out`);
  return errors.length > before ? null : (value as WeaponExtraDamage);
}

/** A weapon's magic read from untrusted jsonb; null with the reasons in `errors` when any part is unreadable. */
function parseWeaponMagic(value: unknown, errors: string[]): WeaponMagic | null {
  const path = "mechanics.weapon";
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  const before = errors.length;
  unknownKeys(value, ["attack", "damage", "magical", "crit_from", "extra"], path, errors);
  for (const key of ["attack", "damage"] as const) {
    if (value[key] !== undefined && !isInt(value[key], -10, 10)) errors.push(`${path}.${key}: expected a whole number from -10 to 10`);
  }
  if (value.magical !== undefined && value.magical !== true) errors.push(`${path}.magical: expected true, or leave it out`);
  if (value.crit_from !== undefined && !isInt(value.crit_from, 2, 20)) errors.push(`${path}.crit_from: expected a whole number from 2 to 20`);
  if (value.extra !== undefined) {
    if (!Array.isArray(value.extra)) errors.push(`${path}.extra: expected a list`);
    else value.extra.forEach((e, i) => parseExtra(e, `${path}.extra[${i}]`, errors));
  }
  return errors.length > before ? null : (value as WeaponMagic);
}

/** An item's `mechanics`. A bad effect is reported and the whole value refused: an item with half its magic is worse than one with none. */
export function parseItemMechanics(value: unknown): ParsedItemMechanics {
  const errors: string[] = [];
  if (!isRecord(value)) return { value: {}, errors: ["mechanics: expected an object"] };
  unknownKeys(value, ["passive", "weapon"], "mechanics", errors);
  const passive = value.passive === undefined ? undefined : parsePassive(value.passive, errors, "mechanics.passive");
  const weapon = value.weapon === undefined ? undefined : parseWeaponMagic(value.weapon, errors);
  if (errors.length > 0 || passive === null || weapon === null) return { value: {}, errors };
  return { value: { ...(passive === undefined ? {} : { passive }), ...(weapon === undefined ? {} : { weapon }) }, errors };
}
