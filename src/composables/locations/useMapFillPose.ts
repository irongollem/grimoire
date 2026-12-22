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

/** How far inside the free rect a revealed point must be to count as in sight, in px. */
const REVEAL_MARGIN = 24;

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
  /** A point to bring into view without recentring: the lit room of a plan that already fits. */
  reveal?: () => Point | null | undefined;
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

  /** The pose `fit` placed, until a gesture or a card moves the map off it. */
  let restedAt: Pose | null = null;
  const same = (a: Pose, b: Pose) => Math.abs(a.scale - b.scale) < 1e-6 && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;

  /** Returns whether the frame's size changed. */
  function readFrame(): boolean {
    const rect = frame.value?.getBoundingClientRect();
    if (!rect) return false;
    const changed = rect.width !== frameSize.value.width || rect.height !== frameSize.value.height;
    if (changed) frameSize.value = { width: rect.width, height: rect.height };
    return changed;
  }

  /** Back to the resting view, centred on the picked pin if there is one. */
  function fit() {
    if (!naturalWidth.value || !frameSize.value.width || !frameSize.value.height) return;
    placedIn = free.value;
    apply(restPose(natural(), frameSize.value, placedIn, options.rest(), options.focus()));
    restedAt = current();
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
    restedAt = null;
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
    // A map that sat at rest still sits at rest in its new room.
    if (restedAt && same(current(), restPose(natural(), frameSize.value, after, options.rest(), focus))) restedAt = current();
    else restedAt = null;
  });

  // How the map rests changed under it (a phone's Place all shows the whole picture, #1460 frame 30): it is aimed
  // again at the new rest, and again at the old one when it changes back.
  watch(() => options.rest(), () => { if (aimed.value) fit(); }, { flush: "post" });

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

  // A room picked on a plan that fits the free rect is lit where it stands; the map moves only if the room is
  // out of sight, or at the free rect's edge, and then it is centred as a pin is.
  watch(
    () => {
      const at = options.reveal?.();
      return at ? `${at.x},${at.y}` : null;
    },
    () => {
      const at = options.reveal?.();
      if (!aimed.value || !at) return;
      const centre = centreOn(at, natural(), scale.value, free.value);
      const onScreen = { x: tx.value + at.x * naturalWidth.value * scale.value, y: ty.value + at.y * naturalHeight.value * scale.value };
      const rect = free.value;
      const inside =
        onScreen.x >= rect.x + REVEAL_MARGIN && onScreen.x <= rect.x + rect.width - REVEAL_MARGIN &&
        onScreen.y >= rect.y + REVEAL_MARGIN && onScreen.y <= rect.y + rect.height - REVEAL_MARGIN;
      if (!inside) apply(clampPose(centre, natural(), free.value));
    },
  );

  let observer: ResizeObserver | null = null;
  onMounted(() => {
    if (!fill() || !frame.value) return;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        // The layout settles while the page loads, so the frame is often not its final size when the map is first
        // aimed. A map still at rest follows the frame to its real size; one the DM has moved stays where it is.
        const atRest = aimed.value && restedAt !== null && same(current(), restedAt);
        const resized = readFrame();
        if (atRest && resized) fit();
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
