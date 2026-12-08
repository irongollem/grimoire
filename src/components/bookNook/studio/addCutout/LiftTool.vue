<template>
  <div class="flex flex-col gap-3">
    <ol class="grid gap-2 text-caption text-muted-foreground sm:grid-cols-3">
      <li v-for="(step, i) in STEPS" :key="step" class="flex gap-2">
        <span class="text-label font-semibold text-foreground">{{ i + 1 }}</span>
        <span>{{ step }}</span>
      </li>
    </ol>

    <BrushMaskCanvas
      ref="canvasRef"
      :src="src"
      :busy="busy"
      viewport-label="The room's picture. Paint over the thing to lift with a pointer; scroll to move, pinch or Ctrl and scroll to zoom."
      failed-text="The room's picture could not be loaded."
      @change="onChange"
    />

    <label class="flex flex-col gap-1 text-label text-muted-foreground">
      What to lift (optional)
      <AppInput v-model="hint" block :disabled="busy" :maxlength="HINT_MAX" placeholder="the music box, not the table" />
    </label>

    <div class="flex flex-wrap items-center justify-between gap-2">
      <AppButton variant="ghost" size="sm" label="Back" :disabled="busy" @click="emit('back')" />
      <AppButton variant="primary" size="sm" :label="label" :loading="busy" :disabled="!usable" @click="lift" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import BrushMaskCanvas from "@/components/common/media/BrushMaskCanvas.vue";
import type { Rect } from "@/lib/bookNook/scene";

/**
 * Lift's first step: the room's picture, zoomable, with a brush to paint over the thing to take out and a few
 * words to say what it is. The painting itself is `BrushMaskCanvas`'s; this owns the steps, the words, and the
 * button, and the dialog owns the price, the credits and the model calls, and hears `lift` with the mask, its
 * bounds and the words.
 */
const { src, label, busy = false } = defineProps<{
  src: string;
  /** The button's words, price included ("Lift · 6 credits"). */
  label: string;
  busy?: boolean;
}>();

export interface LiftSelection {
  /** RGBA bytes of the whole picture at natural size; alpha above 0 is painted. */
  brush: { data: Uint8ClampedArray; width: number; height: number };
  bounds: Rect;
  hint: string | null;
}

const emit = defineEmits<{ lift: [selection: LiftSelection]; back: [] }>();

const STEPS = [
  "Paint over the thing you want. Hold Alt, or pick Eraser, to take paint away.",
  "Say what it is if your paint covers more than one thing.",
  "It becomes a cut-out of its own, and the gap behind it is painted in.",
];

/** Smallest painted area worth sending, in picture pixels. */
const MIN_SIDE = 16;
/** The server trims the words to this many characters. */
const HINT_MAX = 300;

const hint = ref("");
const canvasRef = ref<InstanceType<typeof BrushMaskCanvas> | null>(null);
const painted = ref<Rect | null>(null);

function onChange(change: { bounds: Rect | null }) {
  painted.value = change.bounds;
}

const usable = computed(() => !busy && !!painted.value && painted.value.w >= MIN_SIDE && painted.value.h >= MIN_SIDE);

function lift() {
  const picked = canvasRef.value?.selection();
  if (!picked || !usable.value) return;
  const words = hint.value.trim().slice(0, HINT_MAX);
  emit("lift", { ...picked, hint: words === "" ? null : words });
}
</script>
