<template>
  <div class="flex flex-col gap-2">
    <SegmentedControl
      :model-value="draw.mode.value"
      :options="MODES"
      aria-label="Draw or select"
      :disabled="disabled"
      size="md"
      block
      @update:model-value="draw.mode.value = $event"
    />
    <SegmentedControl
      v-if="draw.mode.value === 'new'"
      :model-value="draw.kind.value"
      :options="KINDS"
      aria-label="What to draw"
      :disabled="disabled"
      size="md"
      wrap
      block
      @update:model-value="draw.kind.value = $event"
    />
    <SegmentedControl
      v-if="draw.subject.value === 'road'"
      :model-value="draw.roadClass.value"
      :options="CLASSES"
      aria-label="Kind of road"
      :disabled="disabled"
      size="md"
      wrap
      block
      @update:model-value="draw.roadClass.value = $event"
    />
    <div v-else-if="draw.subject.value === 'wall'" class="flex flex-wrap gap-2">
      <SegmentedControl
        :model-value="draw.wallKind.value"
        :options="WALLS"
        aria-label="Kind of wall"
        :disabled="disabled"
        size="md"
        @update:model-value="draw.wallKind.value = $event"
      />
      <SegmentedControl
        :model-value="draw.wallClosed.value ? 'closed' : 'open'"
        :options="ENDS"
        aria-label="Whether the wall closes"
        :disabled="disabled"
        size="md"
        @update:model-value="draw.wallClosed.value = $event === 'closed'"
      />
    </div>
    <div v-else-if="draw.subject.value === 'district'" class="flex flex-col gap-1">
      <label :for="nameId" class="text-label-lg">District name</label>
      <AppInput
        :id="nameId"
        v-model="box"
        :maxlength="MAX_TEXT"
        :disabled="disabled"
        block
        @change="commitName"
        @keydown.enter="enter"
      />
    </div>
    <div class="flex gap-2">
      <AppButton
        variant="outline"
        size="md"
        class="flex-1 justify-center"
        :icon="IconUndo"
        label="Undo"
        :disabled="disabled || !draw.canUndo.value"
        @click="draw.undo()"
      />
      <AppButton
        variant="outline"
        size="md"
        class="flex-1 justify-center"
        :icon="IconDelete"
        label="Delete"
        :disabled="disabled || !draw.selected.value"
        @click="draw.remove()"
      />
      <AppButton
        v-if="draw.draft.value && draw.kind.value !== 'bridge'"
        variant="primary"
        size="md"
        class="flex-1 justify-center"
        :icon="IconCheck"
        label="Done"
        :disabled="disabled || !draw.canFinish.value"
        @click="draw.finish()"
      />
    </div>
    <p class="text-caption text-muted-foreground" role="status">{{ note }}</p>
  </div>
</template>

<script setup lang="ts">
/** The Draw tool's panel on the Roll a map screen (#1456), and its keys. `useMapDraw` holds the rules. */
import { computed, nextTick, ref, useId, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import { useHotkeys, type HotkeyBinding } from "@/composables/useHotkeys";
import { IconCheck, IconDelete, IconUndo } from "@/lib/icons";
import type { DrawMode, MapDraw } from "@/mapwright/composables/useMapDraw";
import { MAX_OF, type DrawKind, type DrawRefusal } from "@/mapwright/lib/draw/drawnEdit";
import { MAX_BRIDGE_SPAN, MAX_DRAWN_POINTS, MAX_RECIPE_DRAWN_POINTS } from "@/mapwright/public/drawnLimits";
import { MAX_TEXT } from "@/mapwright/public/lockShape";
import type { DrawnRoadClass, DrawnWallKind } from "@/mapwright/public/types";

const { draw, disabled = false } = defineProps<{ draw: MapDraw; disabled?: boolean }>();

const MODES: { value: DrawMode; label: string }[] = [
  { value: "new", label: "New shape" },
  { value: "select", label: "Select" },
];
const KINDS: { value: DrawKind; label: string }[] = [
  { value: "road", label: "Road" },
  { value: "wall", label: "Wall" },
  { value: "bridge", label: "Bridge" },
  { value: "district", label: "District" },
];
const CLASSES: { value: DrawnRoadClass; label: string }[] = [
  { value: "trail", label: "Trail" },
  { value: "lane", label: "Lane" },
  { value: "street", label: "Street" },
  { value: "avenue", label: "Avenue" },
];
const WALLS: { value: DrawnWallKind; label: string }[] = [
  { value: "palisade", label: "Palisade" },
  { value: "stone", label: "Stone" },
];
const ENDS = [
  { value: "closed", label: "Closed" },
  { value: "open", label: "Open" },
];

const nameId = useId();
/** What is in the name box before it is taken. */
const box = ref(draw.name.value);
watch([() => draw.selected.value?.id, () => draw.name.value], () => (box.value = draw.name.value));
function commitName() {
  draw.rename(String(box.value));
  // A refused name leaves the district as it was, and the box says so. After a render, or the field, which last
  // drew the kept name, sees no change to draw.
  void nextTick(() => (box.value = draw.name.value));
}
function enter() {
  commitName();
  draw.finish();
}

const PLURAL: Record<DrawKind, string> = { road: "roads", wall: "walls", bridge: "bridges", district: "districts" };

function refusal(why: DrawRefusal): string {
  switch (why) {
    case "tooShort":
      return "Too short. Draw a longer line.";
    case "tooFew":
      return draw.subject.value === "road" ? "A road needs two points." : "A closed shape needs three points.";
    case "noName":
      return draw.selected.value?.type === "district"
        ? `A district needs a name. It is still called ${draw.selected.value.name}.`
        : "Give the district a name, then press Done.";
    case "bridgeSpan":
      return `Too long. A bridge spans ${MAX_BRIDGE_SPAN} m at most.`;
    case "bridgeBank":
      return "Both ends of a bridge stand on dry land, one on each bank.";
    case "bridgeDry":
      return "A bridge goes over water. Draw it across a river or lake.";
    case "fullKind":
      return `This map holds ${MAX_OF[draw.kind.value]} ${PLURAL[draw.kind.value]}, and that many are drawn. Delete one first.`;
    case "fullPoints":
      return `This map holds ${MAX_RECIPE_DRAWN_POINTS} drawn points, and they are used up. Delete something first.`;
    case "tooManyPoints":
      return `One line holds ${MAX_DRAWN_POINTS} points, so no more were added. Press Done and start another.`;
  }
}

const HINTS: Record<DrawKind, string> = {
  road: "Tap points and press Done, or drag a line. Start on a road to join it.",
  wall: "Tap points, or drag. A closed wall ends on its first point.",
  bridge: "Tap one bank, then the other.",
  district: "Name it, then tap round it and end on the first point, or drag a ring.",
};

const note = computed(() => {
  if (draw.refused.value) return refusal(draw.refused.value);
  if (draw.mode.value === "select") {
    return draw.selected.value ? "Drag a point to move it." : "Tap a drawing to change it, move it or delete it.";
  }
  return HINTS[draw.kind.value];
});

useHotkeys(
  () => {
    const keys: HotkeyBinding[] = [
      { combo: "mod+z", description: "Undo the last drawing step", handler: () => draw.undo() },
      { combo: "delete", description: "Delete the selected drawing", handler: () => draw.remove() },
      { combo: "backspace", description: "Delete the selected drawing", handler: () => draw.remove(), hidden: true },
    ];
    if (draw.draft.value) {
      keys.push({ combo: "escape", description: "Drop the line", handler: () => draw.cancel(), dismiss: true, hidden: true });
    }
    return keys;
  },
  { enabled: () => !disabled },
);
// On its own, so that with a button or link focused Enter is left to press it.
useHotkeys(
  () => (draw.draft.value ? [{ combo: "enter", description: "Finish the line", handler: () => draw.finish() }] : []),
  { enabled: () => !disabled && !document.activeElement?.closest("button, a, [role='button']") },
);
</script>
