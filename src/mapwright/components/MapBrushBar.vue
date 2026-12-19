<template>
  <div class="flex flex-col gap-2">
    <template v-if="brush.on.value">
      <SegmentedControl
        :model-value="brush.kind.value"
        :options="kinds"
        aria-label="What to paint"
        :disabled="disabled || extending"
        wrap
        @update:model-value="brush.kind.value = $event"
      />
      <SegmentedControl
        :model-value="brush.mode.value"
        :options="modes"
        aria-label="Brush target"
        :disabled="disabled"
        block
        @update:model-value="brush.mode.value = $event"
      />
      <div class="flex flex-col gap-1">
        <div class="flex items-baseline justify-between gap-2">
          <label :for="sizeId" class="text-label-lg">{{ sizeLabel }}</label>
          <span class="text-label-lg">{{ sizeText }}</span>
        </div>
        <AppRange
          :id="sizeId"
          :model-value="brush.radius.value"
          :min="size.min"
          :max="size.max"
          :step="size.step"
          :disabled="disabled || extending"
          :aria-valuetext="sizeText"
          @update:model-value="brush.radius.value = $event"
        />
      </div>
      <div class="flex gap-2">
        <AppButton
          variant="outline"
          size="md"
          class="flex-1 justify-center"
          :icon="IconUndo"
          label="Undo"
          :disabled="disabled || !brush.canUndo.value"
          @click="brush.undo()"
        />
        <AppButton
          variant="outline"
          size="md"
          class="flex-1 justify-center"
          :icon="IconDelete"
          label="Delete"
          :disabled="disabled || !brush.selectedId.value"
          @click="brush.remove()"
        />
      </div>
      <p v-if="note" class="text-caption text-muted-foreground" role="status">{{ note }}</p>
    </template>
  </div>
</template>

<script setup lang="ts" generic="K extends StrokeKind">
/** The brush's small toolbar on the Roll a map screen (#1456), and its keys. `useMapBrush` holds the rules. */
import { computed, useId } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppRange from "@/components/common/controls/AppRange.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import { useHotkeys, type HotkeyBinding } from "@/composables/useHotkeys";
import { IconDelete, IconUndo } from "@/lib/icons";
import type { MapBrush } from "@/mapwright/composables/useMapBrush";
import { brushKind } from "@/mapwright/lib/brush/palettes";
import type { MapUnits } from "@/mapwright/public/ink";
import type { StrokeKind } from "@/mapwright/public/types";
import type { BrushRegionMode } from "@/types/dungeonMap.types";

const { brush, units, disabled = false } = defineProps<{
  brush: MapBrush<K>;
  units: MapUnits;
  disabled?: boolean;
}>();

const kinds = computed(() => brush.palette.kinds.map(({ value, label }) => ({ value, label })));

const extending = computed(() => brush.mode.value === "extend");
const modes = computed<{ value: BrushRegionMode; label: string; disabled?: boolean }[]>(() => [
  { value: "new", label: "New shape" },
  { value: "extend", label: "Extend selected", disabled: !brush.selectedId.value },
]);

const sizeId = useId();
const chosen = computed(() => brushKind(brush.palette, brush.kind.value));
const size = computed(() => chosen.value.size);
const sizeLabel = computed(() => (chosen.value.face ? "High ground runs back" : "Brush width"));
const sizeText = computed(() => brush.palette.sizeText(units, brush.kind.value, brush.radius.value));

const note = computed(() => {
  if (brush.refused.value === "tooShort") return "Too short. Draw a longer line.";
  if (brush.refused.value === "full") return "No more paint fits here. Delete a stroke, or start a new shape.";
  return chosen.value.note ?? null;
});

useHotkeys(
  () => {
    const keys: HotkeyBinding[] = [
      { combo: "[", description: "Smaller brush", handler: () => brush.resize(-1) },
      { combo: "]", description: "Bigger brush", handler: () => brush.resize(1) },
      { combo: "mod+z", description: "Undo the last stroke", handler: () => brush.undo() },
      { combo: "delete", description: "Delete the selected stroke", handler: () => brush.remove() },
      { combo: "backspace", description: "Delete the selected stroke", handler: () => brush.remove(), hidden: true },
    ];
    // Only while there is a stroke to drop, so Escape is free the rest of the time.
    if (brush.draft.value) {
      keys.push({ combo: "escape", description: "Drop the stroke", handler: () => brush.cancel(), dismiss: true, hidden: true });
    }
    return keys;
  },
  { enabled: () => brush.on.value && !disabled },
);
</script>
