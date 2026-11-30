import type { ItemType } from "@/types/item.types";
import type { ArmorCategory, ItemArmor, ItemBodyArmor } from "@/types/itemRules.types";

/**
 * The editor's side of an item's `armor` (#911 wave 5b): the standard armours it offers as presets, and how the item's type
 * decides which kind of armour it can hold. A preset only fills the fields; what is stored is the structured `armor`, never a
 * preset's name, so choosing "Chain Mail" and then changing its base is simply a different armour.
 */

export interface ArmorPreset {
  key: string;
  label: string;
  armor: ItemBodyArmor;
}

const body = (category: ArmorCategory, base: number, dex: ItemBodyArmor["dex"], more: Pick<ItemBodyArmor, "strength" | "stealth_disadvantage"> = {}): ItemBodyArmor => ({ kind: "body", category, base, dex, ...more });

/** The armours of the SRD tables (PHB 2014, SRD 5.2), lightest first. */
export const ARMOR_PRESETS: readonly ArmorPreset[] = [
  { key: "padded", label: "Padded", armor: body("light", 11, "full", { stealth_disadvantage: true }) },
  { key: "leather", label: "Leather", armor: body("light", 11, "full") },
  { key: "studded_leather", label: "Studded leather", armor: body("light", 12, "full") },
  { key: "hide", label: "Hide", armor: body("medium", 12, 2) },
  { key: "chain_shirt", label: "Chain shirt", armor: body("medium", 13, 2) },
  { key: "scale_mail", label: "Scale mail", armor: body("medium", 14, 2, { stealth_disadvantage: true }) },
  { key: "breastplate", label: "Breastplate", armor: body("medium", 14, 2) },
  { key: "half_plate", label: "Half plate", armor: body("medium", 15, 2, { stealth_disadvantage: true }) },
  { key: "ring_mail", label: "Ring mail", armor: body("heavy", 14, "none", { stealth_disadvantage: true }) },
  { key: "chain_mail", label: "Chain mail", armor: body("heavy", 16, "none", { strength: 13, stealth_disadvantage: true }) },
  { key: "splint", label: "Splint", armor: body("heavy", 17, "none", { strength: 15, stealth_disadvantage: true }) },
  { key: "plate", label: "Plate", armor: body("heavy", 18, "none", { strength: 15, stealth_disadvantage: true }) },
];

/** The value of the preset select when the armour is set but is none of the presets. */
export const CUSTOM_ARMOR = "custom";

const sameArmor = (a: ItemBodyArmor, b: ItemBodyArmor): boolean =>
  a.category === b.category && a.base === b.base && a.dex === b.dex && a.strength === b.strength && a.stealth_disadvantage === b.stealth_disadvantage;

/** Which preset an armour is exactly, `custom` when it is body armour of no preset, `""` when there is none. */
export function presetKeyOf(armor: ItemArmor | null): string {
  if (armor === null || armor.kind !== "body") return "";
  return ARMOR_PRESETS.find((p) => sameArmor(p.armor, armor))?.key ?? CUSTOM_ARMOR;
}

/** The kind of armour an item type holds: body armour for an armor, a shield for a shield, none for anything else. */
export function armorKindOf(itemType: ItemType): ItemArmor["kind"] | null {
  return itemType === "armor" ? "body" : itemType === "shield" ? "shield" : null;
}

/**
 * The armour an item of this type can keep: its own when the kind follows the type, else none. Changing the type from armor to
 * shield (or to a ring) drops what no longer fits, so a ring never saves with chain mail's numbers.
 */
export function armorOfType(itemType: ItemType, armor: ItemArmor | null): ItemArmor | null {
  const kind = armorKindOf(itemType);
  return kind !== null && armor !== null && armor.kind === kind ? armor : null;
}
