<template>
  <div
    ref="root"
    class="flex flex-col gap-3"
    tabindex="-1"
    role="group"
    aria-labelledby="map-cut-pick-title"
    data-testid="cut-pick"
    @keydown.esc.prevent.stop="emit('back')"
  >
    <p id="map-cut-pick-title" class="text-label-lg">Which buildings need a room of their own?</p>
    <p class="text-caption text-muted-foreground">A picked building becomes a room inside the new place. The rest stay drawing.</p>

    <div class="relative aspect-square w-full overflow-hidden rounded-md border border-border bg-muted">
      <canvas ref="canvas" :width="shown?.width ?? 600" :height="shown?.height ?? 600" class="size-full" />
      <svg class="absolute inset-0 size-full select-none text-violet-800" :viewBox="viewBox" aria-hidden="true">
        <clipPath :id="clipId"><rect x="0" y="0" :width="frame.squares" :height="frame.squares" /></clipPath>
        <rect x="0" y="0" :width="frame.squares" :height="frame.squares" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" />
        <g
          v-for="building in numbered"
          :key="building.id"
          class="cursor-pointer"
          :data-testid="`cut-building-${building.id}`"
          @click="toggle(building.id, !picked.has(building.id))"
        >
          <polygon
            v-for="(ring, i) in building.rings"
            :key="i"
            :points="ring.join(' ')"
            :clip-path="`url(#${clipId})`"
            fill="currentColor"
            :fill-opacity="picked.has(building.id) ? 0.55 : 0.08"
            stroke="currentColor"
            :stroke-width="picked.has(building.id) ? 2.5 : 1"
            vector-effect="non-scaling-stroke"
          />
          <text
            :x="building.at[0]"
            :y="building.at[1]"
            :font-size="frame.squares / 22"
            :stroke-width="frame.squares / 90"
            text-anchor="middle"
            dominant-baseline="central"
            class="fill-current stroke-white font-semibold"
            paint-order="stroke"
          >
            {{ building.number }}
          </text>
        </g>
      </svg>
    </div>

    <ul class="grid max-h-48 grid-cols-2 gap-x-2 gap-y-1 overflow-y-auto" aria-label="Buildings">
      <li v-for="building in numbered" :key="building.id" class="min-w-0">
        <AppCheckbox
          :model-value="picked.has(building.id)"
          :label="`${building.number}. ${building.name}`"
          @update:model-value="(on: boolean) => toggle(building.id, on)"
        />
      </li>
    </ul>
    <p class="text-caption" role="status">{{ picked.size }} of {{ numbered.length }} picked</p>

    <div class="flex gap-2">
      <AppButton variant="outline" size="md" class="justify-center" label="Back" @click="emit('back')" />
      <AppButton variant="outline" size="md" class="flex-1 justify-center" :icon="IconScissors" label="Make the battle map" :disabled="disabled" @click="submit" />
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * The step between "Cut it" and the cut (#1456 story 17): the DM picks, on the close-up or in the list, which
 * buildings become rooms of the new place. None is picked until they do.
 */
import { computed, onMounted, ref, useId, useTemplateRef, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { IconScissors } from "@/lib/icons";
import type { CutRequest, PickBuilding } from "@/mapwright/composables/useCutSession";
import { closeUpView } from "@/mapwright/composables/useMapCut";
import { METRES_PER_SQUARE, type CutFrame } from "@/mapwright/lib/cut/frame";
import type { View } from "@/mapwright/public/types";

const {
  buildings,
  frame,
  closeUp,
  disabled = false,
} = defineProps<{
  buildings: readonly PickBuilding[];
  frame: CutFrame;
  closeUp: { bitmap: ImageBitmap; view: View } | null;
  disabled?: boolean;
}>();

const emit = defineEmits<{ submit: [rooms: CutRequest["rooms"]]; back: [] }>();

const clipId = useId();
const numbered = computed(() => buildings.map((building, i) => ({ ...building, number: i + 1 })));
const picked = ref(new Set<string>());

function toggle(id: string, on: boolean) {
  if (on) picked.value.add(id);
  else picked.value.delete(id);
}

function submit() {
  // Names repeat ("House"), so a repeated one carries the number the DM picked it by.
  const shared = (name: string) => buildings.filter((building) => building.name === name).length > 1;
  emit(
    "submit",
    numbered.value
      .filter((building) => picked.value.has(building.id))
      .map(({ id, name, number }) => ({ buildingId: id, name: shared(name) ? `${name} ${number}` : name })),
  );
}

/** The close-up's own view, in the cut's cells: the frame is 0..squares and the margin lies around it. */
const viewBox = computed(() => {
  const side = closeUpView(frame).width / METRES_PER_SQUARE;
  const from = (frame.squares - side) / 2;
  return `${from} ${from} ${side} ${side}`;
});

/** Only a picture of this very square: one of an earlier frame would put the outlines on the wrong houses. */
const shown = computed(() => {
  if (!closeUp) return null;
  const want = closeUpView(frame);
  const { view, bitmap } = closeUp;
  return view.cx === want.cx && view.cy === want.cy && view.width === want.width ? bitmap : null;
});

const canvas = useTemplateRef<HTMLCanvasElement>("canvas");
watch(
  [shown, canvas],
  () => {
    if (shown.value) canvas.value?.getContext("2d")?.drawImage(shown.value, 0, 0);
  },
  { flush: "post" },
);

const root = useTemplateRef<HTMLElement>("root");
// "Cut it" has just gone from under the focus; Escape must still reach this step.
onMounted(() => root.value?.focus());
</script>
