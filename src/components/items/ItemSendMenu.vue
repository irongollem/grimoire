<template>
  <!--
    The vault's "Give to…" (#1437 t7). It is not "Send to…" (#895): this puts the *item* in front of the table,
    while `EntitySendMenu` sends the *record* elsewhere (Scriptorium, another campaign).
  -->
  <GiveToMenu :item="descriptor" :blocked="!handed">
    <template #extra>
      <!-- An entry that comes on bases is handed out on one of them (#1359) -->
      <BasePicker v-if="needsBase" v-model="chosen" :entry-id="entryId" :bases="bases" />
      <div class="flex items-center justify-between gap-2">
        <span class="text-caption text-muted-foreground">Quality</span>
        <AppSelect
          v-model="quality"
          tone="default"
          size="caption"
          weight="normal"
          class="pointer-coarse:min-h-11"
          aria-label="Quality to hand out"
        >
          <option v-for="q in ITEM_QUALITIES" :key="q" :value="q">{{ QUALITY_LABELS[q] }}</option>
        </AppSelect>
      </div>
    </template>
  </GiveToMenu>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import BasePicker from "@/components/items/BasePicker.vue";
import GiveToMenu from "@/components/items/GiveToMenu.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { ITEM_QUALITIES, QUALITY_LABELS } from "@/lib/items/quality";
import type { ItemQuality } from "@/types/inventory.types";
import type { GiveItemDescriptor } from "@/composables/campaign/useGiveLoot";
import { useBaseChoice } from "@/composables/items/useBaseChoice";
import { useItemsByIds } from "@/composables/items/useItemsByIds";
import type { Item } from "@/types/item.types";

const props = defineProps<{ item: Item }>();

// The item as it is handed out: an entry with bases only on the base chosen here (#1359), read composed.
const { entryId, bases, needsBase, reference, chosen } = useBaseChoice(
  () => props.item.id,
  () => [props.item],
);
const { data: composed } = useItemsByIds(() => (needsBase.value ? [reference.value] : []));
const handed = computed<Item | null>(() => {
  if (!needsBase.value) return props.item;
  return reference.value === null ? null : (composed.value.get(reference.value) ?? null);
});

const quality = ref<ItemQuality>("standard");

// Until a base is chosen the menu is blocked, so the entry only stands in for the panel's counts.
const descriptor = computed<GiveItemDescriptor>(() => {
  const item = handed.value ?? props.item;
  return {
    name: item.name,
    itemRef: item.id,
    rarity: item.rarity,
    quality: quality.value,
    imageUrl: item.image_url,
    description: item.description,
    mundaneImageUrl: item.mundane_image_url,
    mundaneDescription: item.mundane_description,
    isContainer: item.tags?.includes("container") ?? false,
    quantity: 1,
  };
});
</script>
