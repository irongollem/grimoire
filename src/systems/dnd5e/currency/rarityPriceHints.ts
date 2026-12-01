import type { CurrencyConfig } from "@/lib/currency/currency";
import { RARITY_VALUE_GP } from "@/rules/items/magicItemPrice";
import { ITEM_RARITIES, ITEM_RARITY_LABELS, type ItemRarity } from "@/types/item.types";

/**
 * What a magic item is worth by rarity (`RARITY_VALUE_GP`: the 2024 values, used for both editions), as guidance for a DM to read. It is 5e data
 * written in gold pieces, so it is text rather than a `Coins` map: it is guidance, not a price anyone pays.
 */
function hintFor(rarity: ItemRarity): string {
  if (rarity === "mundane") return "Mundane: market price";
  if (rarity === "artifact") return "Artifact: priceless";
  const value = RARITY_VALUE_GP[rarity];
  return value === undefined ? "" : `${ITEM_RARITY_LABELS[rarity]}: ${value.toLocaleString("en-US")} gp, half that if it is used up`;
}

/**
 * The hint for a rarity, or "" when the campaign's currency has no gold piece:
 * a table of gp prices means nothing in coins the campaign does not use.
 */
export function rarityPriceHint(rarity: string | null | undefined, currency: CurrencyConfig): string {
  if (!currency.denominations.some((d) => d.key === "gp")) return "";
  const known = ITEM_RARITIES.find((r) => r === rarity);
  return known === undefined ? "" : hintFor(known);
}
