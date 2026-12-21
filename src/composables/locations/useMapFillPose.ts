import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Ref } from "vue";
import {
  NO_INSETS,
  centreOn,
  clampPose,
  freeRect,
  restPose,
  scaleBounds,
  shiftWithFree,
  type Insets,
  type MapRest,
  type Point,
  type Pose,
  type Rect,
} from "@/lib/locations/mapPose";

/**
 * `MapFrame`'s fill mode (#1460, frames 01 and 05): aims the map inside the
 * part of the frame no card covers, and keeps it aimed as the cards, the
 * picked pin and the window change. Inert while `fill` is off. The pose refs
 * belong to the frame, whose gestures write them too; math in `mapPose.ts`.
 */
export function useMapFillPose(options: {
  fill: () => boolean;
  frame: Ref<HTMLElement | null>;
  scale: Ref<number>;
  tx: Ref<number>;
  ty: Ref<number>;
  naturalWidth: Ref<number>;
  naturalHeight: Ref<number>;
  free: () => Insets | undefined;
  rest: () => MapRest;
  focus: () => Point | null | undefined;
}) {
  const { fill, frame, scale, tx, ty, naturalWidth, naturalHeight } = options;

  const frameSize = ref({ width: 0, height: 0 });
  /** The map has been placed; until then the frame keeps it invisible. */
  const aimed = ref(false);
  /** Off for the frame in which the first aim lands, so it does not fly in. */
  const settled = ref(false);

  const free = computed(() => freeRect(frameSize.value, options.free() ?? NO_INSETS));
  /** The free rect the current pose was placed in: what the next change is measured from. */
  let placedIn: Rect = free.value;
  const natural = () => ({ width: naturalWidth.value, height: naturalHeight.value });
  const current = (): Pose => ({ scale: scale.value, x: tx.value, y: ty.value });

  function apply(pose: Pose) {
    scale.value = pose.scale;
    tx.value = pose.x;
    ty.value = pose.y;
  }

  function readFrame() {
    const rect = frame.value?.getBoundingClientRect();
    if (rect) frameSize.value = { width: rect.width, height: rect.height };
  }

  /** Back to the resting view, centred on the picked pin if there is one. */
  function fit() {
    if (!naturalWidth.value || !frameSize.value.width || !frameSize.value.height) return;
    placedIn = free.value;
    apply(restPose(natural(), frameSize.value, placedIn, options.rest(), options.focus()));
    aimed.value = true;
  }

  let settleFrame = 0;
  function aim() {
    if (!fill() || aimed.value) return;
    readFrame();
    fit();
    if (!aimed.value) return;
    cancelAnimationFrame(settleFrame);
    // Two frames: one would re-enable the transition before the first pose is styled.
    settleFrame = requestAnimationFrame(() => {
      settleFrame = requestAnimationFrame(() => { settled.value = true; });
    });
  }

  function reset() {
    cancelAnimationFrame(settleFrame);
    aimed.value = false;
    settled.value = false;
  }

  function clamp(scaleValue: number, x: number, y: number): { tx: number; ty: number } {
    if (!aimed.value) return { tx: x, ty: y };
    const pose = clampPose({ scale: scaleValue, x, y }, natural(), free.value);
    return { tx: pose.x, ty: pose.y };
  }

  function bounds() {
    if (!aimed.value) return { min: scale.value, max: scale.value };
    return scaleBounds(natural(), frameSize.value, free.value, options.rest());
  }

  // Compared by value: a parent that rebuilds an equal inset or focus object
  // must not move a map the DM has panned by hand.
  watch(free, (after) => {
    if (!aimed.value) return;
    const before = placedIn;
    if (after.x === before.x && after.y === before.y && after.width === before.width && after.height === before.height) return;
    const focus = options.focus();
    const moved = focus ? centreOn(focus, natural(), scale.value, after) : shiftWithFree(current(), before, after);
    placedIn = after;
    apply(clampPose(moved, natural(), after));
  });

  watch(
    () => {
      const focus = options.focus();
      return focus ? `${focus.x},${focus.y}` : null;
    },
    () => {
      const focus = options.focus();
      if (aimed.value && focus) apply(centreOn(focus, natural(), scale.value, free.value));
    },
  );

  let observer: ResizeObserver | null = null;
  onMounted(() => {
    if (!fill() || !frame.value) return;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        readFrame();
        aim();
      });
      observer.observe(frame.value);
    }
    // A blank grid reports its size before the frame element exists.
    aim();
  });
  onBeforeUnmount(() => {
    observer?.disconnect();
    cancelAnimationFrame(settleFrame);
  });

  return { aimed, settled, free, fit, measured: aim, reset, clamp, bounds };
}
