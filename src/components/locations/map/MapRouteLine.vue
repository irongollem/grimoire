<template>
  <!-- The way from the party to the selected pin (#1460, frames 02 and 29): a thin dashed line, and a slip at its
       middle with the distance and the hours. Drawn in image fractions like the roads, so it tracks pan and zoom.
       Only the slip takes a pointer: it opens the Travel tab. -->
  <div v-if="label" class="pointer-events-none absolute inset-0 z-24 text-foreground/70" data-testid="map-route-line">
    <svg class="absolute inset-0 h-full w-full" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      <line :x1="from.x" :y1="from.y" :x2="to.x" :y2="to.y" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 5" stroke-linecap="round" vector-effect="non-scaling-stroke" />
    </svg>
    <div
      data-slip
      data-pan-lock
      data-testid="map-route-slip"
      class="pointer-events-auto absolute bg-card"
      :style="{ left: `${((from.x + to.x) / 2) * 100}%`, top: `${((from.y + to.y) / 2) * 100}%`, transform: `translate(-50%, -50%) scale(${1 / scale})` }"
    >
      <AppButton
        variant="ghost"
        size="xs"
        class="whitespace-nowrap"
        :label="label"
        data-testid="map-route-chip"
        @pointerdown.stop
        @pointerup.stop
        @click.stop="emit('open')"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useLocationJourney } from "@/composables/locations/useLocationJourney";
import { formatDistance } from "@/lib/locations/mapScale";
import { formatTravelTime } from "@/rules/travelPace";
import type { MapPin } from "@/types/location.types";

const { from, to, partyPlaceId, destinationId, scale } = defineProps<{
  /** The party marker's pin and the selected pin: the two ends. */
  from: Pick<MapPin, "x" | "y">;
  to: Pick<MapPin, "x" | "y">;
  partyPlaceId: string;
  destinationId: string;
  /** The frame's zoom, so the slip keeps its size. */
  scale: number;
}>();
const emit = defineEmits<{ open: [] }>();

// The same numbers as the Travel tab's sentence: one computation. With no known distance there is no line.
const { distance, time } = useLocationJourney({ destinationId: () => destinationId, partyAtId: () => partyPlaceId });
const label = computed(() => (distance.value && time.value ? `${formatDistance(distance.value.value, distance.value.unit)} · ${formatTravelTime(time.value)}` : null));
</script>
