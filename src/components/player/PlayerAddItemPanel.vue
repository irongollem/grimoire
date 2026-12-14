<template>
  <form
    class="rounded-lg border border-border bg-card p-4"
    @submit.prevent="submit"
  >
    <p class="text-label-lg font-semibold text-muted-foreground mb-3">
      Add Item to Backpack
    </p>
    <div class="flex items-center gap-2">
      <EntityCombobox v-model="newItemSelectedId" :options="allItems" placeholder="Search vault…">
        <template #option="{ opt }">
          <span class="flex w-full items-baseline gap-2">
            <span class="truncate">{{ opt.name }}</span>
            <span class="text-caption-sm text-muted-foreground shrink-0">{{ ITEM_RARITY_LABELS[opt.rarity] }}</span>
          </span>
        </template>
        <template #footer="{ query, close }">
          <AppButton
            v-if="query"
            variant="menu"
            size="body"
            block
            :label="`Add “${query}” by name`"
            @mousedown.prevent
            @click="addByName(query, close)"
          />
        </template>
      </EntityCombobox>
      <AppInput
        v-model.number="newItemQty"
        type="number"
        tone="muted"
        size="sm"
        align="center"
        :block="false"
        class="w-14"
        min="1"
      />
      <AppButton
        type="submit"
        variant="primary"
        size="sm"
        label="Add"
        :loading="adding"
        :disabled="!reference || adding"
      />
    </div>
    <BasePicker v-if="needsBase" v-model="chosen" :entry-id="entryId" :bases="bases" class="mt-3" />
  </form>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { useBaseChoice } from "@/composables/items/useBaseChoice";
import { useHeldName } from "@/composables/items/useHeldName";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import BasePicker from "@/components/items/BasePicker.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import { ITEM_RARITY_LABELS } from "@/types/item.types";
import type { ItemIndexEntry } from "@/types/item.types";

const { allItems, add } = defineProps<{
  /** Slim picker rows; the full item is read once one is chosen. */
  allItems: ItemIndexEntry[];
  /** Adds the item; rejects (after telling the player why) when nothing was added. */
  add: (selectedId: string, name: string, qty: number) => Promise<void>;
}>();

const newItemQty = ref(1);
const newItemSelectedId = ref("");
const adding = ref(false);
// An entry with bases is added on one of them (#1359): the whole reference goes where the id went.
const { entryId, bases, needsBase, reference, chosen } = useBaseChoice(newItemSelectedId, () => allItems);
const heldName = useHeldName(reference);

// Clamp to a positive integer — a cleared field submits "" (silent insert
// failure) and 0 / -3 create bad inventory rows.
const quantity = () => Math.max(1, Math.floor(Number(newItemQty.value) || 1));

/** The form is cleared only once the item is in: a failed add keeps the choice for another try. */
async function attempt(selectedId: string, name: string): Promise<boolean> {
  adding.value = true;
  try {
    await add(selectedId, name, quantity());
  } catch {
    return false; // the add already told the player what went wrong
  } finally {
    adding.value = false;
  }
  newItemSelectedId.value = "";
  newItemQty.value = 1;
  return true;
}

async function submit() {
  const picked = allItems.find((it) => it.id === entryId.value);
  if (!picked || reference.value === null) return;
  await attempt(reference.value, heldName.value ?? picked.name);
}

async function addByName(name: string, close: () => void) {
  if (await attempt("", name)) close();
}
</script>
