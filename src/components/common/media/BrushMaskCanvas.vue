<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <SegmentedControl v-model="tool" :options="TOOLS" :disabled="busy" />
      <label class="flex items-center gap-2 text-label text-muted-foreground">
        Size
        <AppRange v-model="brushSize" :min="BRUSH_MIN" :max="BRUSH_MAX" :step="4" :disabled="busy" class="w-28" />
      </label>
      <div class="flex items-center gap-1">
        <AppButton variant="ghost" size="sm" :icon="IconZoomOut" aria-label="Zoom out" tooltip="Zoom out" :disabled="busy" @click="zoomTo('out')" />
        <span class="w-12 text-center text-caption tabular-nums text-muted-foreground" aria-live="polite">{{ zoomPercent }}%</span>
        <AppButton variant="ghost" size="sm" :icon="IconZoomIn" aria-label="Zoom in" tooltip="Zoom in" :disabled="busy" @click="zoomTo('in')" />
        <AppButton variant="ghost" size="sm" label="Fit" :disabled="busy" @click="zoomTo('fit')" />
      </div>
      <div class="flex items-center gap-1">
        <AppButton variant="ghost" size="sm" :icon="IconUndo" label="Undo" :disabled="busy || strokeCount === 0" @click="undo" />
        <AppButton variant="ghost" size="sm" label="Clear" :disabled="busy || strokeCount === 0" @click="clear" />
      </div>
    </div>

    <div
      ref="viewportEl"
      class="relative touch-none select-none overflow-hidden rounded-lg border border-border bg-muted/30"
      :class="[viewportClass, size && !failed ? 'cursor-none' : '']"
      role="group"
      :aria-label="viewportLabel"
      @pointerdown="handlers.onPointerDown"
      @pointermove="handlers.onPointerMove"
      @pointerup="handlers.onPointerUp"
      @pointercancel="handlers.onPointerUp"
      @pointerleave="handlers.onPointerLeave"
    >
      <p v-if="failed" class="p-6 text-body text-muted-foreground" role="alert">{{ failedText }}</p>
      <p v-else-if="!size" class="p-6 text-body text-muted-foreground">Loading the picture…</p>
      <div v-show="size && !failed" class="absolute left-0 top-0 origin-top-left" :style="stageStyle">
        <img v-if="shownArt(src)" :src="shownArt(src) ?? undefined" alt="" draggable="false" class="block h-full w-full" />
        <canvas ref="canvasEl" :width="size?.width ?? 1" :height="size?.height ?? 1" class="absolute inset-0 h-full w-full opacity-50" />
      </div>
      <div
        v-if="cursor && size && !panning && !spaceHeld"
        class="pointer-events-none absolute rounded-full border-2 border-tone-gold"
        :class="erasing ? 'border-dashed' : ''"
        :style="ringStyle"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppRange from "@/components/common/controls/AppRange.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import { BRUSH_MAX, BRUSH_MIN, useLiftCanvas } from "@/composables/bookNook/useLiftCanvas";
import { IconBrush, IconEraser, IconUndo, IconZoomIn, IconZoomOut } from "@/lib/icons";
import type { Size } from "@/lib/bookNook/liftGeometry";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { loadPicture } from "@/lib/loadPicture";
import type { Rect } from "@/lib/bookNook/scene";

/**
 * A zoomable picture with a brush and an eraser to paint a mask over it, in the picture's own pixels. It owns the
 * toolbar (brush, size, zoom, undo, clear), the viewport and the painting. The caller owns what the mask is for:
 * its words, its buttons, its minimum size, and the model calls. It reads the mask with `selection()` and hears
 * `change` whenever the painted area or stroke count moves, and `loaded` once the picture's size is known.
 */
const {
  src,
  viewportLabel,
  busy = false,
  failedText = "The picture could not be loaded.",
  viewportClass = "h-[58vh]",
} = defineProps<{
  src: string;
  /** The viewport's accessible label, which names the picture and what painting on it means. */
  viewportLabel: string;
  busy?: boolean;
  failedText?: string;
  /** Classes that size the viewport; it has no height of its own besides these. */
  viewportClass?: string;
}>();

const emit = defineEmits<{
  /** The painted area (null when nothing is painted) and how many strokes can be undone. */
  change: [change: { bounds: Rect | null; strokeCount: number }];
  /** The picture decoded; its natural size in pixels. */
  loaded: [size: Size];
}>();

const TOOLS = [
  { value: "brush", label: "Brush", icon: IconBrush },
  { value: "erase", label: "Eraser", icon: IconEraser },
] as const;

const { shownArt } = useHideAiArt();
const size = ref<Size | null>(null);
const failed = ref(false);
const viewportEl = ref<HTMLElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);

const { tool, brushSize, view, strokeCount, bounds, cursor, altHeld, panning, spaceHeld, zoomPercent, zoomTo, reset, undo, clear, selection, handlers } =
  useLiftCanvas({ viewport: viewportEl, canvas: canvasEl, natural: size, busy: () => busy });

watch(
  () => src,
  async (url) => {
    size.value = null;
    failed.value = false;
    try {
      const img = await loadPicture(url);
      size.value = { width: img.naturalWidth, height: img.naturalHeight };
      // The canvas takes its new size from the template first; only then can it be cleared and fitted.
      await nextTick();
      reset();
      emit("loaded", size.value);
    } catch {
      failed.value = true;
    }
  },
  { immediate: true },
);

watch([bounds, strokeCount], () => emit("change", { bounds: bounds.value, strokeCount: strokeCount.value }));

const erasing = computed(() => tool.value === "erase" || altHeld.value);
const stageStyle = computed(() => ({
  width: `${(size.value?.width ?? 0) * view.value.scale}px`,
  height: `${(size.value?.height ?? 0) * view.value.scale}px`,
  transform: `translate(${view.value.tx}px, ${view.value.ty}px)`,
}));
const ringStyle = computed(() => ({
  width: `${brushSize.value}px`,
  height: `${brushSize.value}px`,
  left: `${(cursor.value?.x ?? 0) - brushSize.value / 2}px`,
  top: `${(cursor.value?.y ?? 0) - brushSize.value / 2}px`,
}));

defineExpose({ selection });
</script>
