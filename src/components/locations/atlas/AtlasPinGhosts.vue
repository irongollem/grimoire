<template>
  <!-- Place all's ghosts (#1460, frame 11): dashed and see-through until Accept, each draggable; one marked on a drawn building by its name is solid, ringed. Inside the map frame. -->
  <div
    v-for="ghost in ghosts"
    :key="ghost.id"
    data-testid="placing-ghost"
    :data-matched="ghost.matched || undefined"
    data-pan-lock
    class="absolute z-30 cursor-grab touch-none"
    :style="{ left: `${ghost.x * 100}%`, top: `${ghost.y * 100}%`, transform: `scale(${1 / scale}) translate(-50%, -50%)`, transformOrigin: '0 0' }"
    @pointerdown.stop.prevent="grab(ghost.id)"
    @click.stop
  >
    <span
      class="block size-4 rounded-full border-2 bg-gold-500/70 shadow-md"
      :class="ghost.matched ? 'border-solid border-card ring-2 ring-gold-500' : 'border-dashed border-card'"
    />
    <span data-slip class="absolute top-full left-1/2 mt-1 -translate-x-1/2 bg-card px-2 py-0.5 text-caption-sm font-semibold whitespace-nowrap text-foreground">
      {{ nameOf(ghost.id) }}
    </span>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount } from "vue";
import type { Ghost } from "@/lib/locations/placeAll";

const { toImageFraction } = defineProps<{
  ghosts: readonly Ghost[];
  nameOf: (id: string) => string;
  scale: number;
  toImageFraction: (clientX: number, clientY: number) => { x: number; y: number } | null;
}>();
const emit = defineEmits<{ move: [id: string, at: { x: number; y: number }] }>();

let dragging: string | null = null;
function onMove(e: PointerEvent): void {
  const at = dragging ? toImageFraction(e.clientX, e.clientY) : null;
  if (dragging && at) emit("move", dragging, at);
}
function drop(): void {
  dragging = null;
  window.removeEventListener("pointermove", onMove);
}
function grab(id: string): void {
  dragging = id;
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", drop, { once: true });
}
onBeforeUnmount(drop);
</script>
