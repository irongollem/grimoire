import { itemRefOn } from "../../lib/itemRef.ts";
import type { ItemBases } from "../../types/itemRules.types.ts";

/**
 * A reference to an entry on a random one of its bases (#1359): what loot rolled from a table, a quick-fill of a shop, AI-resolved
 * loot, starting equipment and an import use, because no one chose a base there. An entry without bases is its own reference.
 * The DM can change the base afterwards. The generator is injectable so a test can pin the pick.
 */
export function randomBaseRef(
  entry: { id: string; bases?: ItemBases | null },
  rng: () => number = Math.random,
): string {
  const bases = entry.bases;
  if (bases === undefined || bases === null || bases.items.length === 0) return entry.id;
  const at = Math.min(bases.items.length - 1, Math.floor(rng() * bases.items.length));
  return itemRefOn(entry.id, bases.items[at].item);
}
