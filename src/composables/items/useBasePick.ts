import { computed, ref } from "vue";
import { hasBases } from "@/rules/items/heldItem";
import type { ItemIndexEntry } from "@/types/item.types";

/**
 * A list of entries where one click adds (a shop's search, a recipe's item search, #1359): an entry without bases is added at
 * once, one with bases waits in `pending` for the base to be chosen in a BasePicker (bind `chosen` as its model), and the add
 * receives the whole reference either way.
 */
export function useBasePick(add: (reference: string) => void) {
  const pending = ref<ItemIndexEntry | null>(null);
  function pick(entry: ItemIndexEntry) {
    if (hasBases(entry)) {
      pending.value = entry;
      return;
    }
    add(entry.id);
  }
  const chosen = computed({
    get: () => "",
    set: (reference: string) => {
      if (reference === "") return;
      pending.value = null;
      add(reference);
    },
  });
  return { pending, pick, chosen };
}
