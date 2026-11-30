import { ARMOR_CATEGORIES, type ArmorCategory, type ItemArmor, type ItemMechanics } from "../../types/itemRules.types.ts";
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

/** An item's `mechanics`. A bad effect is reported and the whole value refused: an item with half its magic is worse than one with none. */
export function parseItemMechanics(value: unknown): ParsedItemMechanics {
  const errors: string[] = [];
  if (!isRecord(value)) return { value: {}, errors: ["mechanics: expected an object"] };
  unknownKeys(value, ["passive"], "mechanics", errors);
  if (value.passive === undefined) return { value: {}, errors };
  const passive = parsePassive(value.passive, errors, "mechanics.passive");
  if (errors.length > 0 || passive === null) return { value: {}, errors };
  return { value: { passive }, errors };
}
