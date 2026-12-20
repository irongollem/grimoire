<template>
  <section ref="box" class="flex scroll-mt-20 flex-col gap-3" aria-labelledby="map-cut-title">
    <div class="flex items-center justify-between gap-2">
      <h2 id="map-cut-title" class="text-label-lg">Cut a battle map</h2>
      <AppButton v-if="frame" variant="link" size="sm" label="Drop the frame" @click="cut.drop()" />
    </div>

    <MapCutPick
      v-if="pick"
      :buildings="pick.buildings"
      :frame="pick.asked.frame"
      :close-up="closeUp"
      :disabled="disabled"
      @submit="submit"
      @back="back"
    />
    <template v-else>
      <p v-if="!frame" class="text-caption text-muted-foreground">Tap the map to frame a square, or drag one out.</p>

      <div
        v-else
        ref="closeup"
        class="relative aspect-square w-full overflow-hidden rounded-md border border-border bg-muted"
        tabindex="0"
        role="group"
        aria-label="Close-up of the frame. Arrow keys move it, plus and minus resize it, Enter cuts it, Escape drops it."
        data-testid="cut-closeup"
        @pointerdown="closeup?.focus()"
        @keydown="key"
      >
        <canvas ref="canvas" :width="shown?.bitmap?.width ?? 600" :height="shown?.bitmap?.height ?? 600" class="size-full" />
        <MapCutLayer v-if="shown" :cut="cut" :canvas="canvas" :view="shown.view" :units="units" :disabled="disabled" grid />
      </div>

      <div class="flex flex-col gap-1">
        <div class="flex items-center justify-between gap-2">
          <label for="map-cut-size" class="text-label-lg">Size</label>
          <span class="text-caption" data-testid="cut-measure">{{ sideLabel(cut.squares.value, units) }}, {{ cut.squares.value }} squares</span>
        </div>
        <AppRange
          id="map-cut-size"
          v-model="feet"
          :min="MIN_SQUARES * FEET_PER_SQUARE"
          :max="MAX_SQUARES * FEET_PER_SQUARE"
          :step="10"
          :disabled="disabled"
          class="w-full"
        />
        <p v-if="cut.squares.value * FEET_PER_SQUARE > PUBLISH_FEET" class="text-caption text-muted-foreground" role="note">
          A map this large publishes at a coarser resolution.
        </p>
      </div>

      <template v-if="frame">
        <div class="flex flex-col gap-1">
          <label for="map-cut-name" class="text-label-lg">Name</label>
          <div class="flex items-center gap-2">
            <AppInput id="map-cut-name" v-model="name" size="md" class="min-w-0 flex-1" @update:model-value="typed = true" />
            <AppButton variant="outline" size="icon-sm" :icon="IconDice" aria-label="Roll another name" tooltip="Roll another name" @click="reroll" />
          </div>
        </div>

        <div class="flex flex-col gap-1" role="group" aria-labelledby="map-cut-kind">
          <p id="map-cut-kind" class="text-label-lg">Kind of place</p>
          <div class="grid grid-cols-3 gap-1">
            <AppButton
              v-for="option in MADE_PLACE_TYPES"
              :key="option"
              variant="outline"
              size="md"
              class="justify-center"
              :label="LOCATION_TYPE_LABELS[option]"
              :active="type === option"
              :aria-pressed="type === option"
              @click="chosen = option"
            />
          </div>
        </div>

        <p class="text-caption text-muted-foreground">It goes inside {{ parentName }}. Saved when you keep the map.</p>
        <AppButton
          variant="outline"
          size="md"
          class="justify-center"
          :icon="IconScissors"
          label="Cut it"
          :disabled="disabled || reading || !name.trim()"
          @click="make"
        />
      </template>
    </template>

    <div v-if="cuts.length" class="flex flex-col gap-1">
      <p class="text-label-lg">Waiting for Keep</p>
      <ul class="flex flex-col gap-1">
        <li v-for="waiting in cuts" :key="waiting.id" class="flex items-center justify-between gap-2">
          <span class="min-w-0 text-body wrap-break-word">{{ waiting.name }}, {{ sideLabel(waiting.squares, units)
            }}{{ waiting.rooms ? `, ${waiting.rooms} ${waiting.rooms === 1 ? "room" : "rooms"}` : "" }}</span>
          <AppButton variant="link" size="sm" label="Remove" :aria-label="`Remove ${waiting.name}`" :disabled="disabled" @click="emit('remove', waiting.id)" />
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup lang="ts">
/**
 * The card of the "cut a battle map" tool (#1456 story 17): a close-up of the frame with the 5 ft grid it will
 * get, its size, the new place's name and kind, and the cuts waiting for Keep. `useMapCut` holds the frame.
 * "Cut it" first asks which buildings need a room (`MapCutPick`), when the square holds any; what is cut is
 * emitted, and the screen keeps the list.
 */
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppRange from "@/components/common/controls/AppRange.vue";
import { IconDice, IconScissors } from "@/lib/icons";
import { randomSeed } from "@/lib/utils";
import MapCutLayer from "@/mapwright/components/MapCutLayer.vue";
import MapCutPick from "@/mapwright/components/MapCutPick.vue";
import type { CutRequest, PickBuilding } from "@/mapwright/composables/useCutSession";
import { closeUpView, sideLabel, type MapCut } from "@/mapwright/composables/useMapCut";
import { FEET_PER_SQUARE, MAX_SQUARES, MIN_SQUARES, type CutFrame } from "@/mapwright/lib/cut/frame";
import { MADE_PLACE_TYPES, type MadePlaceType } from "@/mapwright/lib/place/madePlace";
import type { ScreenUnits } from "@/mapwright/lib/place/units";
import type { View } from "@/mapwright/public/types";
import { LOCATION_TYPE_LABELS } from "@/types/location.types";

/** Past this a side, the published picture gets fewer pixels per square (the bake budget). */
const PUBLISH_FEET = 130;
const SETTLE_MS = 150;

const {
  cut,
  units,
  parentName,
  nameFor,
  buildingsAt,
  closeUp,
  picture,
  cuts,
  inBuilding = false,
  disabled = false,
} = defineProps<{
  cut: MapCut;
  units: ScreenUnits;
  parentName: string;
  /** A name from what stands at the frame's centre; the same seed and frame give the same one. */
  nameFor: (seed: number, frame: CutFrame) => string | Promise<string>;
  /** The buildings of a square that can be rooms; null when they could not be read. */
  buildingsAt: (frame: CutFrame) => Promise<PickBuilding[] | null>;
  /** The ground last asked for by `close-up`, drawn, with the view it shows. */
  closeUp: { bitmap: ImageBitmap; view: View } | null;
  /** Changes when the map is drawn again, so the close-up is asked for again. */
  picture: unknown;
  cuts: readonly { id: string; name: string; squares: number; rooms: number }[];
  /** The frame's centre is inside a building. */
  inBuilding?: boolean;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  cut: [made: CutRequest];
  remove: [id: string];
  /** Draw this ground for the close-up, as a square. */
  "close-up": [view: View];
}>();

const frame = computed(() => cut.frame.value);
const feet = computed({
  get: () => cut.squares.value * FEET_PER_SQUARE,
  set: (next: number) => cut.setSquares(next / FEET_PER_SQUARE),
});

const chosen = ref<MadePlaceType | null>(null);
const type = computed<MadePlaceType>(() => chosen.value ?? (inBuilding ? "building" : "wilds"));
const name = ref("");
/** A name the DM typed is not rolled over. */
const typed = ref(false);
const seed = ref(randomSeed());

function reroll() {
  typed.value = false;
  seed.value = randomSeed();
}

let asked = 0;
watch(
  [frame, () => cut.dragging.value, seed, () => picture],
  async () => {
    const at = frame.value;
    const mine = ++asked;
    if (!at) {
      name.value = "";
      typed.value = false;
      chosen.value = null;
      return;
    }
    if (cut.dragging.value || typed.value) return;
    const rolled = await nameFor(seed.value, at);
    // A later frame may have answered first, or the DM typed while this one was looked up.
    if (mine === asked && !typed.value) name.value = rolled;
  },
  { immediate: true },
);

/** The close-up on screen, held still while a finger is on the frame. */
const shown = shallowRef<{ bitmap: ImageBitmap | null; view: View } | null>(null);
watch(
  [() => closeUp, frame, () => cut.dragging.value],
  () => {
    if (cut.dragging.value) return;
    shown.value = frame.value ? (closeUp ?? { bitmap: null, view: closeUpView(frame.value) }) : null;
  },
  { immediate: true },
);

const canvas = useTemplateRef<HTMLCanvasElement>("canvas");
watch(
  [shown, canvas],
  () => {
    const bitmap = shown.value?.bitmap;
    if (bitmap) canvas.value?.getContext("2d")?.drawImage(bitmap, 0, 0);
  },
  { flush: "post" },
);

let settle: ReturnType<typeof setTimeout> | undefined;
watch(
  [frame, () => cut.dragging.value, () => picture],
  () => {
    clearTimeout(settle);
    const at = frame.value;
    if (at && !cut.dragging.value) settle = setTimeout(() => emit("close-up", closeUpView(at)), SETTLE_MS);
  },
  { immediate: true },
);
onBeforeUnmount(() => clearTimeout(settle));

const box = useTemplateRef<HTMLElement>("box");
let inView = false;
watch(
  [() => !!frame.value, () => cut.dragging.value],
  async () => {
    if (!frame.value) inView = false;
    if (!frame.value || cut.dragging.value || inView) return;
    inView = true;
    // On a phone the card opens below the map, off screen.
    await nextTick();
    box.value?.scrollIntoView?.({ block: "start" });
  },
  { immediate: true },
);

const closeup = useTemplateRef<HTMLElement>("closeup");

/** The cut as asked for when "Cut it" was pressed, waiting on the DM's choice of rooms. */
const pick = shallowRef<{ asked: Omit<CutRequest, "rooms">; buildings: PickBuilding[] } | null>(null);
const reading = ref(false);
let reads = 0;
/** Anything that changes what was asked about ends the step, and a read still on its way. */
function forgetPick() {
  reads += 1;
  reading.value = false;
  pick.value = null;
}
watch([frame, () => picture, () => cut.on.value], forgetPick, { flush: "sync" });
onBeforeUnmount(forgetPick);

async function make() {
  const at = frame.value;
  if (!at || disabled || reading.value || !name.value.trim()) return;
  const asked = { name: name.value.trim(), location_type: type.value, frame: { ...at } };
  const mine = ++reads;
  reading.value = true;
  const buildings = await buildingsAt(asked.frame);
  if (mine !== reads) return;
  reading.value = false;
  if (!buildings || disabled) return;
  if (buildings.length) pick.value = { asked, buildings };
  else finish({ ...asked, rooms: [] });
}

function finish(made: CutRequest) {
  emit("cut", made);
  cut.drop();
}

function submit(rooms: CutRequest["rooms"]) {
  if (pick.value && !disabled) finish({ ...pick.value.asked, rooms });
}

async function back() {
  forgetPick();
  await nextTick();
  closeup.value?.focus();
}

const ARROWS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function key(event: KeyboardEvent) {
  if (disabled || event.metaKey || event.ctrlKey || event.altKey) return;
  const arrow = ARROWS[event.key];
  if (arrow) {
    const step = event.shiftKey ? 5 : 1;
    cut.moveBy(arrow[0] * step, arrow[1] * step);
  } else if (event.key === "+" || event.key === "=") cut.setSquares(cut.squares.value + 2);
  else if (event.key === "-") cut.setSquares(cut.squares.value - 2);
  else if (event.key === "Enter") make();
  else if (event.key === "Escape") cut.drop();
  else return;
  // The page's own shortcuts must not take these too.
  event.preventDefault();
  event.stopPropagation();
}
</script>
