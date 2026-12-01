import { computed, ref, toValue, watch } from "vue";
import type { MaybeRefOrGetter } from "vue";
import { entryIdOf, itemRefOn, splitItemRef } from "@/lib/itemRef";
import type { ItemBases } from "@/types/itemRules.types";

/**
 * The second step of picking an item (#1359): an entry with bases is only added with one of them chosen. Every add picker holds
 * its picked entry and asks this what it still needs; `reference` is the whole reference to add, and null while the pick is
 * missing or incomplete, so the add button disables on it. The chosen base is forgotten when another entry is picked.
 */
export function useBaseChoice(
  pickedId: MaybeRefOrGetter<string>,
  entries: MaybeRefOrGetter<readonly { id: string; bases?: ItemBases | null }[] | undefined>,
  /** Open: no base is a valid choice, the entry on any of them (a recipe ingredient). */
  open = false,
) {
  const baseId = ref<string | null>(null);
  const entryId = computed(() => entryIdOf(toValue(pickedId)));
  watch(entryId, () => {
    baseId.value = null;
  });
  const bases = computed<ItemBases | null>(() => {
    const found = toValue(entries)?.find((e) => e.id === entryId.value)?.bases;
    return found === undefined || found === null || found.items.length === 0 ? null : found;
  });
  const needsBase = computed(() => bases.value !== null && !open);
  const reference = computed<string | null>(() => {
    if (entryId.value === "") return null;
    if (bases.value === null) return entryId.value;
    if (baseId.value === null) return open ? entryId.value : null;
    return itemRefOn(entryId.value, baseId.value);
  });
  /** The BasePicker's v-model: the whole reference once chosen, "" before. */
  const chosen = computed<string>({
    get: () => reference.value ?? "",
    set: (ref) => {
      baseId.value = ref === "" ? null : splitItemRef(ref).baseId;
    },
  });
  return { entryId, bases, needsBase, reference, chosen, baseId };
}
