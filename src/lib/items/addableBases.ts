import { itemRefOn } from "@/lib/itemRef";
import type { ItemIndexEntry } from "@/types/item.types";

/**
 * What of an entry a list that holds each reference once (a shop, a species' yields) can still take (#1359). It holds whole
 * references, so the same entry on a second base is a second line: an entry with bases can be added while any of its bases is
 * free, and only those are offered. An entry without bases is added once. Null when nothing is left to add.
 */
export function addableOn(entry: ItemIndexEntry, stocked: ReadonlySet<string>): ItemIndexEntry | null {
  const bases = entry.bases;
  if (bases === undefined || bases === null || bases.items.length === 0) return stocked.has(entry.id) ? null : entry;
  const free = bases.items.filter((b) => !stocked.has(itemRefOn(entry.id, b.item)));
  return free.length === 0 ? null : { ...entry, bases: { ...bases, items: free } };
}
