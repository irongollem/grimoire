<template>
  <span v-if="bases" class="inline-flex flex-col gap-1.5">
    <AppButton variant="ghost" size="inline-xs" class="self-start italic" :label="open ? 'keep' : 'change'" @click="open = !open" />
    <BasePicker
      v-if="open"
      :model-value="reference"
      :entry-id="entryIdOf(reference)"
      :bases="bases"
      legend="Change what it is made of"
      @update:model-value="onPick"
    />
  </span>
</template>

<script setup lang="ts">
/**
 * "change" beside a rolled item that comes on bases (#1359): a roll picks a random base, and the DM can pick another before
 * the chest is sent. Emits the reference it had and the one chosen, for the parent to rewrite its rolled entries
 * (`rebaseRolled`). Renders nothing for an item without bases.
 */
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import BasePicker from "@/components/items/BasePicker.vue";
import { useItemIndex } from "@/composables/items/useItemIndex";
import { entryIdOf } from "@/lib/itemRef";

const { reference } = defineProps<{ reference: string }>();
const emit = defineEmits<{ change: [from: string, to: string] }>();

const { data: index } = useItemIndex();
const bases = computed(() => {
  const found = index.value?.find((i) => i.id === entryIdOf(reference))?.bases;
  return found === undefined || found === null || found.items.length === 0 ? null : found;
});
const open = ref(false);

function onPick(to: string) {
  if (to !== reference) emit("change", reference, to);
  open.value = false;
}
</script>
