<template>
  <div class="flex flex-col gap-2" data-testid="species-yields">
    <ul v-if="mine.length > 0" class="m-0 flex list-none flex-col gap-1 p-0">
      <li v-for="y in mine" :key="y.id" class="flex min-w-0 items-baseline gap-2" data-testid="species-yield">
        <span class="min-w-0 text-body">{{ nameOf(y) }}</span>
        <span v-if="y.note" class="min-w-0 text-caption italic text-muted-foreground">{{ y.note }}</span>
        <AppButton class="ml-auto" variant="ghost" size="icon-sm" :icon="IconClose" :aria-label="`Remove ${nameOf(y)}`" data-testid="remove-yield" @click="removeYield(y.id)" />
      </li>
    </ul>
    <p v-else class="m-0 text-caption text-muted-foreground">Nothing yet. What a hunter, a gatherer or a cook gets from this species.</p>
    <div class="flex flex-wrap items-center gap-2">
      <EntityCombobox v-model="pick" :options="options" placeholder="Add an item…" @open="itemsWanted = true" />
      <BasePicker v-if="needsBase" v-model="chosen" :entry-id="entryId" :bases="bases" class="basis-full" />
      <AppInput v-model="note" tone="filled" size="sm" class="min-w-[min(100%,10rem)] flex-1" maxlength="120" placeholder="A note, if any" aria-label="A note on what it yields" />
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * What a species yields (#1283): items from the campaign's own and the enabled books' items, each with an optional note
 * given when it is added. The item index is read when the picker is first opened. A species yields an item once.
 */
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import BasePicker from "@/components/items/BasePicker.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import { useSpeciesEditing } from "@/composables/canon/useCampaignSpecies";
import { useBaseChoice } from "@/composables/items/useBaseChoice";
import { useItemIndex } from "@/composables/items/useItemIndex";
import { useItemsByIds } from "@/composables/items/useItemsByIds";
import { addableOn } from "@/lib/items/addableBases";
import { inventoryItemRef, itemRefColumns } from "@/lib/itemRef";
import type { Species, SpeciesYield } from "@/lib/canon/ecologyTypes";
import { IconClose } from "@/lib/icons";

const { species } = defineProps<{ species: Species }>();
const { yields, addYield, removeYield } = useSpeciesEditing();

const mine = computed(() => yields.value.filter((y) => y.speciesId === species.id).sort((a, b) => a.sortOrder - b.sortOrder));

// Read at once: the rows name their items, so the index is wanted as soon as there is a row to name.
const itemsWanted = ref(false);
const { data: index } = useItemIndex(() => ({ enabled: itemsWanted.value || mine.value.length > 0 }));
// A yield is a whole reference (#1359): an item on a base is named by the composed item.
const refOf = (y: SpeciesYield): string | null =>
  inventoryItemRef({ item_id: y.itemId, library_item_id: y.libraryItemId, base_library_item_id: y.baseLibraryItemId });
const { data: held } = useItemsByIds(() => mine.value.map(refOf));
// An item the index does not hold (gone, or not this reader's) is named "???", as an unreadable mention is.
const nameOf = (y: SpeciesYield): string => {
  const ref = refOf(y);
  const name = ref === null ? undefined : held.value.get(ref)?.name;
  return name === undefined ? "???" : name;
};

const options = computed(() => {
  const taken = new Set(mine.value.flatMap((y) => { const ref = refOf(y); return ref === null ? [] : [ref]; }));
  return (index.value ?? []).flatMap((i) => { const left = addableOn(i, taken); return left === null ? [] : [left]; });
});

// An add-picker: it adds the item and empties itself, so it is local state, not a list filter.
const pick = ref("");
const note = ref("");
// An entry with bases is added once a base is chosen: the choice, not the pick, adds it (#1359).
const { entryId, bases, needsBase, reference, chosen } = useBaseChoice(pick, options);
watch(reference, async (ref) => {
  if (ref === null) return;
  pick.value = "";
  const trimmed = note.value.trim();
  const columns = itemRefColumns(ref);
  const made = await addYield(species.id, {
    itemId: columns.item_id,
    libraryItemId: columns.library_item_id,
    baseLibraryItemId: columns.base_library_item_id,
    note: trimmed === "" ? null : trimmed,
  });
  if (made !== null) note.value = "";
});
</script>
