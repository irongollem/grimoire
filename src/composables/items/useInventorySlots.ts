import { ref, type Ref, type ComputedRef } from "vue";
import type {
  PartyInventoryItem,
  InventorySlot,
} from "@/types/inventory.types";
import type { Item, ItemIndexEntry } from "@/types/item.types";
import {
  useAddInventoryItem,
  useUpdateInventoryItem,
} from "@/composables/items/usePartyInventory";
import { inventoryItemRef, itemRefColumns } from "@/lib/itemRef";
import { itemFitsSlot, WORN_SLOTS } from "@/lib/inventory/wornSlot";
import { uniqueCatalogueMatch } from "@/lib/items/itemCatalogueNames";

interface UseInventorySlotsOptions {
  equippedItems: ComputedRef<PartyInventoryItem[]>;
  myItems: ComputedRef<PartyInventoryItem[]>;
  allItems: ComputedRef<Item[] | undefined>;
  catalogue: ComputedRef<ItemIndexEntry[] | undefined>;
  selectedInv: Ref<PartyInventoryItem | null>;
}

export function useInventorySlots({
  equippedItems,
  myItems,
  allItems,
  catalogue,
  selectedInv,
}: UseInventorySlotsOptions) {
  const { mutateAsync: addInventoryItem } = useAddInventoryItem();
  const { mutateAsync: updateInventoryItem } = useUpdateInventoryItem();

  const slotModal = ref<InventorySlot | null>(null);

  function vaultItem(inv: PartyInventoryItem): Item | ItemIndexEntry | null {
    const ref = inventoryItemRef(inv);
    if (ref) return allItems.value?.find((it) => it.id === ref) ?? null;
    return uniqueCatalogueMatch(inv.name, catalogue.value ?? []);
  }

  function slotItem(slot: InventorySlot): PartyInventoryItem | null {
    return equippedItems.value.find((i) => i.slot === slot) ?? null;
  }

  function candidatesForSlot(slot: InventorySlot): PartyInventoryItem[] {
    const unequipped = myItems.value.filter((i) => i.location !== "equipped");

    function matches(inv: PartyInventoryItem): boolean {
      const vi = vaultItem(inv);
      // No vault item: nothing is known of its type, so it fits no slot that is decided by type or words.
      if (!vi) return slot !== "body" && slot !== "ring" && !(WORN_SLOTS as readonly string[]).includes(slot);
      return itemFitsSlot(vi, slot);
    }

    return unequipped.filter(matches);
  }

  function slotCanEquip(slot: InventorySlot): boolean {
    return candidatesForSlot(slot).length > 0;
  }

  function openSlot(slot: InventorySlot) {
    // "Other" holds any number of items, so it is never occupied: its row always offers to add one.
    const equipped = slot === "other" ? null : slotItem(slot);
    if (equipped) selectedInv.value = equipped;
    // An empty slot always opens: with nothing to wear, the modal says what goes there.
    else slotModal.value = slot;
  }

  async function unequipSelected() {
    if (!selectedInv.value) return;
    await updateInventoryItem({
      id: selectedInv.value.id,
      update: { location: "backpack", slot: null, is_equipped: false },
    });
    selectedInv.value = null;
  }

  async function equipToSlot(item: PartyInventoryItem, slot: InventorySlot) {
    // Re-check occupancy right before writing — a realtime update could have
    // filled the slot since the modal opened, and two items must not share one.
    if (slot !== "other" && slotItem(slot)) { slotModal.value = null; return; }
    const resolvedItem = vaultItem(item);
    const references = {
      item_id: item.item_id,
      library_item_id: item.library_item_id,
      base_library_item_id: item.base_library_item_id,
    };
    const newlyResolvedReferences = !inventoryItemRef(item) && resolvedItem
      ? itemRefColumns(resolvedItem.id)
      : {};
    if (item.quantity > 1) {
      // Split one off the stack. Two writes, so guard atomicity: if inserting the
      // equipped copy fails, restore the decremented quantity (best-effort rollback)
      // instead of leaving the item partially lost, as the old Promise.all could.
      await updateInventoryItem({
        id: item.id,
        update: { quantity: item.quantity - 1, ...newlyResolvedReferences },
      });
      try {
        await addInventoryItem({
          // Equipping splits one off the stack — the new row must keep whichever
          // reference the original had, not just the vault one.
          ...references,
          ...newlyResolvedReferences,
          name: item.name,
          quantity: 1,
          carried_by: item.carried_by,
          location: "equipped",
          slot,
          is_container: false,
          container_id: null,
          is_attuned: false,
          is_equipped: true,
          notes: item.notes,
          quality: item.quality,
          is_identified: item.is_identified,
        });
      } catch (e) {
        await updateInventoryItem({
          id: item.id,
          update: {
            quantity: item.quantity,
            ...(Object.keys(newlyResolvedReferences).length > 0 ? references : {}),
          },
        });
        throw e;
      }
    } else {
      await updateInventoryItem({
        id: item.id,
        update: { location: "equipped", slot, is_equipped: true, ...newlyResolvedReferences },
      });
    }
    slotModal.value = null;
  }

  async function unequipSlot(slot: InventorySlot) {
    const item = slotItem(slot);
    if (!item) return;
    await updateInventoryItem({
      id: item.id,
      update: { location: "backpack", slot: null, is_equipped: false },
    });
    slotModal.value = null;
  }

  return {
    slotModal,
    slotItem,
    candidatesForSlot,
    slotCanEquip,
    openSlot,
    unequipSelected,
    equipToSlot,
    unequipSlot,
  };
}
