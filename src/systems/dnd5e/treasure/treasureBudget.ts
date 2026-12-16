/**
 * The treasure numbers, in one place (#1449 round 5): what a tier of play is worth in coins and items. The Hoard card's
 * roll (`ai/ask/adapters/hoardRoll.ts`) and the Treasure budget advisor read the same data, so the range the advisor states
 * is the range the roll can land in by construction, and a test holds them to it.
 *
 * THIS IS OUR OWN RULE. It is not the Dungeon Master's Guide's treasure tables (hoard or individual) and uses none of their
 * numbers or layout (the maintainer's licensing line):
 *  - **A hoard** is coins, `base x 2d6 / 7` counted in the campaign's price coin (base 50, 500, 5000, 50000 for tiers 1 to 4,
 *    so the average roll is the base itself), and 1d3, 1d4, 1d4+1 or 1d4+2 items by tier, each drawn by the tier's rarity
 *    weights. Never mundane, never artifact: neither is on any tier's list.
 *  - **An individual** is one creature's pocket: a tenth of the hoard's coin base, rolled the same way, and a one in ten
 *    chance of a single item of the tier's lowest listed rarity. A tenth keeps the sum a party takes from ten bodies near
 *    one hoard's coins, and the lowest rarity keeps a pocket from carrying anything a tier's hoard would call a prize. It is
 *    a simple rule of ours, never the DMG's individual treasure tables.
 * Tier 1 to 4 are `LOOT_TIERS` in the edge contract (levels 1-4, 5-10, 11-16, 17 and up).
 */
import type { CurrencyConfig, Denomination } from "@/lib/currency/currency";
import type { ItemRarity } from "@/types/item.types";

export type HoardTier = 1 | 2 | 3 | 4;
export const HOARD_TIERS: readonly HoardTier[] = [1, 2, 3, 4];

/** The rarities a hoard may hold, lowest first: mundane and artifact are on no tier's list. */
export const HOARD_RARITIES = ["common", "uncommon", "rare", "very_rare", "legendary"] as const satisfies readonly ItemRarity[];
export type HoardRarity = (typeof HOARD_RARITIES)[number];

interface TierRule {
  /** The coin base, in the price coin, before the 2d6 / 7. */
  coinBase: number;
  /** The item count: 1d`sides` plus `plus`. */
  items: { sides: number; plus: number };
  /** Weights per rarity; they need not sum to 100 but do. */
  weights: Readonly<Partial<Record<HoardRarity, number>>>;
}

/** Our rule, as data. Never the DMG's numbers. */
export const HOARD_RULES: Readonly<Record<HoardTier, TierRule>> = {
  1: { coinBase: 50, items: { sides: 3, plus: 0 }, weights: { common: 70, uncommon: 30 } },
  2: { coinBase: 500, items: { sides: 4, plus: 0 }, weights: { common: 30, uncommon: 50, rare: 20 } },
  3: { coinBase: 5000, items: { sides: 4, plus: 1 }, weights: { uncommon: 30, rare: 50, very_rare: 20 } },
  4: { coinBase: 50000, items: { sides: 4, plus: 2 }, weights: { rare: 30, very_rare: 50, legendary: 20 } },
};

/** An individual creature's coins are this fraction of the hoard's coin base. */
export const INDIVIDUAL_COIN_DIVISOR = 10;
/** The chance, in percent, that an individual carries one item. */
export const INDIVIDUAL_ITEM_CHANCE = 10;

export type TreasureKind = "hoard" | "individual";

/** The highest party level each tier covers; 17 and up is tier 4. */
const TIER_TOP_LEVEL: readonly [number, HoardTier][] = [[4, 1], [10, 2], [16, 3]];

/** The tier a party level falls in. */
export function tierForLevel(level: number): HoardTier {
  return TIER_TOP_LEVEL.find(([top]) => level <= top)?.[1] ?? 4;
}

/** The coin base of a kind of treasure, in the price coin. */
export function coinBase(tier: HoardTier, kind: TreasureKind = "hoard"): number {
  const base = HOARD_RULES[tier].coinBase;
  return kind === "hoard" ? base : base / INDIVIDUAL_COIN_DIVISOR;
}

/** The coins one 2d6 roll (2 to 12) gives, in the price coin: `base x roll / 7`, at least 1. */
export function coinAmount(tier: HoardTier, roll: number, kind: TreasureKind = "hoard"): number {
  return Math.max(1, Math.round((coinBase(tier, kind) * roll) / 7));
}

export interface CoinBudget {
  /** The base itself, which is the average roll. */
  typical: number;
  /** The lowest and highest the 2d6 can give. */
  low: number;
  high: number;
}

/** What the coins can come to, in the price coin. */
export function coinBudget(tier: HoardTier, kind: TreasureKind = "hoard"): CoinBudget {
  return { typical: coinAmount(tier, 7, kind), low: coinAmount(tier, 2, kind), high: coinAmount(tier, 12, kind) };
}

export interface RarityChance {
  rarity: HoardRarity;
  percent: number;
}

export interface ItemBudget {
  /** The fewest and most items, and the chance of any at all in percent (100 for a hoard). */
  min: number;
  max: number;
  chance: number;
  /** The rarities an item can be and each one's chance, lowest first, in percent. */
  rarities: RarityChance[];
}

/** The tier's rarity weights as chances, lowest rarity first. */
function rarityChances(tier: HoardTier): RarityChance[] {
  const weights = HOARD_RULES[tier].weights;
  const total = HOARD_RARITIES.reduce((sum, r) => sum + (weights[r] ?? 0), 0);
  return HOARD_RARITIES.flatMap((rarity) => {
    const w = weights[rarity];
    return w ? [{ rarity, percent: Math.round((w / total) * 100) }] : [];
  });
}

/** How many items, and of which rarities. */
export function itemBudget(tier: HoardTier, kind: TreasureKind = "hoard"): ItemBudget {
  if (kind === "individual") {
    const lowest = rarityChances(tier)[0].rarity;
    return { min: 0, max: 1, chance: INDIVIDUAL_ITEM_CHANCE, rarities: [{ rarity: lowest, percent: 100 }] };
  }
  const { sides, plus } = HOARD_RULES[tier].items;
  return { min: 1 + plus, max: sides + plus, chance: 100, rarities: rarityChances(tier) };
}

/** The price coin of a currency (its default denomination), or null when the set names none it holds. */
function priceCoin(currency: CurrencyConfig): Denomination | null {
  return currency.denominations.find((d) => d.key === currency.default_key) ?? null;
}

/** True when the set has a price coin to count a budget in; a set with none cannot say "500 gp" and the budget shows no coin number. */
export function canExpressCoins(currency: CurrencyConfig): boolean {
  return priceCoin(currency) !== null;
}

/**
 * A count of the price coin as words in the campaign's own coin ("1,500 gp"), or null when the set has none. The Hoard roll
 * counts in the same coin (`coinAmount` x its value), so what is said here is what the roll lands in.
 */
export function coinWords(count: number, currency: CurrencyConfig): string | null {
  const coin = priceCoin(currency);
  return coin === null ? null : `${count.toLocaleString("en-US")} ${coin.abbr}`;
}
