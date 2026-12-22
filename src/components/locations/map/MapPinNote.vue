<template>
  <div v-if="printedOnMap || eyeNote" data-slip data-testid="pin-note" class="bg-card mt-1 w-56 px-3 py-1.5 text-left whitespace-normal">
    <p v-if="eyeNote" class="text-caption text-foreground">Players see this pin once the place is revealed to them.</p>
    <p v-if="printedOnMap" class="text-caption text-destructive">
      This name is printed on the map picture. Choose “Change the rolled map…” and keep it again to take it off.
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { usePinReveal } from "@/composables/locations/usePinReveal";

const { childId, mapId, eye = false } = defineProps<{
  childId: string;
  /** The place whose map picture is on screen. */
  mapId: string | null;
  /** The pin's eye is on screen and open: say when players get the pin. */
  eye?: boolean;
}>();

const { unrevealed, printedOnMap } = usePinReveal(() => childId, () => mapId);
const eyeNote = computed(() => eye && unrevealed.value);
</script>
