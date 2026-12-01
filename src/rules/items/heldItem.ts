import { itemRefOn, splitItemRef } from "../../lib/itemRef.ts";
import type { Item } from "../../types/item.types.ts";
import type { ItemBase } from "../../types/itemRules.types.ts";
import { heldPrice } from "./magicItemPrice.ts";

/**
 * An entry on one of its bases, as the item someone holds (#1359): a Flame Tongue on a longsword. The base gives what the thing
 * is (weight, damage, properties, mastery, range, armour, subtype), the entry what the magic is (rarity, attunement, effects,
 * charges, curse, words), the list the picture. Every reader of a held item gets it from here, through the reference its row
 * stores. Pure and edge-importable; nothing is copied into a row.
 */

/** What `bases.name` puts the base's name in for. */
const BASE_PLACEHOLDER = "{base}";

/** What an entry is called on a base: its `bases.name` pattern, else "Entry (Base)". */
export function heldName(entry: Pick<Item, "name" | "bases">, base: Pick<Item, "name">): string {
  const pattern = entry.bases?.name;
  return pattern === undefined ? `${entry.name} (${base.name})` : pattern.replaceAll(BASE_PLACEHOLDER, base.name);
}

/** The entry's own listing of that base, or undefined when it does not come on it. */
export function listedBase(entry: Pick<Item, "bases">, baseId: string): ItemBase | undefined {
  return entry.bases?.items.find((b) => b.item === baseId);
}

/** Whether the entry is chosen together with a base. */
export function hasBases(entry: Pick<Item, "bases">): boolean {
  return entry.bases !== undefined && entry.bases !== null && entry.bases.items.length > 0;
}

/**
 * The item held: `id` is the reference (`entry@base`). A base the entry no longer lists still composes (a stored item must keep
 * resolving when its entry is edited), without a picture of its own.
 */
export function heldItem(entry: Item, base: Item): Item {
  const listed = listedBase(entry, base.id);
  return {
    ...entry,
    id: itemRefOn(entry.id, base.id),
    name: heldName(entry, base),
    item_type: base.item_type,
    subtype: base.name,
    weight: base.weight,
    cost: heldPrice(entry, base),
    damage_rolls: base.damage_rolls,
    armor: base.armor,
    properties: base.properties,
    mastery: base.mastery,
    weapon_range: base.weapon_range,
    versatile_damage: base.versatile_damage,
    tags: [...new Set([...entry.tags, ...base.tags])],
    // Not yet identified, it looks like what it is made from.
    mundane_image_url: entry.mundane_image_url ?? base.image_url,
    mundane_image_focal_point: entry.mundane_image_url === null ? base.image_focal_point : entry.mundane_image_focal_point,
    ...(listed?.image_url === undefined ? {} : { image_url: listed.image_url, image_focal_point: listed.focal_point === undefined ? null : listed.focal_point }),
  };
}

/**
 * The items these references name, composed, from the entry and base rows that were read for them. A reference whose entry was not
 * found gives nothing; one whose base was not found gives the bare entry, under the reference, so the row still shows something.
 */
export function composeHeld(refs: readonly string[], rows: ReadonlyMap<string, Item>): Item[] {
  return refs.flatMap((ref): Item[] => {
    const { entryId, baseId } = splitItemRef(ref);
    const entry = rows.get(entryId);
    if (entry === undefined) return [];
    if (baseId === null) return [entry];
    const base = rows.get(baseId);
    return [base === undefined ? { ...entry, id: ref } : heldItem(entry, base)];
  });
}

/** Every row id a set of references needs read: entries and bases, once each. */
export function rowIdsOf(refs: readonly string[]): string[] {
  return [...new Set(refs.flatMap((ref) => { const { entryId, baseId } = splitItemRef(ref); return baseId === null ? [entryId] : [entryId, baseId]; }))];
}
