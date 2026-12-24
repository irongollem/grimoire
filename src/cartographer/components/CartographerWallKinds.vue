<template>
  <SegmentedControl
    :model-value="modelValue"
    :options="options"
    size="xs"
    aria-label="Wall kind"
    @update:model-value="emit('update:modelValue', $event)"
  />
  <SegmentedControl
    :model-value="modelValue"
    :options="BOUND_KIND_OPTIONS"
    size="xs"
    aria-label="Outdoor bounds"
    @update:model-value="emit('update:modelValue', $event)"
  />
  <span v-if="hint" class="text-caption-sm text-muted-foreground">{{ hint }}</span>
</template>

<script setup lang="ts">
// What the Wall, Angled wall and Freehand wall tools draw: the walls, and beside them the outdoor bounds (#1465).
// Two controls on one value, so whichever holds it shows it pressed.
import { computed } from "vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import { BOUND_KIND_OPTIONS, type WallKind } from "@/cartographer/lib/wallKinds";
import type { BoundKind } from "@/types/dungeonMap.types";

const { modelValue, options, onGrid = false } = defineProps<{
  modelValue: WallKind;
  /** The walls this tool draws (only the Wall tool has Decal). */
  options: ReadonlyArray<{ value: WallKind; label: string }>;
  /** The Wall tool: a cliff's side comes from the pointer, not from the way the line is drawn. */
  onGrid?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [kind: WallKind] }>();

const HINTS: Record<BoundKind, string> = {
  fence: "Stops a walk, not sight.",
  hedge: "Stops a walk and sight.",
  cliff: "Stops a walk, not sight. The drop falls to the right of the way you draw; Flip side turns it.",
  pier: "The side of a pier. Stops nothing.",
};
const GRID_CLIFF_HINT = "Stops a walk, not sight. The drop falls on the far side of the line from your pointer; Flip side turns it.";

const hint = computed(() => {
  const bound = BOUND_KIND_OPTIONS.find((option) => option.value === modelValue)?.value;
  if (!bound) return null;
  return bound === "cliff" && onGrid ? GRID_CLIFF_HINT : HINTS[bound];
});
</script>
