import { formatPrice, type CurrencyConfig } from "@/lib/currency/currency";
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

/**
 * The item price advisor's answer (#1449 round 5). The numbers are the published guideline (game mechanics, `RARITY_VALUE_GP`,
 * the one table `hintFor` and a held item's price read too); the words are ours. The guideline is one value per rarity, not a range,
 * and says nothing about attunement, so neither is invented here: a consumable is half its rarity's value, nothing else moves it.
 */
export type RarityPriceAdvice =
  | { kind: "price"; rarityGp: number; gp: number; consumable: boolean; price: string; rarityPrice: string }
  | { kind: "market" | "priceless" | "unknown" | "no-coins" };

/** A gold-piece amount in the campaign's own coins, or null when the set has no gold piece or cannot write the amount whole. */
export function gpInCoins(gp: number, currency: CurrencyConfig): string | null {
  const gold = currency.denominations.find((d) => d.key === "gp");
  if (gold === undefined) return null;
  const value = gp * gold.value;
  return Number.isInteger(value) ? formatPrice(value, currency) : null;
}

/**
 * What to charge for an item of this rarity. "price" only when the table has a number AND the campaign's coins can write it;
 * otherwise the kind says why there is no number, so the card shows the rarity's words and never a wrong coin.
 */
export function rarityPriceAdvice(rarity: string | null | undefined, consumable: boolean, currency: CurrencyConfig): RarityPriceAdvice {
  const known = ITEM_RARITIES.find((r) => r === rarity);
  if (known === undefined) return { kind: "unknown" };
  if (known === "mundane") return { kind: "market" };
  if (known === "artifact") return { kind: "priceless" };
  const rarityGp = RARITY_VALUE_GP[known];
  if (rarityGp === undefined) return { kind: "unknown" };
  const gp = consumable ? rarityGp / 2 : rarityGp;
  const price = gpInCoins(gp, currency);
  const rarityPrice = gpInCoins(rarityGp, currency);
  if (price === null || rarityPrice === null) return { kind: "no-coins" };
  return { kind: "price", rarityGp, gp, consumable, price, rarityPrice };
}

/** Item types that are used up, so the guideline halves them: potions and scrolls, and ammunition (a held ammunition entry is priced at half too, `heldPrice`). */
export function isConsumableItemType(itemType: string): boolean {
  return itemType === "potion" || itemType === "scroll" || itemType === "ammunition";
}

/** What an item's editor tells the Item price card when it opens: the rarity picked and whether the type is used up. */
export interface ItemPriceContext {
  rarity: string;
  consumable: boolean;
  /** The editor's Cost text right now ("" when none), so Apply can say it replaces something. */
  cost: string;
}
