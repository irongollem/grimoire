<template>
  <section ref="box" class="flex scroll-mt-20 flex-col gap-3" aria-labelledby="make-place-title">
    <div class="flex items-center justify-between gap-2">
      <h2 id="make-place-title" class="text-label-lg">Make this a place</h2>
      <AppButton variant="link" size="sm" label="Cancel" @click="emit('cancel')" />
    </div>

    <canvas
      ref="closeup"
      :width="CROP.width"
      :height="CROP.height"
      class="aspect-5/2 w-full cursor-crosshair rounded-md border border-border"
      role="img"
      aria-label="Close-up of what you tapped"
      @click="pickNear"
    />
    <p class="text-caption text-muted-foreground">Not this one? Tap its neighbour here or on the map.</p>

    <div class="flex flex-col gap-1">
      <label for="make-place-name" class="text-label-lg">Name</label>
      <div class="flex items-center gap-2">
        <AppInput id="make-place-name" v-model="name" size="md" class="min-w-0 flex-1" @update:model-value="typed = true" />
        <AppButton
          variant="outline"
          size="icon-sm"
          :icon="IconDice"
          aria-label="Roll another name"
          tooltip="Roll another name"
          @click="rollName"
        />
      </div>
    </div>

    <div class="flex flex-col gap-1" role="group" aria-labelledby="make-place-kind">
      <p id="make-place-kind" class="text-label-lg">Kind of place</p>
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
          @click="choose(option)"
        />
      </div>
    </div>

    <div class="flex flex-col gap-1">
      <label for="make-place-since" class="text-label-lg">Stands since</label>
      <AppInput id="make-place-since" v-model="since" type="number" size="md" @change="boundSince" />
      <p class="text-caption text-muted-foreground">Leave empty if it has always been here.</p>
    </div>

    <p class="text-caption text-muted-foreground">
      It goes inside {{ parentName }}, with its pin on this roof. Players don't see its name until you reveal it.
    </p>
    <AppButton
      variant="outline"
      size="md"
      class="justify-center"
      :icon="IconLocation"
      label="Make it a place"
      :disabled="disabled || !name.trim()"
      @click="make"
    />
    <p class="text-caption text-muted-foreground">Saved when you keep the map.</p>
  </section>
</template>

<script setup lang="ts">
/**
 * The card for a building or landmark tapped with the Places tool (#1456, decision 8). It only fills in the new
 * place; `usePlacePins` holds it until Keep.
 */
import { nextTick, ref, useTemplateRef, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { IconDice, IconLocation } from "@/lib/icons";
import { randomSeed } from "@/lib/utils";
import { MADE_PLACE_TYPES, rollPlaceName, type MadePlaceType, type PlaceTarget } from "@/mapwright/lib/place/madePlace";
import { MAX_YEAR } from "@/mapwright/lib/townYears";
import type { Point, View } from "@/mapwright/public/types";
import { LOCATION_TYPE_LABELS } from "@/types/location.types";

/** The close-up's own pixels, and the least ground it shows across. */
const CROP = { width: 600, height: 240, metres: 90 } as const;

const {
  target,
  sheet,
  view,
  picture,
  parentName,
  disabled = false,
} = defineProps<{
  target: PlaceTarget;
  /** The map on screen, which the close-up is cut from. */
  sheet: HTMLCanvasElement | null;
  view: View;
  /** Changes when the map is drawn again, so the close-up is cut again. */
  picture: unknown;
  parentName: string;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  make: [place: { name: string; location_type: MadePlaceType; era_start: number | null }];
  cancel: [];
  /** A tap in the close-up, in the recipe's metres. */
  pick: [at: Point, slop: number];
}>();

const type = ref<MadePlaceType>("building");
const name = ref("");
const since = ref<string | number>("");
/** A name the DM typed is not rolled over by a change of kind. */
const typed = ref(false);

function rollName() {
  name.value = rollPlaceName(type.value, randomSeed());
  typed.value = false;
}

function choose(next: MadePlaceType) {
  type.value = next;
  if (!typed.value && !target.name) rollName();
}

/** The nearest year that can be stored: the column is a 32-bit integer and the calendar far smaller. */
const storedYear = (typed: string | number) => Math.max(-MAX_YEAR, Math.min(MAX_YEAR, Math.trunc(Number(typed))));

function boundSince() {
  if (since.value !== "") since.value = storedYear(since.value);
}

function make() {
  const year = since.value === "" ? Number.NaN : storedYear(since.value);
  emit("make", { name: name.value.trim(), location_type: type.value, era_start: Number.isFinite(year) ? year : null });
}

const closeup = useTemplateRef<HTMLCanvasElement>("closeup");
/** Metres across the close-up: enough to show the neighbours of the largest thing tapped. */
function span(): number {
  const xs = target.rings.flat().map(([x]) => x);
  return Math.max(CROP.metres, xs.length ? (Math.max(...xs) - Math.min(...xs)) * 4 : 0);
}

function cut() {
  const canvas = closeup.value;
  const context = canvas?.getContext("2d");
  if (!canvas || !context || !sheet) return;
  const perMetre = sheet.width / view.width;
  const across = span();
  const down = (across * CROP.height) / CROP.width;
  const left = (target.at[0] - across / 2 - view.cx) * perMetre + sheet.width / 2;
  const top = (target.at[1] - down / 2 - view.cy) * perMetre + sheet.height / 2;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(sheet, left, top, across * perMetre, down * perMetre, 0, 0, canvas.width, canvas.height);
  const scale = canvas.width / across;
  context.strokeStyle = getComputedStyle(canvas).getPropertyValue("--color-violet-800") || "#5b21b6";
  context.lineWidth = 5;
  context.lineJoin = "round";
  for (const ring of target.rings) {
    context.beginPath();
    for (const [x, y] of ring) context.lineTo((x - target.at[0]) * scale + canvas.width / 2, (y - target.at[1]) * scale + canvas.height / 2);
    context.closePath();
    context.stroke();
  }
}

function pickNear(event: MouseEvent) {
  const rect = closeup.value?.getBoundingClientRect();
  if (!rect?.width) return;
  const perPixel = span() / rect.width;
  emit(
    "pick",
    [
      target.at[0] + (event.clientX - rect.left - rect.width / 2) * perPixel,
      target.at[1] + (event.clientY - rect.top - rect.height / 2) * perPixel,
    ],
    6 * perPixel,
  );
}

const box = useTemplateRef<HTMLElement>("box");
watch(
  () => target.id,
  async () => {
    type.value = "building";
    since.value = "";
    typed.value = false;
    if (target.name) name.value = target.name;
    else rollName();
    // On a phone the card opens below the map, off screen.
    await nextTick();
    box.value?.scrollIntoView?.({ block: "nearest" });
  },
  { immediate: true },
);
watch([() => target, () => sheet, () => view, () => picture], cut, { flush: "post" });
watch(closeup, cut, { flush: "post" });
</script>
