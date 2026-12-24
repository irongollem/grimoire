<template>
  <AppInput
    v-if="selected"
    ref="textEl"
    :model-value="selected.text"
    aria-label="Label text"
    placeholder="Name of the street or river…"
    maxlength="48"
    size="body-xs"
    class="w-48"
    @update:model-value="emit('edit', { text: String($event) })"
    @change="emit('commit')"
  />
  <label class="flex items-center gap-1.5">
    <span class="text-label text-muted-foreground">Letter size</span>
    <AppRange
      :model-value="shownSize"
      :min="0.2"
      :max="1"
      :step="0.05"
      size="sm"
      class="w-24"
      aria-label="Letter size, in squares"
      @update:model-value="emit('edit', { size: $event })"
      @commit="emit('commit')"
    />
    <span class="text-caption-sm text-muted-foreground">{{ shownSize }} sq</span>
  </label>
  <div class="flex basis-full flex-col gap-0.5">
    <AppCheckbox
      :model-value="selected ? selected.players === true : players"
      label="Players see this"
      size="sm"
      @update:model-value="setPlayers"
    />
    <span class="text-caption-sm text-muted-foreground">Players see the change after you publish again.</span>
  </div>
  <AppButton
    v-if="selected"
    variant="destructive"
    size="xs"
    :icon="IconDelete"
    label="Delete"
    tooltip="Delete the selected label (Delete)"
    @click="emit('delete')"
  />
  <span class="text-caption-sm text-muted-foreground">{{ hint }}</span>
</template>

<script setup lang="ts">
// The Label tool's options for a name lettered along a line (#1465): the picked name's text, size and audience, or
// what the next one will be made with.
import { computed, useTemplateRef, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppRange from "@/components/common/controls/AppRange.vue";
import type { AppInputHandle } from "@/components/common/controls/fieldVariants";
import type { LineLabelPatch } from "@/cartographer/composables/useLineLabelTool";
import type { LineLabel } from "@/types/dungeonMap.types";
import { IconDelete } from "@/lib/icons";

const { selected, size, players, drawing } = defineProps<{
  selected: LineLabel | null;
  size: number;
  players: boolean;
  /** A run has points down that are not yet a label. */
  drawing: boolean;
}>();

const emit = defineEmits<{ edit: [patch: LineLabelPatch]; commit: []; delete: [] }>();

const shownSize = computed(() => selected?.size ?? size);

const hint = computed(() => {
  if (drawing) return "Click to add points. Enter or a double-click ends the line, Esc drops it.";
  if (selected) return "Drag a point to bend the line. Esc lets go.";
  return "Click point to point along what you are naming. Click a name to change it.";
});

function setPlayers(on: boolean): void {
  emit("edit", { players: on });
  emit("commit");
}

// A new name has no words yet, so the field takes the keyboard. After a tick of the event loop: the click that made
// the label would otherwise take the focus back.
const textEl = useTemplateRef<AppInputHandle>("textEl");
watch(
  () => selected !== null && selected.text === "",
  (unnamed) => {
    if (unnamed) setTimeout(() => textEl.value?.focus(), 0);
  },
  { immediate: true },
);
</script>
