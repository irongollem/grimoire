import { parseExpression } from "../../lib/dice/dice.ts";
import { DAMAGE_TYPES } from "../../types/damage.types.ts";
import { MONSTER_TYPES } from "../../types/monster.types.ts";
import { ARMOR_CATEGORIES, type ArmorCategory, type ArmorMagic, type ItemArmor, type ItemBase, type ItemBases, type ItemMechanics, type ItemRecharge, type ItemSpell, RECHARGE_TIMES, type RechargeTime, type WeaponExtraDamage, type WeaponMagic } from "../../types/itemRules.types.ts";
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
  unknownKeys(value, ["label", "dice", "type", "against", "not_against", "on", "choice"], path, errors);
  if (typeof value.label !== "string" || value.label.trim() === "") errors.push(`${path}.label: expected a name`);
  if (typeof value.dice !== "string" || parseExpression(value.dice) === null) errors.push(`${path}.dice: expected dice or a number`);
  if (value.type !== undefined && !isMember(DAMAGE_TYPES, value.type)) errors.push(`${path}.type: not a damage type`);
  // A closed list: the extra is matched to a creature's type word for word, so "dragons" would save and never apply.
  for (const key of ["against", "not_against"] as const) {
    const kinds = value[key];
    if (kinds !== undefined && !(Array.isArray(kinds) && kinds.length > 0 && kinds.every((k) => isMember(MONSTER_TYPES, k)))) {
      errors.push(`${path}.${key}: expected creature types (${MONSTER_TYPES.join(", ")})`);
    }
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

/** What an entry's magic does to its base's armour, read from untrusted jsonb; null with the reasons in `errors`. */
function parseArmorMagic(value: unknown, errors: string[]): ArmorMagic | null {
  const path = "mechanics.armor";
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  const before = errors.length;
  unknownKeys(value, ["no_stealth_disadvantage", "no_strength", "dex"], path, errors);
  for (const key of ["no_stealth_disadvantage", "no_strength"] as const) {
    if (value[key] !== undefined && value[key] !== true) errors.push(`${path}.${key}: expected true, or leave it out`);
  }
  if (value.dex !== undefined && !isInt(value.dex, 1, 10)) errors.push(`${path}.dex: expected a whole number from 1 to 10`);
  return errors.length > before ? null : (value as ArmorMagic);
}

/** The spells an item casts (#1403), read from untrusted jsonb; null with the reasons in `errors`. */
function parseItemSpells(value: unknown, errors: string[]): ItemSpell[] | null {
  if (!Array.isArray(value)) {
    errors.push("mechanics.spells: expected a list");
    return null;
  }
  const before = errors.length;
  const spells: ItemSpell[] = [];
  value.forEach((raw, i) => {
    const path = `mechanics.spells[${i}]`;
    if (!isRecord(raw)) {
      errors.push(`${path}: expected an object`);
      return;
    }
    unknownKeys(raw, ["spell_id", "cost", "level", "upcast"], path, errors);
    const id = raw.spell_id;
    const idOk = typeof id === "string" && id.trim() !== "";
    if (!idOk) errors.push(`${path}.spell_id: expected a spell id`);
    const costOk = isInt(raw.cost, 0, 1000);
    if (!costOk) errors.push(`${path}.cost: expected a whole number of charges, 0 or more`);
    if (raw.level !== undefined && !isInt(raw.level, 0, 9)) errors.push(`${path}.level: expected a whole number from 0 to 9, or leave it out`);
    const upcastOk = raw.upcast === undefined || raw.upcast === true;
    if (!upcastOk) errors.push(`${path}.upcast: expected true, or leave it out`);
    if (idOk && costOk && upcastOk) {
      spells.push({ spell_id: id, cost: raw.cost as number, ...(raw.level === undefined ? {} : { level: raw.level as number }), ...(raw.upcast === true ? { upcast: true as const } : {}) });
    }
  });
  return errors.length > before ? null : spells;
}

/** What may be written as the number of charges that come back: "all", a whole number or dice. */
export const RECHARGE_REGAIN = /^(all|\d+|\d+d\d+(?:[+-]\d+)?)$/;

/**
 * An item's `recharge` (#1403) read from untrusted jsonb: `{ when, regain, destroy_on_last? }`, or null for none. Anything
 * that does not read whole is null: an item that recharges at the wrong time or by the wrong amount is worse than one that does not.
 */
export function parseItemRecharge(value: unknown): ItemRecharge | null {
  if (!isRecord(value)) return null;
  if (Object.keys(value).some((k) => k !== "when" && k !== "regain" && k !== "destroy_on_last")) return null;
  if (!isMember(RECHARGE_TIMES, value.when)) return null;
  if (typeof value.regain !== "string" || !RECHARGE_REGAIN.test(value.regain)) return null;
  if (value.destroy_on_last !== undefined && value.destroy_on_last !== true) return null;
  return { when: value.when, regain: value.regain, ...(value.destroy_on_last === true ? { destroy_on_last: true } : {}) };
}

/** Why a recharge being edited cannot be saved, or null when it can (including no recharge at all). */
export function itemRechargeProblem(recharge: ItemRecharge | null): string | null {
  if (recharge === null || parseItemRecharge(recharge) !== null) return null;
  return "Charges that come back: write dice (1d6+1) or a whole number, or tick All of them.";
}

const RECHARGE_WHEN_TEXT: Record<RechargeTime, string> = { dawn: "at dawn", dusk: "at dusk", short_rest: "on a short rest", long_rest: "on a long rest" };

/** How people read a recharge: "Regains 1d6+1 at dawn", "Regains all on a long rest, and may be destroyed on the last charge". One wording for every screen. */
export function formatItemRecharge(recharge: ItemRecharge): string {
  const text = `Regains ${recharge.regain} ${RECHARGE_WHEN_TEXT[recharge.when]}`;
  return recharge.destroy_on_last ? `${text}, and may be destroyed on the last charge` : text;
}

/** An item's `mechanics`. A bad effect is reported and the whole value refused: an item with half its magic is worse than one with none. */
export function parseItemMechanics(value: unknown): ParsedItemMechanics {
  const errors: string[] = [];
  if (!isRecord(value)) return { value: {}, errors: ["mechanics: expected an object"] };
  unknownKeys(value, ["passive", "weapon", "armor", "spells"], "mechanics", errors);
  const passive = value.passive === undefined ? undefined : parsePassive(value.passive, errors, "mechanics.passive");
  const weapon = value.weapon === undefined ? undefined : parseWeaponMagic(value.weapon, errors);
  const armor = value.armor === undefined ? undefined : parseArmorMagic(value.armor, errors);
  const spells = value.spells === undefined ? undefined : parseItemSpells(value.spells, errors);
  if (errors.length > 0 || passive === null || weapon === null || armor === null || spells === null) return { value: {}, errors };
  return {
    value: {
      ...(passive === undefined ? {} : { passive }),
      ...(weapon === undefined ? {} : { weapon }),
      ...(armor === undefined ? {} : { armor }),
      ...(spells === undefined ? {} : { spells }),
    },
    errors,
  };
}

/** The spells an item's rules name, in order, each once; none for rules that do not read whole (see `parseItemMechanics`). */
export function itemSpellIds(mechanics: unknown): string[] {
  const spells = parseItemMechanics(mechanics).value.spells ?? [];
  return [...new Set(spells.map((s) => s.spell_id))];
}

export interface ParsedItemBases {
  value: ItemBases | null;
  errors: string[];
}

const inPercent = (v: unknown): v is number => typeof v === "number" && v >= 0 && v <= 100;
const BASE_NAME_PLACEHOLDER = "{base}";

/**
 * An item's `bases` (#1359): the library items an entry comes on, each with the entry's picture on it. `null` is valid and means
 * "no bases". Strict like the rest: a base that is listed twice, an unknown key, or a name pattern that cannot place the base's
 * name would give a held item that is not what was written. Whether each id is a library item with no bases of its own is
 * the database's to judge (private.validate_item_bases); this reads the shape.
 */
export function parseItemBases(value: unknown): ParsedItemBases {
  if (value === null) return { value: null, errors: [] };
  const errors: string[] = [];
  if (!isRecord(value)) return { value: null, errors: ["bases: expected an object or null"] };
  unknownKeys(value, ["name", "items"], "bases", errors);
  if (value.name !== undefined && (typeof value.name !== "string" || !value.name.includes(BASE_NAME_PLACEHOLDER))) {
    errors.push(`bases.name: expected text containing ${BASE_NAME_PLACEHOLDER}, or leave it out`);
  }
  const listed = value.items;
  if (!Array.isArray(listed) || listed.length === 0) {
    errors.push("bases.items: expected a list with at least one base");
    return { value: null, errors };
  }
  const items: ItemBase[] = [];
  const seen = new Set<string>();
  listed.forEach((raw, i) => {
    const path = `bases.items[${i}]`;
    if (!isRecord(raw)) {
      errors.push(`${path}: expected an object`);
      return;
    }
    unknownKeys(raw, ["item", "image_url", "focal_point"], path, errors);
    const id = raw.item;
    if (typeof id !== "string" || id.trim() === "" || id.includes("@")) errors.push(`${path}.item: expected a library item id`);
    else if (seen.has(id)) errors.push(`${path}.item: '${id}' is listed twice`);
    else seen.add(id);
    if (raw.image_url !== undefined && (typeof raw.image_url !== "string" || raw.image_url === "")) errors.push(`${path}.image_url: expected an address, or leave it out`);
    const focal = raw.focal_point;
    if (focal !== undefined) {
      const ok = isRecord(focal) && Object.keys(focal).length === 2 && inPercent(focal.x) && inPercent(focal.y);
      if (!ok) errors.push(`${path}.focal_point: expected x and y as percentages from 0 to 100`);
    }
    if (typeof id === "string") {
      items.push({ item: id, ...(raw.image_url === undefined ? {} : { image_url: raw.image_url as string }), ...(focal === undefined ? {} : { focal_point: focal as { x: number; y: number } }) });
    }
  });
  if (errors.length > 0) return { value: null, errors };
  return { value: { ...(value.name === undefined ? {} : { name: value.name as string }), items }, errors };
}

/** What a rest gave back to one carried item (`take_spellcasting_rest` returns these as `items_recharged`). */
export type ItemRecharged = { id: string; name: string; regained: number; left: number; max: number };

/** The `items_recharged` of a rest, read from the rpc's untrusted json: the entries that read whole, in order. */
export function parseItemsRecharged(value: unknown): ItemRecharged[] {
  if (!isRecord(value) || !Array.isArray(value.items_recharged)) return [];
  return value.items_recharged.flatMap((row: unknown) => {
    if (!isRecord(row) || typeof row.id !== "string" || typeof row.name !== "string") return [];
    if (!isInt(row.regained, 0, 100000) || !isInt(row.left, 0, 100000) || !isInt(row.max, 1, 100000)) return [];
    return [{ id: row.id, name: row.name, regained: row.regained, left: row.left, max: row.max }];
  });
}

/** "+4 charges (6 left)", or "full" once it is back at its maximum: what one item got back. */
export function formatItemRecharged(row: ItemRecharged): string {
  if (row.left >= row.max) return `${row.name}: full`;
  return `${row.name}: +${row.regained} ${row.regained === 1 ? "charge" : "charges"} (${row.left} left)`;
}
