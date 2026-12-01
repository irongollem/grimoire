import { inventoryItemRef } from "@/lib/itemRef";

/** The reference columns an offer or drop message carries (`item_id`, and since #1359 the library item and its base). */
interface OfferRefFields {
  item_id: string | null;
  library_item_id?: string | null;
  base_library_item_id?: string | null;
}

/**
 * The item an offer names, as one reference (`entry` or `entry@base`), for a lookup, a link or an inventory write.
 * Offers sent before the library half had its own key put a library id in `item_id`, so a message with only that
 * reads as it always did: the id is the reference, whichever table it belongs to.
 */
export function offerItemRef(meta: OfferRefFields): string | null {
  return inventoryItemRef({ item_id: meta.item_id, library_item_id: meta.library_item_id ?? null, base_library_item_id: meta.base_library_item_id ?? null });
}
