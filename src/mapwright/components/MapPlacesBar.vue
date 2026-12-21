<template>
  <div class="flex flex-col gap-2">
    <p v-if="places.length === 0 && onMap.size === 0 && pins.invented.value.length === 0" class="text-caption text-muted-foreground">
      This place has no places inside it yet.
      {{ tapMakes ? "Tap a building or a landmark on the map to make it one." : "Add one in the Atlas, then pin it here." }}
    </p>
    <template v-else>
      <p class="text-caption text-muted-foreground">
        Choose a place, then tap the map. Drag a pin to move it.
        <template v-if="tapMakes">With none chosen, tap a building to make it a new place.</template>
      </p>
      <ul class="flex flex-wrap gap-2">
        <li v-for="place in places" :key="place.id">
          <AppButton
            variant="outline"
            size="md"
            :icon="onMap.has(place.id) ? IconPin : undefined"
            :label="place.name"
            :active="pins.chosen.value === place.id"
            :aria-pressed="pins.chosen.value === place.id"
            :aria-description="onMap.has(place.id) ? 'On the map' : 'Not on the map'"
            :disabled="disabled"
            @click="pins.chosen.value = pins.chosen.value === place.id ? null : place.id"
          />
        </li>
      </ul>
      <div v-if="chosenMark" class="flex flex-col gap-1">
        <label class="flex flex-col gap-1">
          <span class="text-label-lg">Name</span>
          <AppInput
            :key="`${chosenMark.id}-${typed}`"
            v-model.lazy="named"
            :maxlength="MARK_NAME_MAX"
            :disabled="disabled"
            @keydown.enter="(event: KeyboardEvent) => (event.target as HTMLInputElement).blur()"
          />
        </label>
        <p class="text-caption text-muted-foreground">A place the land grew. Drag it, rename it or take it off.</p>
      </div>
      <div v-if="kinds && chosenKind" class="flex flex-col gap-1">
        <span id="map-pin-kind" class="text-label-lg">Marked as</span>
        <SegmentedControl
          :model-value="chosenKind"
          :options="kinds"
          :disabled="disabled"
          aria-labelledby="map-pin-kind"
          class="grid grid-cols-3"
          block
          @update:model-value="pins.setKind"
        />
      </div>
      <div class="flex gap-2">
        <AppButton
          variant="outline"
          size="md"
          class="flex-1 justify-center"
          :icon="IconUndo"
          label="Undo"
          :disabled="disabled || !pins.canUndo.value"
          @click="pins.undo()"
        />
        <AppButton
          variant="outline"
          size="md"
          class="flex-1 justify-center"
          :icon="IconDelete"
          label="Take off"
          :disabled="disabled || !pins.chosen.value || !(onMap.has(pins.chosen.value) || chosenMark)"
          @click="pins.remove()"
        />
      </div>
      <p v-if="note" class="text-caption text-muted-foreground" role="status">{{ note }}</p>
    </template>
  </div>
</template>

<script setup lang="ts">
/** The places tool's panel on the Roll a map screen (#1456): the place's children. `usePlacePins` holds the rules. */
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import { useHotkeys } from "@/composables/useHotkeys";
import { IconDelete, IconPin, IconUndo } from "@/lib/icons";
import { MARK_NAME_MAX, type PlacePins } from "@/mapwright/composables/usePlacePins";
import type { ChildPlace } from "@/mapwright/lib/place/pins";

const {
  pins,
  places,
  note = null,
  disabled = false,
  kinds,
  tapMakes = true,
} = defineProps<{
  pins: PlacePins;
  places: readonly ChildPlace[];
  /** What the map says of the chosen pin: in the water, or a house it could not stand. */
  note?: string | null;
  disabled?: boolean;
  /** What a place on this map can be marked as; without it there is no choice to make (a town). */
  kinds?: readonly { value: string; label: string }[];
  /** A tap with no place chosen makes one from what stands there; false on a land, which has nothing to tap. */
  tapMakes?: boolean;
}>();

const onMap = computed(() => new Set(pins.shown.value.map((pin) => pin.placeId)));
/** The invented place chosen, if that is what is: it has a name to change and no kind to pick. */
const chosenMark = computed(() => pins.invented.value.find((mark) => mark.id === pins.chosen.value) ?? null);
/** The name box: the place is renamed when it is let go of (blur or Enter), not on every key; an empty box keeps the name. */
const named = computed<string>({
  get: () => chosenMark.value?.name ?? "",
  set: (name) => {
    pins.rename(name);
    // An empty or unchanged box would otherwise keep showing what was typed.
    typed.value += 1;
  },
});
const typed = ref(0);
const chosenKind = computed(() => (pins.chosen.value && !chosenMark.value ? pins.kindOf(pins.chosen.value) : null));

useHotkeys(
  () => [
    { combo: "mod+z", description: "Undo the last pin", handler: () => pins.undo() },
    { combo: "delete", description: "Take the chosen place off the map", handler: () => pins.remove() },
    { combo: "backspace", description: "Take the chosen place off the map", handler: () => pins.remove(), hidden: true },
  ],
  { enabled: () => !disabled },
);
</script>
