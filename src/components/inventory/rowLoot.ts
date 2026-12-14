import { computed, inject, provide, type ComputedRef, type InjectionKey } from "vue";
import { useTableUiStore } from "@/aiTable/public/table";
import type { GiveItemDescriptor } from "@/composables/campaign/useGiveLoot";
import { inventoryItemRef } from "@/lib/itemRef";
import { useAuthStore } from "@/stores/auth";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";

/**
 * A party pack row as the DM's "Give to…" menu takes it (#1437 t7). The row is the source, so the
 * server consumes or moves it itself. Art and text go in both as they truly are and as the table sees
 * them; the menu picks by `isIdentified`, so an unidentified row never shows the true ones in chat.
 */
export function rowGiveDescriptor(row: PartyInventoryItem, item: Item | null | undefined): GiveItemDescriptor {
  return {
    name: row.name,
    itemRef: inventoryItemRef(row),
    rarity: item?.rarity ?? null,
    quality: row.quality,
    imageUrl: item?.image_url ?? null,
    description: item?.description ?? null,
    mundaneImageUrl: item?.mundane_image_url ?? null,
    mundaneDescription: item?.mundane_description ?? null,
    isContainer: row.is_container,
    isIdentified: row.is_identified,
    quantity: row.quantity,
    source: { kind: "party", id: row.id, holderId: row.carried_by },
  };
}

/** What a pack's surface provides to its rows: the descriptor for the DM, null for anyone else. */
export type RowLootLookup = (row: PartyInventoryItem) => GiveItemDescriptor | null;

export const ROW_LOOT: InjectionKey<RowLootLookup> = Symbol("row-loot");

/**
 * Makes every row menu below offer "Give to…" to the DM at their own table. A player, and a DM
 * playing a character, get null and keep "Drop to chat".
 */
export function provideRowLoot(itemOf: (row: PartyInventoryItem) => Item | null | undefined): void {
  const auth = useAuthStore();
  const tableUi = useTableUiStore();
  provide(ROW_LOOT, (row) => (!auth.isDM || tableUi.playingAs ? null : rowGiveDescriptor(row, itemOf(row))));
}

/** The row's loot descriptor; null where this viewer keeps "Drop to chat". */
export function useRowLoot(row: () => PartyInventoryItem): ComputedRef<GiveItemDescriptor | null> {
  const lookup = inject(ROW_LOOT, null);
  return computed(() => lookup?.(row()) ?? null);
}
