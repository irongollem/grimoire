<template>
  <div class="flex flex-col gap-2">
    <p v-if="places.length === 0 && onMap.size === 0" class="text-caption text-muted-foreground">
      This place has no places inside it yet. Tap a building or a landmark on the map to make it one.
    </p>
    <template v-else>
      <p class="text-caption text-muted-foreground">
        Choose a place, then tap the map. Drag a pin to move it. With none chosen, tap a building to make it a new place.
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
          :disabled="disabled || !pins.chosen.value || !onMap.has(pins.chosen.value)"
          @click="pins.remove()"
        />
      </div>
      <p v-if="wet" class="text-caption text-muted-foreground" role="status">That pin stands in the water.</p>
    </template>
  </div>
</template>

<script setup lang="ts">
/** The places tool's panel on the Roll a map screen (#1456): the place's children. `usePlacePins` holds the rules. */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useHotkeys } from "@/composables/useHotkeys";
import { IconDelete, IconPin, IconUndo } from "@/lib/icons";
import type { PlacePins } from "@/mapwright/composables/usePlacePins";
import type { ChildPlace } from "@/mapwright/lib/place/pins";

const {
  pins,
  places,
  wet = false,
  disabled = false,
} = defineProps<{
  pins: PlacePins;
  places: readonly ChildPlace[];
  /** The chosen pin is in the water. */
  wet?: boolean;
  disabled?: boolean;
}>();

const onMap = computed(() => new Set(pins.shown.value.map((pin) => pin.placeId)));

useHotkeys(
  () => [
    { combo: "mod+z", description: "Undo the last pin", handler: () => pins.undo() },
    { combo: "delete", description: "Take the chosen place off the map", handler: () => pins.remove() },
    { combo: "backspace", description: "Take the chosen place off the map", handler: () => pins.remove(), hidden: true },
  ],
  { enabled: () => !disabled },
);
</script>
