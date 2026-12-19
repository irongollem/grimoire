<template>
  <!-- Choosing what a window shows (#1456 decision 7): the ancestor's picture, and a frame on it to drag and size.
       Keeping writes the frame and nothing else. -->
  <section class="flex flex-col gap-3 rounded-lg border border-border bg-card p-3" :aria-label="`Choose part of ${host.place.name}'s map`">
    <p class="text-body text-muted-foreground">
      Drag the frame to what {{ location.name }} shows of {{ host.place.name }}'s map.
    </p>
    <div
      ref="board"
      class="relative touch-none select-none overflow-hidden rounded"
      @pointerdown="grab"
      @pointermove="move"
      @pointerup="held = false"
      @pointercancel="held = false"
    >
      <img :src="host.place.map_url ?? undefined" :alt="`Map of ${host.place.name}`" class="block w-full" draggable="false" />
      <div class="pointer-events-none absolute border-2 border-primary bg-primary/10" :style="frame" data-testid="window-frame" />
    </div>
    <label class="flex flex-col gap-1 text-label-lg text-muted-foreground">
      Width of the window
      <AppRange v-model="share" :min="minShare" :max="1" :step="0.01" />
    </label>
    <div class="flex justify-end gap-2">
      <AppButton variant="subtle" size="sm" label="Cancel" @click="emit('close')" />
      <AppButton variant="primary" size="sm" label="Keep this window" :loading="isPending" @click="keep" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppRange from "@/components/common/controls/AppRange.vue";
import { useUpdateLocation } from "@/composables/locations/useLocations";
import { useToast } from "@/composables/useToast";
import type { HostRow } from "@/mapwright/public/usePlaceMap";
import { defaultWindow, fitWindow, MIN_WINDOW_WIDTH, parseWindow, windowFrame, windowPointAt, type WindowHost } from "@/mapwright/public/window";
import type { Location } from "@/types/location.types";

const { location, host } = defineProps<{ location: Location; host: WindowHost<HostRow> }>();
const emit = defineEmits<{ close: [] }>();

const pin = host.place.map_pins.find((p) => p.child_location_id === location.id) ?? null;
const window = ref(parseWindow(location.map_recipe) ?? defaultWindow(host.view, location.location_type, pin));

const minShare = Math.min(1, MIN_WINDOW_WIDTH[host.recipe.maker] / host.view.width);
const share = computed({
  get: () => window.value.width / host.view.width,
  set: (next: number) => (window.value = fitWindow({ ...window.value, width: next * host.view.width }, host.view)),
});

const frame = computed(() => {
  const { left, top, width, height } = windowFrame(window.value, host.view);
  return { left: `${left * 100}%`, top: `${top * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` };
});

const board = useTemplateRef("board");
const held = ref(false);

/** The frame's centre follows the pointer. */
function move(event: PointerEvent) {
  if (!held.value || !board.value) return;
  const box = board.value.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const [cx, cy] = windowPointAt({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height }, host.view);
  window.value = fitWindow({ ...window.value, cx, cy }, host.view);
}

function grab(event: PointerEvent) {
  held.value = true;
  board.value?.setPointerCapture?.(event.pointerId);
  move(event);
}

const { mutateAsync: update, isPending } = useUpdateLocation();
const toast = useToast();

async function keep() {
  try {
    await update({ id: location.id, update: { map_recipe: { maker: "window", window: window.value } } });
    emit("close");
  } catch (e) {
    toast.error(toast.fromError(e));
  }
}
</script>
