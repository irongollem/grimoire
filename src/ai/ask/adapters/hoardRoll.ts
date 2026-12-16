/**
 * The Hoard card's Roll route (#1449 round 4b), as pure logic: coins and items for a tier of play, with no model.
 *
 * THIS IS OUR OWN RULE. It is not the Dungeon Master's Guide's hoard tables and uses none of its numbers or its table
 * layout (the maintainer's licensing line); the constants below are the whole of it, held as data so a test and a reader
 * can see them. A hoard is:
 *  - **Coins**, one row: `base x 2d6 / 7`, counted in the campaign's price coin (its default denomination), then made into
 *    the campaign's own coins with `makeChange`. `base` is 50, 500, 5000 and 50000 for tiers 1 to 4, so the average roll is
 *    the base itself.
 *  - **Items**, one row each: a count (1d3, 1d4, 1d4+1, 1d4+2 by tier), and for each item a rarity drawn by the tier's
 *    weights, then one item of that rarity drawn with `drawByRarity` from the pool the campaign can see (the Vault's
 *    own visibility: enabled books and the DM's own items). Never mundane, never artifact: neither is on any tier's list.
 *    A rarity with nothing visible drops one rarity down; with nothing at all the row says so rather than inventing.
 * The tier is the card's pick (1 to 4, `LOOT_TIERS`: levels 1-4, 5-10, 11-16, 17+), or, on `auto`, the rounded average level
 * of the party at the table (no party reads as tier 1).
 *
 * Every part is a pure function of (its seed, the tier, the pool, the currency): nothing here reads a clock or `Math.random`.
 */
import { createRng } from "@/lib/rng";
import { formatCoins, makeChange, parsePrice, type Coins, type CurrencyConfig } from "@/lib/currency/currency";
import { drawByRarity } from "@/lib/dungeon-features/drawByRarity";
import { itemRefColumns, splitItemRef } from "@/lib/itemRef";
import { heldName } from "@/rules/items/heldItem";
import { randomBaseRef } from "@/rules/items/randomBase";
import { ITEM_RARITY_LABELS, type ItemIndexEntry, type ItemRarity } from "@/types/item.types";
import type { RolledPart } from "@/lib/ask/askRoll";
import { partSeed } from "@/ai/ask/rollers/tableRoll";
import { hasCoins } from "@/lib/currency/currency";
import type { LootPlacementInsert } from "@/types/quest.types";

export type HoardTier = 1 | 2 | 3 | 4;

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

/** The highest party level each tier covers; 17 and up is tier 4 (`LOOT_TIERS` in the edge contract says the same in words). */
const TIER_TOP_LEVEL: readonly [number, HoardTier][] = [[4, 1], [10, 2], [16, 3]];

/** The tier a party level falls in. */
export function tierForLevel(level: number): HoardTier {
  return TIER_TOP_LEVEL.find(([top]) => level <= top)?.[1] ?? 4;
}

/** The card's `tier` input ("auto", "1" to "4") with the party's levels: `auto` and anything unreadable read the party; no party is tier 1. */
export function resolveTier(pick: string | null, partyLevels: readonly number[]): HoardTier {
  if (pick !== null && pick !== "auto") {
    const n = Number(pick);
    if (n === 1 || n === 2 || n === 3 || n === 4) return n;
  }
  if (partyLevels.length === 0) return 1;
  return tierForLevel(Math.round(partyLevels.reduce((sum, level) => sum + level, 0) / partyLevels.length));
}

/** What a draw reads from the pool: the slim index entry satisfies it. */
export type HoardPoolItem = Pick<ItemIndexEntry, "id" | "name" | "rarity" | "item_type" | "bases">;

export interface HoardEnv {
  currency: CurrencyConfig;
  /** Every item the campaign can see (library of the enabled books plus its own); a base is read from it too. */
  pool: readonly HoardPoolItem[];
}

/** An item row says this when the campaign sees no item of any rarity the tier can give. */
export const NO_ITEM_TEXT = "No item to draw from the books you have switched on";

const sourceLine = (tier: HoardTier, rarity?: HoardRarity) => `Grimoire rule · Tier ${tier}${rarity ? ` · ${ITEM_RARITY_LABELS[rarity]}` : ""}`;

const dice = (rng: () => number, sides: number) => Math.floor(rng() * sides) + 1;

/** One rarity drawn by the tier's weights. */
function drawRarity(tier: HoardTier, rng: () => number): HoardRarity {
  const entries = HOARD_RARITIES.flatMap((r) => (HOARD_RULES[tier].weights[r] ? [[r, HOARD_RULES[tier].weights[r]] as const] : []));
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let pick = rng() * total;
  for (const [rarity, weight] of entries) {
    pick -= weight;
    if (pick < 0) return rarity;
  }
  return entries[entries.length - 1][0];
}

/** The coins row. */
function coinsPart(env: HoardEnv, tier: HoardTier, seed: number): RolledPart {
  const rng = createRng(seed);
  const roll = dice(rng, 6) + dice(rng, 6);
  const priceCoin = env.currency.denominations.find((d) => d.key === env.currency.default_key)?.value ?? 1;
  const value = Math.max(1, Math.round((HOARD_RULES[tier].coinBase * roll) / 7)) * priceCoin;
  return { key: "coins", label: "Coins", value: formatCoins(makeChange(value, env.currency), env.currency), source: sourceLine(tier), rollable: true };
}

/** What an item reference is called: the entry's name, or on a base the entry's own naming of it. Null when the entry is not in the pool. */
export function itemNameOf(ref: string, pool: readonly HoardPoolItem[]): string | null {
  const { entryId, baseId } = splitItemRef(ref);
  const entry = pool.find((it) => it.id === entryId);
  if (entry === undefined) return null;
  const base = baseId === null ? undefined : pool.find((it) => it.id === baseId);
  return base === undefined ? entry.name : heldName(entry, base);
}

/** One item row from a seed: the rarity by weight, then an item of it, dropping a rarity down while none is visible. */
function itemPart(env: HoardEnv, tier: HoardTier, key: string, seed: number): RolledPart {
  const rng = createRng(seed);
  const wanted = drawRarity(tier, rng);
  for (let at = HOARD_RARITIES.indexOf(wanted); at >= 0; at--) {
    const found = drawByRarity(env.pool, HOARD_RARITIES[at], rng);
    if (found === null) continue;
    const ref = randomBaseRef(found, rng);
    return { key, label: "Item", value: itemNameOf(ref, env.pool) ?? found.name, source: sourceLine(tier, HOARD_RARITIES[at]), rollable: true, ref };
  }
  return { key, label: "Item", value: NO_ITEM_TEXT, source: sourceLine(tier, wanted), rollable: true };
}

/** The item count for a tier, seeded. */
export function itemCount(tier: HoardTier, seed: number): number {
  const { sides, plus } = HOARD_RULES[tier].items;
  return dice(createRng(partSeed(seed, "count")), sides) + plus;
}

/** The whole hoard from one seed: the coins, then one row per item (`item1`, `item2`...). */
export function rollHoard(env: HoardEnv, tier: HoardTier, seed: number): RolledPart[] {
  const count = itemCount(tier, seed);
  return [
    coinsPart(env, tier, partSeed(seed, "coins")),
    ...Array.from({ length: count }, (_, i) => itemPart(env, tier, `item${i + 1}`, partSeed(seed, `item${i + 1}`))),
  ];
}

/** A fresh value for one part from a seed; a part that is not the hoard's is returned as it is. */
export function rerollHoardPart(env: HoardEnv, tier: HoardTier, key: string, seed: number, parts: readonly RolledPart[]): RolledPart {
  const current = parts.find((p) => p.key === key);
  if (key === "coins") return coinsPart(env, tier, seed);
  if (/^item\d+$/.test(key)) return itemPart(env, tier, key, seed);
  return current ?? { key, label: key, value: "", source: null, rollable: false };
}

/** What the parts, as they stand, hold: the coins (a typed-over row is read as a price) and the items. */
export type HoardContents =
  | { ok: true; coins: Coins; items: { ref: string | null; name: string }[] }
  | { ok: false; error: string };

/**
 * Reads the parts the DM is looking at. An item keeps its reference only while its text is still what was rolled: a row typed
 * over is the DM's own word and goes in by name, with no item behind it. A "nothing to draw" row is left out.
 */
export function readHoard(parts: readonly RolledPart[], env: HoardEnv): HoardContents {
  const coinText = parts.find((p) => p.key === "coins")?.value.trim() ?? "";
  const coins = coinText === "" ? {} : parsePrice(coinText, env.currency);
  if (coins === null) return { ok: false, error: `"${coinText}" could not be read as coins. Write it like "120 gp 5 sp".` };
  const items = parts
    .filter((p) => p.key.startsWith("item"))
    .flatMap((p) => {
      const name = p.value.trim();
      if (name === "" || name === NO_ITEM_TEXT) return [];
      const linked = p.ref !== undefined && itemNameOf(p.ref, env.pool) === name;
      return [{ ref: linked ? (p.ref ?? null) : null, name }];
    });
  return { ok: true, coins, items };
}

/**
 * The `loot_placements` rows that hold a hoard at a place, all built and checked before any is written. An item row must
 * point at an item (`quest_beat_loot_item_shape`: exactly one of `item_id` / `library_item_id`; the table has no row for
 * an item that is only a name), so an item the DM typed over is refused up front, naming it, instead of failing the
 * write after the coins and earlier items were saved.
 */
export function hoardPlacementRows(
  hoard: Extract<HoardContents, { ok: true }>,
  home: { campaignId: string; placeId: string; placeName: string },
): { ok: true; rows: LootPlacementInsert[] } | { ok: false; error: string } {
  const typed = hoard.items.find((item) => item.ref === null);
  if (typed) return { ok: false, error: `${typed.name} is text you typed, not an item: pick an item with the die or remove it before putting the hoard in ${home.placeName}.` };
  const base = { beat_id: null, quest_id: null, location_id: home.placeId, campaign_id: home.campaignId, source_type: "prepared" as const, source_id: null };
  const rows: LootPlacementInsert[] = [];
  if (hasCoins(hoard.coins)) rows.push({ ...base, kind: "currency", item_id: null, library_item_id: null, quantity: 1, label: "Hoard", payload: { coins: hoard.coins }, sort_order: rows.length });
  for (const item of hoard.items) rows.push({ ...base, kind: "item", ...itemRefColumns(item.ref), quantity: 1, label: "", payload: {}, sort_order: rows.length });
  return { ok: true, rows };
}
