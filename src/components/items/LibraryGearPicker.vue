<template>
  <LibraryGearList v-model:items="items" editable />
  <EntityCombobox v-model="picked" :options="options" placeholder="Add an item…" @open="opened = true" />
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import LibraryGearList from "./LibraryGearList.vue";
import { useLibraryItemIndex } from "@/composables/items/useItemIndex";
import { hasBases } from "@/rules/items/heldItem";
import type { BundleItemEntry } from "@/types/item.types";

const items = defineModel<Required<BundleItemEntry>[]>({ required: true });
const { excludePacks = false } = defineProps<{ excludePacks?: boolean }>();
const picked = ref("");
const opened = ref(false);
const { data: index } = useLibraryItemIndex(() => ({ enabled: opened.value }));
const options = computed(() => {
  const included = new Set(items.value.map((item) => item.library_item_id));
  // These grants have a single shared id. A private item or a choice of base cannot travel with it.
  return (index.value ?? []).filter((item) => !included.has(item.id)
    && !hasBases(item) && item.item_type !== "service" && !(excludePacks && item.item_type === "pack"));
});

watch(picked, (id) => {
  if (!id) return;
  items.value = [...items.value, { library_item_id: id, quantity: 1 }];
  picked.value = "";
});
</script>
