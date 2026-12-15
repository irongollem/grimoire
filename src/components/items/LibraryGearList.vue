<template>
  <ul v-if="items.length" class="flex flex-col gap-1.5">
    <li v-for="(item, i) in items" :key="`${item.library_item_id}:${i}`" class="flex min-w-0 items-center gap-2 text-body">
      <AppInput
        v-if="editable"
        :model-value="item.quantity ?? 1"
        type="number"
        min="1"
        step="1"
        size="body-xs"
        tone="card"
        align="right"
        class="w-16 shrink-0"
        :aria-label="`Quantity of ${nameOf(item)}`"
        @update:model-value="setQuantity(i, Number($event))"
        @change="restoreQuantity(i, $event)"
      />
      <span v-else-if="(item.quantity ?? 1) > 1">{{ item.quantity }} ×</span>
      <span class="min-w-0 flex-1">{{ nameOf(item) }}</span>
      <AppButton
        v-if="editable"
        variant="ghost"
        tone="danger"
        size="icon-sm"
        :icon="IconClose"
        :aria-label="`Remove ${nameOf(item)}`"
        @click="emit('update:items', counted().filter((_, index) => index !== i))"
      />
    </li>
  </ul>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { useItemsByIds } from "@/composables/items/useItemsByIds";
import { IconClose } from "@/lib/icons";
import type { BundleItemEntry } from "@/types/item.types";

const { items, editable = false } = defineProps<{ items: BundleItemEntry[]; editable?: boolean }>();
const emit = defineEmits<{ "update:items": [items: Required<BundleItemEntry>[]] }>();
// A stored reference still has a name after its book has been disabled.
const { data: rows, isLoading } = useItemsByIds(() => items.map((item) => item.library_item_id));
const nameOf = (item: BundleItemEntry) => rows.value.get(item.library_item_id)?.name ?? (isLoading.value ? "…" : "Unavailable item");
const counted = () => items.map((item) => ({ ...item, quantity: item.quantity ?? 1 }));

const validQuantity = (n: number) => Number.isSafeInteger(n) && n > 0;

function setQuantity(index: number, quantity: number) {
  if (!validQuantity(quantity)) return;
  const next = counted();
  next[index].quantity = quantity;
  emit("update:items", next);
}

// A cleared field can stay empty while typing. On commit show the quantity that will actually be granted.
function restoreQuantity(index: number, event: Event) {
  const field = event.target as HTMLInputElement;
  if (!validQuantity(field.valueAsNumber)) {
    field.value = String(items[index].quantity ?? 1);
  }
}
</script>
