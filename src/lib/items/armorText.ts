import type { ItemArmor } from "../../types/itemRules.types.ts";

/**
 * An item's armour as the cards and sheets print it: "14 + Dex (max 2)", "18" for heavy armour, "11 + Dex" for light, "+2" for
 * a shield. The one place it is worded, written from the data and nothing else (#911 wave 5b); a magic bonus is not in it, for
 * the item's `mechanics` say that. Empty for an item with no armour.
 */
export function armorText(armor: ItemArmor | null): string {
  if (armor === null) return "";
  if (armor.kind === "shield") return armor.bonus >= 0 ? `+${armor.bonus}` : `${armor.bonus}`;
  if (armor.dex === "none") return `${armor.base}`;
  if (armor.dex === "full") return `${armor.base} + Dex`;
  return `${armor.base} + Dex (max ${armor.dex})`;
}

/** What else an armour asks or costs, a line each, as a sheet prints it under the armor class: its Strength and its Stealth disadvantage. */
export function armorDemands(armor: ItemArmor | null): string[] {
  if (armor === null || armor.kind === "shield") return [];
  const lines: string[] = [];
  if (armor.strength !== undefined) lines.push(`Strength ${armor.strength}`);
  if (armor.stealth_disadvantage === true) lines.push("Disadvantage on Stealth");
  return lines;
}
