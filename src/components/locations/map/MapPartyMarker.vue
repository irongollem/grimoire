<template>
  <!-- The party's flag (#1460, frames 01 to 03): planted on a pin's point, a gold slip beside it. Inside the map frame. -->
  <button
    type="button"
    data-testid="party-marker"
    data-pan-lock
    class="absolute z-25 cursor-pointer"
    :style="{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%`, transform: `scale(${1 / scale}) translate(-0.25rem, -100%)`, transformOrigin: '0 0' }"
    :aria-label="`The party, at ${name}`"
    @pointerdown.stop
    @pointerup.stop
    @click.stop="emit('select')"
  >
    <svg class="block h-11.5 w-8.5" viewBox="0 0 34 46" aria-hidden="true">
      <path d="M4 2V44" stroke="#2b2019" stroke-width="2.5" />
      <path d="M5 3H31L24 12L31 21H5Z" fill="#c9962e" stroke="#2b2019" stroke-width="1.6" />
    </svg>
    <span data-slip class="absolute right-full bottom-full translate-x-1/2 translate-y-1/2 bg-gold-500 px-3 py-1 text-caption font-bold whitespace-nowrap text-foreground">The party</span>
  </button>
</template>

<script setup lang="ts">
import type { MapPin } from "@/types/location.types";

const { pin, scale, name } = defineProps<{
  /** Where the flag's pole stands: the pin it sits on. */
  pin: Pick<MapPin, "x" | "y">;
  /** The frame's zoom, so the flag keeps its size. */
  scale: number;
  /** The pinned place it stands on, for the accessible name. */
  name: string;
}>();
const emit = defineEmits<{ select: [] }>();
</script>
