import { itemRefOn } from "../../lib/itemRef.ts";
import type { Item } from "../../types/item.types.ts";
import { hasBases, heldNames } from "./heldItem.ts";
import { randomBaseRef } from "./randomBase.ts";

/**
 * An item as someone names it in words (an AI's answer, an imported page): "Vicious Battleaxe" is the entry Vicious Weapon on a
 * battleaxe (#1359). Only for text that came without a reference; a stored item is never looked up by its name.
 */

type Named = Pick<Item, "id" | "name" | "bases">;
type BaseName = (baseId: string) => string | undefined;

const plain = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Whether the words are one of the names an entry goes by on a base. */
function isHeldName(words: string, entry: Named, baseName: BaseName): boolean {
  return hasBases(entry) && heldNames(entry, baseName).split("\n").some((name) => plain(name) === words);
}

/** The row those words name: its own name first, else the entry that is called so on one of its bases. */
export function findNamed<T extends Named>(pool: readonly T[], name: string): T | undefined {
  const exact = name.trim().toLowerCase();
  const own = pool.find((row) => row.name.trim().toLowerCase() === exact);
  if (own !== undefined) return own;
  const nameOf = new Map(pool.map((row) => [row.id, row.name]));
  const words = plain(name);
  return pool.find((row) => isHeldName(words, row, (id) => nameOf.get(id)));
}

/** The base of the entry that those words name: the one it is called so on, else the longest base name among the words; none when they name none. */
export function baseNamed(entry: Pick<Item, "name" | "bases">, name: string, baseName: BaseName): string | null {
  if (!hasBases(entry) || entry.bases === undefined || entry.bases === null) return null;
  const words = ` ${plain(name)} `;
  let best: { item: string; length: number } | null = null;
  for (const { item } of entry.bases.items) {
    const own = baseName(item);
    if (own === undefined) continue;
    // "Crossbow, hand" is written "hand crossbow", and "Plate Armor" "plate".
    for (const said of new Set([plain(own), plain(own.replace(/^([^,]+), (.+)$/, "$2 $1")), plain(own.replace(/ armor$/i, ""))])) {
      if (said !== "" && words.includes(` ${said} `) && (best === null || said.length > best.length)) best = { item, length: said.length };
    }
  }
  return best === null ? null : best.item;
}

/** The reference to a row named in words: on the base they name, else (no one chose one) on a random one. */
export function refNamed(entry: Named, name: string, baseName: BaseName, rng: () => number = Math.random): string {
  const base = baseNamed(entry, name, baseName);
  return base === null ? randomBaseRef(entry, rng) : itemRefOn(entry.id, base);
}
