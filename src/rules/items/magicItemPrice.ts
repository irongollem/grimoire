import type { Item, ItemRarity } from "../../types/item.types.ts";

/**
 * RULE magic-item value (DMG 2024 "Magic Item Rarities and Values"): an item's value is its rarity's, plus the cost of the armour or weapon
 * it is made from; a consumable's is half its rarity's. Used for both editions: 2014 prices magic items too vaguely to play with
 * (the maintainer, 1 Dec 2026). A cost the entry states itself is the DM's own and stands.
 */
export const RARITY_VALUE_GP: Partial<Record<ItemRarity, number>> = { common: 100, uncommon: 400, rare: 4000, very_rare: 40000, legendary: 200000 };

const GP_PER: Record<string, number> = { cp: 0.01, sp: 0.1, ep: 0.5, gp: 1, pp: 10 };

/** A printed 5e cost in gold pieces ("15 gp", "1,500 gp"); null when it is not one. */
export function costInGp(cost: string | null): number | null {
  if (cost === null) return null;
  const m = /^\s*([\d,]+(?:\.\d+)?)\s*(cp|sp|ep|gp|pp)\s*$/i.exec(cost);
  return m === null ? null : Number(m[1].replaceAll(",", "")) * GP_PER[m[2].toLowerCase()];
}

/** The cost of an entry held on a base, as text; null when neither states one and the rarity has no value (an artifact). */
export function heldPrice(entry: Pick<Item, "cost" | "rarity" | "item_type">, base: Pick<Item, "cost">): string | null {
  if (entry.cost !== null && entry.cost.trim() !== "") return entry.cost;
  const value = RARITY_VALUE_GP[entry.rarity];
  if (value === undefined) return entry.rarity === "mundane" ? base.cost : null;
  const made = costInGp(base.cost);
  const total = (entry.item_type === "ammunition" ? value / 2 : value) + (made === null ? 0 : made);
  return `${total.toLocaleString("en-US")} gp`;
}
