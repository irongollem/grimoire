/**
 * Drawing one item of a rarity from a pool (#1449): the "random" entry of a loot table and a hoard's rolled treasure draw
 * the same way, so the rule lives once. Pure over (pool, rarity, rng): a seeded `rng` gives the same item every time.
 */
import { splitItemRef } from "@/lib/itemRef";
import type { Item } from "@/types/item.types";

/** What a draw reads from an item. */
type DrawableItem = Pick<Item, "id" | "rarity" | "item_type">;

/**
 * The matching items of `pool`, entries only (a composed item `entry@base` in the pool is the same entry again): the
 * rarity, and the type when one is asked for.
 */
function matchingByRarity<T extends DrawableItem>(pool: Iterable<T>, rarity: string | null | undefined, itemType?: string | null): T[] {
  return [...pool].filter((it) => splitItemRef(it.id).baseId === null && it.rarity === rarity && (!itemType || it.item_type === itemType));
}

/** One item of the rarity (and type, when given) drawn with `rng`; null when the pool holds none. */
export function drawByRarity<T extends DrawableItem>(pool: Iterable<T>, rarity: string | null | undefined, rng: () => number, itemType?: string | null): T | null {
  const matching = matchingByRarity(pool, rarity, itemType);
  return matching.length === 0 ? null : matching[Math.floor(rng() * matching.length)];
}
