<template>
  <!--
    Overlays the map frame during a descent or ascent. It sits on top of the
    live LocationMap rather than replacing it, so the box it animates in is
    exactly the one the reader was already looking at — no measuring, and no
    size jump at the moment the motion starts.

    Opaque on purpose: underneath is the *departing* map, still at rest. Rising,
    that would show a stationary copy of the very image being shrunk away.

    On the filled table (`fill`, #1460 frame 01) a map's box is not the
    overlay's, so each layer places its map where the frame has it (or will
    have it), and the zoom is about the pin's point on screen.
  -->
  <div
    class="absolute inset-0 z-40 overflow-hidden bg-background"
    :class="overlayClass"
    aria-hidden="true"
  >
    <template v-if="fill">
      <template v-if="boxes">
        <div class="absolute inset-0 will-change-transform" :style="fromStyle">
          <div class="absolute left-0 top-0" :style="boxes.from">
            <MapStackImage :stack="plan.from" :visible="visibleLayers" />
          </div>
        </div>
        <div class="absolute inset-0 will-change-transform" :style="toStyle">
          <div class="absolute left-0 top-0" :style="boxes.to">
            <MapStackImage :stack="plan.to" :visible="visibleLayers" />
          </div>
        </div>
      </template>
    </template>

    <template v-else>
      <div
        class="absolute inset-0 flex items-start justify-center will-change-transform"
        :style="fromStyle"
      >
        <MapStackImage :stack="plan.from" :compact="compact" :visible="visibleLayers" />
      </div>

      <div
        class="absolute inset-0 flex items-start justify-center will-change-transform"
        :style="toStyle"
      >
        <MapStackImage :stack="plan.to" :compact="compact" :visible="visibleLayers" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from "vue";
import { storeToRefs } from "pinia";
import MapStackImage from "@/components/locations/map/MapStackImage.vue";
import {
  ZOOM_CROSSFADE_AT,
  ZOOM_DURATION_MS,
  ZOOM_PARENT_BLUR_PX,
  ZOOM_PARENT_SCALE,
  preloadStack,
} from "@/lib/locations/mapZoom";
import { prefersReducedMotion } from "@/lib/motion";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { ZoomPlan } from "@/lib/locations/mapZoom";
import type { Rect, Size } from "@/lib/locations/mapPose";

const { plan, settling = false, compact = false, fill } = defineProps<{
  plan: ZoomPlan;
  /** Must mirror what the caller passed LocationMap, or the handoff jumps. */
  compact?: boolean;
  /**
   * Set once the real map for the destination has mounted underneath. The
   * overlay then fades rather than cutting — which covers both the frame where
   * the new map has not yet painted, and the fact that two maps of different
   * aspect ratios do not occupy the same box. Cutting produced a visible jitter
   * between the animation landing and the real map appearing.
   */
  settling?: boolean;
  /**
   * The filled table: where the departing map sits now (`MapFrame.contentBox()`)
   * and where the destination will rest once its size is known.
   */
  fill?: { fromBox: Rect; toBoxFor: (natural: Size) => Rect };
}>();

const emit = defineEmits<{ done: [] }>();

const descending = plan.direction === "in";

// The same layer toggles `MapFrame` reads (#884), so a DM who has hidden the
// Drawing (or the Picture beneath it) sees that same choice honoured through
// the transition rather than a flash of a layer that isn't normally shown.
const { siteMapLayers } = storeToRefs(useLocationsUiStore());
const visibleLayers = computed(() => ({ picture: siteMapLayers.value.picture, drawing: siteMapLayers.value.drawing }));

/**
 * Both layers ride one locked trajectory (see ZOOM_CHILD_SCALE): everything on
 * screen grows by 7× descending and shrinks by 7× rising. Which image you see
 * is decided purely by the crossfade — never by the two moving differently.
 *
 *   descending  from = parent   1 → 7      to = child   1/7 → 1
 *   ascending   from = child    1 → 1/7    to = parent    7 → 1
 */
const parentScale = plan.scale ?? ZOOM_PARENT_SCALE;
const childScale = 1 / parentScale;
const fromScale = descending ? { start: 1, end: parentScale } : { start: 1, end: childScale };
const toScale = descending ? { start: childScale, end: 1 } : { start: parentScale, end: 1 };

/**
 * Blur tracks magnification rather than direction: whichever layer is currently
 * blown up is the one that would otherwise show its pixels. It also sells speed
 * at the moment the eye is moving fastest.
 */
const fromBlur = { start: 0, end: ZOOM_PARENT_BLUR_PX };
const toBlur = { start: ZOOM_PARENT_BLUR_PX, end: 0 };

// The zoom's fixed point: the pin on the maps themselves, or (on the filled
// table) its spot on screen, set once the boxes are known.
let origin = plan.origin;
const boxes = ref<{ from: Record<string, string>; to: Record<string, string> } | null>(null);

const overlayClass = computed(() => {
  if (!fill) return ["rounded-lg transition-opacity duration-200", settling ? "opacity-0" : "opacity-100"];
  // Invisible, not faded in, until both maps are placed: the live map is underneath.
  if (settling) return "transition-opacity duration-200 opacity-0";
  return boxes.value ? "opacity-100" : "opacity-0";
});

const fromStyle = ref<Record<string, string>>({
  transformOrigin: plan.origin,
  transform: `scale(${fromScale.start})`,
  filter: `blur(${fromBlur.start}px) saturate(1)`,
  opacity: "1",
});

const toStyle = ref<Record<string, string>>({
  transformOrigin: plan.origin,
  transform: `scale(${toScale.start})`,
  filter: `blur(${toBlur.start}px) saturate(0.6)`,
  opacity: "0",
});

let finishTimer: ReturnType<typeof setTimeout> | undefined;

function boxStyle(box: Rect, natural: Size): Record<string, string> {
  return {
    width: `${natural.width}px`,
    transform: `translate(${box.x}px, ${box.y}px) scale(${box.width / natural.width})`,
    transformOrigin: "0 0",
  };
}

/** Places both maps for the filled table. False when either cannot be measured. */
async function placeBoxes(table: NonNullable<typeof fill>): Promise<boolean> {
  const [from, to] = await Promise.all([preloadStack(plan.from), preloadStack(plan.to)]);
  if (!from || !to) return false;
  const toBox = table.toBoxFor(to);
  // The pin is on the parent's map: the departing one going in, the arriving one going out.
  const parent = descending ? table.fromBox : toBox;
  origin = `${parent.x + plan.anchor.x * parent.width}px ${parent.y + plan.anchor.y * parent.height}px`;
  fromStyle.value = { ...fromStyle.value, transformOrigin: origin };
  toStyle.value = { ...toStyle.value, transformOrigin: origin };
  boxes.value = { from: boxStyle(table.fromBox, from), to: boxStyle(toBox, to) };
  return true;
}

onMounted(async () => {
  // A viewer who has asked for less motion gets the destination, not a shortened
  // version of the journey — the point of the setting is that nothing flies at
  // them, and a fast zoom is still a zoom.
  if (prefersReducedMotion()) {
    emit("done");
    return;
  }

  // Decode the destination first: a crossfade onto an undecoded image flashes
  // white on precisely the frame the eye is tracking.
  if (fill) {
    if (!(await placeBoxes(fill))) {
      emit("done");
      return;
    }
  } else {
    await preloadStack(plan.to);
  }
  // Two frames, not one. A single rAF can still coalesce with the initial paint
  // in some engines, and the transition then has no start value to move from —
  // the element simply appears at its end state and the motion is lost.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const crossfadeDelay = Math.round(ZOOM_DURATION_MS * ZOOM_CROSSFADE_AT);
      const fadeMs = Math.round(ZOOM_DURATION_MS * 0.35);

      /*
       * One curve, one duration, no delay — for BOTH layers' transforms.
       *
       * This is what keeps the two images locked at `child = parent / 7` for
       * the whole flight, so the crossfade can happen mid-motion without the
       * scenery jumping. Giving the departing and arriving layers different
       * easings (an "accelerate away, decelerate in" flourish) breaks the lock
       * even though each curve looks reasonable on its own. Only opacity is
       * allowed to differ.
       */
      const move = `transform ${ZOOM_DURATION_MS}ms cubic-bezier(0.45, 0, 0.55, 1)`;
      const sharpen = `filter ${ZOOM_DURATION_MS}ms cubic-bezier(0.45, 0, 0.55, 1)`;

      fromStyle.value = {
        transformOrigin: origin,
        transform: `scale(${fromScale.end})`,
        filter: `blur(${fromBlur.end}px) saturate(0.6)`,
        opacity: "0",
        transition: `${move}, ${sharpen}, opacity ${fadeMs}ms ease-out ${crossfadeDelay}ms`,
      };

      toStyle.value = {
        transformOrigin: origin,
        transform: `scale(${toScale.end})`,
        filter: `blur(${toBlur.end}px) saturate(1)`,
        opacity: "1",
        transition: `${move}, ${sharpen}, opacity ${fadeMs}ms ease-out ${crossfadeDelay}ms`,
      };

      // Driven by a timer rather than transitionend: each layer owns several
      // transitions, and a dropped or interrupted one would strand the overlay
      // on screen with no way forward.
      finishTimer = setTimeout(() => emit("done"), ZOOM_DURATION_MS + 40);
    });
  });
});

onBeforeUnmount(() => clearTimeout(finishTimer));
</script>
