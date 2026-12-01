import { isUuid } from "./library/contentIdentity.ts";

/**
 * A `party_inventory` row points at its catalogue entry through one of two
 * columns, and this module is the only place that should care which.
 *
 * `item_id` is a uuid FK to `items(id)` — the owner's own vault row. It was the
 * only option until #815, because it predates the shared library entirely.
 * `library_items.id` is text, so a player picking anything from the shared
 * catalogue produced `invalid input syntax for type uuid` on the insert: the
 * whole library was selectable and none of it addable.
 *
 * `library_item_id` is the second reference, added by migration
 * 20260905092259. Referencing shared content beats copying it — the copy is
 * what picking used to do (only the Customize action still clones), and 673
 * such rows on a single long-standing account are exactly the per-account duplication the shared library exists to
 * remove.
 *
 * A database check constraint allows at most one of the two. Both null is
 * legal and common: a row can be free text with no catalogue entry behind it
 * at all, which is how improvised loot ("a bloodied ledger") is recorded.
 *
 * An entry may come on several bases ("Flame Tongue" on a longsword, a
 * greatsword ...; #1359). A row that holds one says which in
 * `base_library_item_id`, and the reference to it is one string, `entry@base`
 * (`srd_flame_tongue@srd_longsword`), so whatever passes an item around passes
 * its base with it. Only this module builds or splits that string. The
 * composed item is `heldItem` (rules/items/heldItem.ts), under that string as its id.
 */

/** The reference columns as stored on a row that holds an item. */
export interface ItemRefColumns {
  item_id: string | null;
  library_item_id: string | null;
  /** The library item an entry with bases is made from, when one is chosen. */
  base_library_item_id: string | null;
}

/** No uuid and no library id holds this, so it can only be the seam between an entry and its base. */
const BASE_SEAM = "@";

/** The reference to an entry on a base (null: an entry with none). */
export function itemRefOn(entryId: string, baseId: string | null | undefined): string {
  // A row read before the column existed (a cached copy, an old chat message) has no base at all, which is no base.
  return baseId === null || baseId === undefined ? entryId : `${entryId}${BASE_SEAM}${baseId}`;
}

/** A reference as its entry and its base: what a query by id, a link or an edit needs of it. */
export function splitItemRef(ref: string): { entryId: string; baseId: string | null } {
  const seam = ref.indexOf(BASE_SEAM);
  return seam === -1 ? { entryId: ref, baseId: null } : { entryId: ref.slice(0, seam), baseId: ref.slice(seam + 1) };
}

/** The entry a reference (or a held item's id) is about, for a link, an edit or a lookup of the entry itself. */
export function entryIdOf(ref: string): string {
  return splitItemRef(ref).entryId;
}

/**
 * The id to look up in the merged item list (`useItemIndex` / `useStoredItemRefs`
 * return vault rows keyed by uuid and library rows keyed by text in one array,
 * so a single `find` resolves either once handed the right id).
 *
 * Returns `null` for a row with no catalogue entry — callers must handle that
 * rather than substituting a placeholder id.
 */
export function inventoryItemRef(row: ItemRefColumns): string | null {
  const entryId = row.item_id ?? row.library_item_id;
  return entryId === null ? null : itemRefOn(entryId, row.base_library_item_id);
}

/**
 * Split a picked reference into the columns it belongs in, for writes.
 *
 * The shape of the id is the only signal available at the picker — a uuid is a
 * vault row, anything else is library content — which is why `isUuid` decides
 * rather than a flag threaded down from the UI.
 */
export function itemRefColumns(pickedId: string | null | undefined): ItemRefColumns {
  if (!pickedId) return { item_id: null, library_item_id: null, base_library_item_id: null };
  const { entryId, baseId } = splitItemRef(pickedId);
  return isUuid(entryId)
    ? { item_id: entryId, library_item_id: null, base_library_item_id: baseId }
    : { item_id: null, library_item_id: entryId, base_library_item_id: baseId };
}

/** Ids of the items that are written documents (the feather badge), for a parent to hand its rows. */
export function contentItemIds(items: readonly { id: string; content: string | null }[]): Set<string> {
  return new Set(items.filter((it) => it.content != null).map((it) => it.id));
}

/** Ids of the items that can hold other things (a bag, a chest, a pack), for the
 *  "Use as a container" switch on a row that is not one at the moment. */
export function holderItemIds(
  items: readonly { id: string; tags: readonly string[]; bundle_items?: readonly unknown[] | null }[],
): Set<string> {
  return new Set(
    items.filter((it) => it.tags.includes("container") || (it.bundle_items?.length ?? 0) > 0).map((it) => it.id),
  );
}

/** True when two rows reference the same item, base included: stack matching. A Flame Tongue longsword is not a Flame Tongue greatsword. */
export function sameItemRef(a: ItemRefColumns, b: ItemRefColumns): boolean {
  const left = inventoryItemRef(a);
  const right = inventoryItemRef(b);
  return left !== null && left === right;
}
