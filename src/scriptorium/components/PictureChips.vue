<template>
  <div
    v-if="spot"
    class="absolute z-10 flex -translate-x-full gap-1 p-2"
    :style="{ left: `${spot.left}px`, top: `${spot.top}px` }"
    role="toolbar"
    aria-label="Edit this picture"
    data-testid="picture-chips"
  >
    <AppButton
      v-for="chip in CHIPS"
      :key="chip.id"
      variant="ghost"
      size="icon-xs"
      :icon="chip.icon"
      :tooltip="chip.label"
      :aria-label="chip.label"
      :class="[CARD_OVERLAY_ACTION, 'text-white hover:text-white']"
      :data-testid="`picture-chip-${chip.id}`"
      @click="emit('open', chip.tool)"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * A small dark chip row on the selected picture, so the Illuminator is one click from the page instead
 * of at the bottom of the side panel. It sits in the scroll container the sheet lives in, so it scrolls
 * with the page, and it is placed from the picture's own on-screen box: the page is drawn at a transform
 * scale, so the chips stay at their own size and only follow the corner.
 */
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { CARD_OVERLAY_ACTION } from "@/components/common/controls/appButtonVariants";
import { IconCrop, IconFill, IconScissors, IconWand, IconWater, type AppIcon } from "@/lib/icons";
import type { WorkbenchTool } from "@/scriptorium/illuminator/useIlluminateWorkbench";

const { container, measure, shown, remeasure } = defineProps<{
  /** The scroll container the chips are placed in (it is the positioning context). */
  container: HTMLElement | null;
  /** The selected picture's box on screen, or null when it is not drawn. */
  measure: () => DOMRect | null;
  /** A picture is selected, can be edited, and the workbench is closed. */
  shown: boolean;
  /** Changes whenever the page may have moved (selection version, scale): measure again. */
  remeasure: unknown;
}>();

const emit = defineEmits<{
  /** `undefined` opens the workbench on the tool used last. */
  open: [tool: WorkbenchTool | undefined];
}>();

const CHIPS: { id: string; label: string; icon: AppIcon; tool: WorkbenchTool | undefined }[] = [
  { id: "illuminate", label: "Edit in the Illuminator", icon: IconWand, tool: undefined },
  { id: "crop", label: "Crop", icon: IconCrop, tool: "crop" },
  { id: "edges", label: "Edges", icon: IconScissors, tool: "edges" },
  { id: "grade", label: "Grade", icon: IconWater, tool: "grade" },
  { id: "wash", label: "Wash", icon: IconFill, tool: "wash" },
];

const spot = ref<{ left: number; top: number } | null>(null);

function place() {
  const box = container && shown ? measure() : null;
  if (!container || !box) {
    spot.value = null;
    return;
  }
  const c = container.getBoundingClientRect();
  // The picture's top-right corner, in the container's own scrolled coordinates.
  spot.value = { left: box.right - c.left + container.scrollLeft, top: box.top - c.top + container.scrollTop };
}

let frame = 0;
function schedule() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    place();
  });
}

watch(() => [container, shown, remeasure] as const, place, { flush: "post", immediate: true });
// The container is the parent's template ref, which may arrive after this mounts: listen whenever it is there.
watch(
  () => container,
  (el, _before, onCleanup) => {
    if (!el) return;
    el.addEventListener("scroll", schedule, { passive: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    observer?.observe(el);
    onCleanup(() => {
      el.removeEventListener("scroll", schedule);
      observer?.disconnect();
    });
  },
  { immediate: true },
);
onMounted(() => window.addEventListener("resize", schedule));
onBeforeUnmount(() => {
  window.removeEventListener("resize", schedule);
  if (frame) cancelAnimationFrame(frame);
});
</script>
