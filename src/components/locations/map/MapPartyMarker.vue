<template>
  <!-- The party's flag (#1460, frames 01 to 03): planted on a pin's point, a gold slip beside it. Inside the map frame. -->
  <button
    type="button"
    data-testid="party-marker"
    data-pan-lock
    :tabindex="outOfView ? -1 : undefined"
    :class="['absolute z-25 cursor-pointer', passive && 'pointer-events-none']"
    :style="{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%`, transform: `scale(${1 / scale}) translate(-0.25rem, ${below ? '0' : '-100%'})`, transformOrigin: '0 0' }"
    :aria-label="`The party, at ${name}`"
    @pointerdown.stop
    @pointerup.stop
    @click.stop="emit('select')"
  >
    <svg class="block h-11.5 w-8.5" :class="below && '-scale-y-100'" viewBox="0 0 34 46" aria-hidden="true">
      <path d="M4 2V44" stroke="#2b2019" stroke-width="2.5" />
      <path d="M5 3H31L24 12L31 21H5Z" fill="#c9962e" stroke="#2b2019" stroke-width="1.6" />
    </svg>
    <span data-slip data-testid="party-label" class="absolute right-full translate-x-1/2 bg-gold-500 px-2 py-0.5 text-caption-sm sm:px-3 sm:py-1 sm:text-caption font-bold whitespace-nowrap text-foreground" :class="below ? 'top-full -translate-y-1/2' : 'bottom-full translate-y-1/2'">The party</span>
  </button>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { flagBelow } from "@/lib/locations/partyFlag";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { Point, Rect } from "@/lib/locations/mapPose";
import type { MapPin } from "@/types/location.types";

const { pin, scale, name, toFrame = null, keep = null, passive = false } = defineProps<{
  /** Where the flag's pole stands: the pin it sits on. */
  pin: Pick<MapPin, "x" | "y"> & Partial<Pick<MapPin, "child_location_id">>;
  /** The frame's zoom, so the flag keeps its size. */
  scale: number;
  /** The pinned place it stands on, for the accessible name. */
  name: string;
  /** Where an image fraction is in the frame's own pixels, and the part of the frame left free: with both, the flag hangs below a pin too near the top. */
  toFrame?: ((at: Point) => Point | null) | null;
  keep?: Rect | null;
  /** Pins are being edited: the flag lets the pointer through to the pin it stands on. */
  passive?: boolean;
}>();
const ui = useLocationsUiStore();
// The pin's own card ("Go there") stands above the pin, exactly where the flag and its label would: while that pin is
// the picked one the flag hangs below it, so the card keeps its name readable.
const pinPicked = computed(() => !!pin.child_location_id && ui.atlasPinSelectedId === pin.child_location_id);
const below = computed(() => pinPicked.value || flagBelow(toFrame?.(pin) ?? null, keep));
// Panned out of the free part of the frame (a raised phone sheet moves the map), it is no keyboard stop.
const outOfView = computed(() => {
  const at = toFrame?.(pin);
  return !!at && !!keep && (at.x < keep.x || at.x > keep.x + keep.width || at.y < keep.y || at.y > keep.y + keep.height);
});
const emit = defineEmits<{ select: [] }>();
</script>
