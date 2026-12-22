<template>
  <!--
    Map frame: clipped viewport that the inner map transforms inside of.
    `touch-action: none` lets us capture multi-finger pinch gestures
    locally instead of the browser zooming the whole viewport. Single-
    finger drag is handled manually (only when zoomed in) so regular taps
    still reach pins. When `scale === 1`, touch-action is relaxed to
    `pan-y` so users can still scroll the page by swiping through the
    map area.
  -->
  <!--
    `touch-action: none` applies unconditionally: the browser's default
    pinch-to-zoom on `pan-y` isn't reliably disabled on all engines, so we
    have to opt out entirely for pinch to reach our handlers. Users can
    still scroll the page by swiping around the map card.
  -->
  <!--
    `fill` (#1460, frames 01 and 05) makes the frame the whole table: the map is
    aimed inside what the floating cards leave free (`useMapFillPose`), pans at
    any scale and past its own edge, and a plain wheel zooms it.
  -->
  <div
    ref="mapFrame"
    class="select-none bg-muted/30 overflow-hidden"
    :class="[
      fill ? 'absolute inset-0' : 'relative rounded-lg border border-border',
      placing ? 'cursor-crosshair' : '',
      (fill || scale > 1.01) && !placing ? (isGesturing ? 'cursor-grabbing' : 'cursor-grab') : '',
    ]"
    style="touch-action: none;"
    @pointerdown="onFramePointerDown"
    @pointermove="onFramePointerMove"
    @pointerup="onFramePointerUp"
    @pointercancel="onFramePointerUp"
    @wheel="onFrameWheel"
  >
    <!-- Inner div sizes to image natural width; mx-auto centers it.
         Zoom/pan applied via translate + scale around origin (0,0). -->
    <div
      ref="mapContainer"
      :class="containerClass"
      :style="containerStyle"
      @click="emit('container-click')"
    >
      <!--
        The map stack (#884): Picture, Drawing, or a blank grid, whichever
        applies. Sizing comes from the shared constants inside
        `MapStackImage` itself, not literals here — the Atlas zoom overlay
        renders the same stack through the same component and must match
        exactly, or the handoff between the two visibly jumps.
      -->
      <MapStackImage
        v-if="!imageFailed"
        :stack="stack"
        :compact="compact && !fill"
        :visible="{ picture: siteMapLayers.picture, drawing: siteMapLayers.drawing }"
        @measured="onMeasured"
        @failed="onImageError"
      />

      <!--
        Quiet placeholder for a map that failed to load (#828) — a deleted
        asset, a CDN blip, an offline client. This is a missing picture, not a
        crash: no retry button, no toast, no error colour. `w-full` on the
        container (above) keeps this at a sane, fixed-aspect footprint instead
        of collapsing to the browser's tiny broken-image glyph, so surrounding
        layout doesn't jump.
      -->
      <div
        v-else
        class="flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border bg-muted/20 text-muted-foreground aspect-video w-full"
        :class="compact && !fill ? MAP_IMAGE_COMPACT_SIZING : ''"
      >
        <IconMap class="h-7 w-7" aria-hidden="true" />
        <span class="text-caption italic">Map unavailable</span>
      </div>

      <!--
        Overlay content (pins, region shapes, click-to-place catchers, …)
        renders here, inside the transformed container, so it inherits zoom
        the same way the image does — a child positioned with `%` coordinates
        stays anchored to the picture at any scale without knowing `scale`
        itself.

        Deliberately withheld while `imageFailed` — do NOT "restore" this for
        the failure branch. Every consumer (pins, traced regions, the
        player's explored-room overlay) positions itself in image *fractions*
        against `imageNaturalWidth`/`imageNaturalHeight` below, which stay 0
        when the image never loaded. Rendering the slot against unmeasured
        dimensions doesn't give you "overlays, but a bit off" — it gives you
        overlays computed from zero, which is worse than no overlay at all.
      -->
      <slot v-if="!imageFailed" />
    </div>

    <!-- On the untransformed frame so it stays put under pan/zoom; left because the zoom controls hold bottom-right.
         Keyed to the Picture (scan or AI render) — the Drawing is the DM's own bake. -->
    <template v-if="siteMapLayers.picture && !imageFailed">
      <!-- In fill mode the frame's corners are under the cards, so the label sits in the free rect's. -->
      <div
        v-if="fill"
        class="pointer-events-none absolute"
        :style="{ left: `${freeArea.x}px`, top: `${freeArea.y}px`, width: `${freeArea.width}px`, height: `${freeArea.height}px` }"
      >
        <AiImageBadge :src="stack.picture?.url" corner="left" class="pointer-events-auto" />
      </div>
      <AiImageBadge v-else :src="stack.picture?.url" corner="left" />
    </template>

    <!-- Zoom controls overlay (always-reachable; keyboard-accessible) -->
    <div v-if="controls" class="absolute bottom-2 right-2 z-30 flex flex-col gap-1">
      <AppButton
        variant="subtle"
        size="icon-sm"
        class="bg-card/90 shadow-lg backdrop-blur-sm"
        :disabled="atMaxScale"
        title="Zoom in"
        label="+"
        @click.stop="zoomBy(1.5)"
      />
      <AppButton
        variant="subtle"
        size="icon-sm"
        class="bg-card/90 shadow-lg backdrop-blur-sm"
        :disabled="atMinScale"
        title="Zoom out"
        label="−"
        @click.stop="zoomBy(1 / 1.5)"
      />
      <AppButton
        v-if="fill || scale > 1.01"
        variant="subtle"
        size="icon-sm"
        class="bg-card/90 shadow-lg backdrop-blur-sm"
        title="Reset zoom"
        label="↺"
        @click.stop="fit"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import AiImageBadge from "@/components/common/ai/AiImageBadge.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import MapStackImage from "@/components/locations/map/MapStackImage.vue";
import { useMapFillPose } from "@/composables/locations/useMapFillPose";
import { IconMap } from "@/lib/icons";
import { MAP_IMAGE_COMPACT_SIZING } from "@/lib/locations/mapZoom";
import { boxOf, type Insets, type MapRest, type Point, type Rect } from "@/lib/locations/mapPose";
import type { MapStack } from "@/lib/locations/mapStack";
import { useLocationsUiStore } from "@/stores/ui/locations";

const { stack, compact, placing = false, fill = false, free, rest = "cover", focus = null, reveal = null, controls = true } = defineProps<{
  stack: MapStack;
  /** Cap map height at ~800px with scroll (useful for very tall portrait maps). */
  compact?: boolean;
  /**
   * An overlay (the pins layer's click-to-place catcher today) wants clicks
   * routed to itself rather than to pan/pinch. See `onFramePointerDown` for
   * why this has to skip pointer capture entirely rather than just being
   * "aware" of it.
   */
  placing?: boolean;
  /** Fill the parent edge to edge (#1460). Off, the frame sits in the page as a card. */
  fill?: boolean;
  /** Fill mode: what the floating cards and bars cover, in pixels from each edge. */
  free?: Insets;
  /** Fill mode: how the map rests. Cover for geography, contain for plans and blank grids. */
  rest?: MapRest;
  /** Fill mode: the image fraction to hold at the middle of the free rect (the picked pin). */
  focus?: Point | null;
  /** Fill mode: a point to bring into view, moving the map only if it is out of sight (the lit room of a plan). */
  reveal?: Point | null;
  /** The frame's own zoom buttons. Off where a map bar owns zooming. */
  controls?: boolean;
}>();

const { siteMapLayers } = storeToRefs(useLocationsUiStore());

const emit = defineEmits<{
  /**
   * A clean tap — pan and pinch have both been ruled out — carrying the
   * original pointerdown target. The frame has no notion of what that target
   * *is*; a slotted layer (pins today) inspects it and decides what to do.
   * The release point rides along (client coordinates) for a layer that acts
   * on *where* the tap landed, like the Atlas measuring tool dropping a
   * waypoint (#932).
   */
  tap: [target: EventTarget | null, clientX: number, clientY: number];
  /**
   * The transformed container received a plain click. This is the frame's
   * side of "clicking empty map background closes whatever's pinned open" —
   * the frame doesn't know what "pinned" means, so it just relays the click
   * and a slotted layer reacts.
   */
  "container-click": [];
}>();

const mapContainer = ref<HTMLElement | null>(null);
const mapFrame = ref<HTMLElement | null>(null);

// ── Pinch-zoom + pan ──────────────────────────────────────────────────────────
// Transform state: mapContainer is translated then scaled around origin (0,0).
// The frame clips with overflow-hidden so zooming stays inside the card.
const scale = ref(1);
const tx = ref(0);
const ty = ref(0);
const MIN_SCALE = 1;
const MAX_SCALE = 4;

// Active pointers on the map frame. Pinch needs 2, pan-drag uses 1.
const activePointers = new Map<number, { x: number; y: number }>();

// Baseline captured at the moment a 2-finger gesture starts. Pinch math
// anchors the pinch midpoint to its original map-space position so zoom
// feels natural (doesn't drift toward a corner).
// layoutOffsetX/Y: the container's position in the layout flow within the
// frame (the mx-auto centering margin). Stable during a gesture but must
// be captured because the corrected anchor formula subtracts it.
let pinchStart: {
  dist: number;
  midX: number;
  midY: number;
  layoutOffsetX: number;
  layoutOffsetY: number;
  scale: number;
  tx: number;
  ty: number;
} | null = null;

// Baseline for 1-finger drag-to-pan (only allowed when zoomed in).
let dragStart: { x: number; y: number; tx: number; ty: number; moved: boolean } | null = null;

// True while the user is actively mid-gesture — suppresses the transform
// transition so the map tracks the finger 1:1 instead of lagging behind.
const isGesturing = ref(false);

// Set when a pinch happened during the current gesture; used to swallow the
// ensuing synthetic click so we don't toggle a pin or drop a placement pin.
let didMultiPointerGesture = false;

/**
 * The container's position in the CSS layout flow, measured from the frame's
 * border box. With `mx-auto` this is the centering margin and is NOT zero.
 *
 * Read from layout (`offsetLeft`), never from `getBoundingClientRect()`. The
 * rect reports the transform as it is *drawn*, and while the 0.2s transform
 * transition is running that lags `tx`/`ty`, so subtracting `tx` from it leaves
 * the lag in the answer. A trackpad pinch sends a wheel event every frame, each
 * one landing mid-transition, and every anchor computed from that offset was
 * wrong by a different amount: the map shook as it zoomed.
 */
function layoutOffset(frame: HTMLElement, container: HTMLElement): { x: number; y: number } {
  return {
    x: container.offsetLeft + frame.clientLeft,
    y: container.offsetTop + frame.clientTop,
  };
}

/** The zoom range: fixed for a map in the page, measured from the table in fill mode. */
function scaleRange(): { min: number; max: number } {
  return fill ? fillPose.bounds() : { min: MIN_SCALE, max: MAX_SCALE };
}

function clampTranslate(scaleV: number, txV: number, tyV: number) {
  if (fill) return fillPose.clamp(scaleV, txV, tyV);
  const frame = mapFrame.value;
  const container = mapContainer.value;
  if (!frame || !container || scaleV <= 1) return { tx: 0, ty: 0 };
  const frameRect = frame.getBoundingClientRect();
  const { x: layoutX, y: layoutY } = layoutOffset(frame, container);
  const contentW = container.offsetWidth  * scaleV;
  const contentH = container.offsetHeight * scaleV;
  // Content left + tx must be ≤ 0 (frame left), right must be ≥ frameWidth.
  const clampAxis = (layoutOff: number, contentSize: number, frameSize: number, val: number) => {
    const minV = frameSize - layoutOff - contentSize;
    const maxV = -layoutOff;
    if (minV > maxV) return -layoutOff + (frameSize - contentSize) / 2; // center if content fits
    return Math.max(minV, Math.min(maxV, val));
  };
  return {
    tx: clampAxis(layoutX, contentW, frameRect.width,  txV),
    ty: clampAxis(layoutY, contentH, frameRect.height, tyV),
  };
}

function pointerMidpointInFrame(): { x: number; y: number } {
  const frameRect = mapFrame.value!.getBoundingClientRect();
  const [a, b] = [...activePointers.values()];
  return { x: (a.x + b.x) / 2 - frameRect.left, y: (a.y + b.y) / 2 - frameRect.top };
}

function pointerDistance(): number {
  const [a, b] = [...activePointers.values()];
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * The raw target a gesture started on, or null.
 *
 * A pin cannot act on its own `click`: the frame calls `setPointerCapture` on
 * pointerdown, and the browser then delivers the resulting click to the frame
 * instead of whatever was actually under the pointer — the same redirect the
 * placement overlay avoids by skipping capture (see `placing` above). Only
 * elements carrying `@pointerdown.stop` escape it.
 *
 * The frame doesn't know what a "pin" is — it just remembers this target and
 * hands it back in the `tap` event once a gesture resolves to a clean tap
 * (see `onFramePointerUp`). Whoever is slotted in decides what the target was.
 */
let pointerDownTarget: EventTarget | null = null;

/** Something that is dragged on its own (a pin being moved) must not take the map with it. */
function locksPan(target: EventTarget | null): boolean {
  return !!(target as HTMLElement | null)?.closest?.("[data-pan-lock]");
}

function onFramePointerDown(e: PointerEvent) {
  pointerDownTarget = e.target;

  // Accept all pointer types (touch, pen, mouse). Desktop mouse drag pans
  // when zoomed in, and DevTools mobile emulation / touch-simulation can
  // report either "mouse" or "touch" depending on the toolbar setting.
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  // In pin-placement mode, skip pointer capture entirely. setPointerCapture
  // causes the browser to redirect the resulting click event to mapFrame
  // instead of the placement overlay, so its click handler would never fire.
  if (placing) return;

  mapFrame.value?.setPointerCapture?.(e.pointerId);

  if (activePointers.size === 2) {
    // Start of a pinch — capture baseline including the container's layout
    // offset within the frame (mx-auto centering margin).
    const mid = pointerMidpointInFrame();
    const layout = layoutOffset(mapFrame.value!, mapContainer.value!);
    pinchStart = {
      dist: pointerDistance(),
      midX: mid.x,
      midY: mid.y,
      layoutOffsetX: layout.x,
      layoutOffsetY: layout.y,
      scale: scale.value,
      tx: tx.value,
      ty: ty.value,
    };
    dragStart = null;
    didMultiPointerGesture = true;
    isGesturing.value = true;
  } else if (activePointers.size === 1 && (fill || scale.value > 1.01) && !locksPan(e.target)) {
    // Single-finger pan only when zoomed in — otherwise a tap on empty map
    // would start a drag and eat the click that closes the pinned pin pill.
    // A filled frame pans at any scale; the 6px threshold below keeps a tap a tap.
    dragStart = { x: e.clientX, y: e.clientY, tx: tx.value, ty: ty.value, moved: false };
  }
}

function onFramePointerMove(e: PointerEvent) {
  if (!activePointers.has(e.pointerId)) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 2 && pinchStart) {
    const dist = pointerDistance();
    const mid = pointerMidpointInFrame();
    const { min, max } = scaleRange();
    const newScale = Math.max(min, Math.min(max, (pinchStart.scale * dist) / pinchStart.dist));
    // Keep the pinch midpoint's map-space position anchored under the current
    // finger midpoint. The formula accounts for layoutOffset (the mx-auto
    // margin that shifts the container away from the frame's top-left corner).
    // Without it the map drifts right when the container is centered.
    const lo = pinchStart.layoutOffsetX;
    const lt = pinchStart.layoutOffsetY;
    const ratio = newScale / pinchStart.scale;
    const newTx = mid.x - lo - (pinchStart.midX - lo - pinchStart.tx) * ratio;
    const newTy = mid.y - lt - (pinchStart.midY - lt - pinchStart.ty) * ratio;
    const clamped = clampTranslate(newScale, newTx, newTy);
    scale.value = newScale;
    tx.value = clamped.tx;
    ty.value = clamped.ty;
  } else if (activePointers.size === 1 && dragStart) {
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    if (!dragStart.moved && Math.hypot(dx, dy) > 6) {
      dragStart.moved = true;
      isGesturing.value = true;
    }
    if (dragStart.moved) {
      const clamped = clampTranslate(scale.value, dragStart.tx + dx, dragStart.ty + dy);
      tx.value = clamped.tx;
      ty.value = clamped.ty;
    }
  }
}

function onFramePointerUp(e: PointerEvent) {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) pinchStart = null;

  // If this gesture moved the map (pinch or drag-pan), the browser MAY fire
  // a synthetic click on the release point. Swallow it so we don't
  // accidentally toggle a pin or drop a placement pin. Use a named handler
  // with a timeout cleanup — `{ once: true }` would persist forever if the
  // click never fires (common for multi-touch gestures), eating the user's
  // next tap hours later. 300ms is well past any plausible synthetic click.
  if ((didMultiPointerGesture || dragStart?.moved) && activePointers.size === 0) {
    installClickSwallow();
  }

  // A clean tap — no pan, no pinch. Hand the original pointerdown target to
  // whoever is slotted in; they decide whether it means anything (was it a
  // pin? are we even in a mode that reacts to taps?) and, if they act on it,
  // call `swallowClick()` below to protect that action from the redirected
  // click that pointer capture still sends to this frame afterwards.
  if (activePointers.size === 0 && !didMultiPointerGesture && !dragStart?.moved) {
    emit("tap", pointerDownTarget, e.clientX, e.clientY);
  }

  if (activePointers.size === 0) {
    pointerDownTarget = null;
    dragStart = null;
    didMultiPointerGesture = false;
    isGesturing.value = false;
    // Clamp once more in case release left us off-bounds.
    const clamped = clampTranslate(scale.value, tx.value, ty.value);
    tx.value = clamped.tx;
    ty.value = clamped.ty;
  }
}

// The pending click swallow's teardown, so an unmount takes the listener and
// its timer with it (a timer left running fired after the page was gone).
let removeClickSwallow: (() => void) | null = null;

function installClickSwallow() {
  removeClickSwallow?.();
  const handler = (ce: Event) => {
    ce.stopImmediatePropagation();
    ce.preventDefault();
    remove();
  };
  // If no click arrives within 300ms, tear the listener down so it doesn't
  // persist and eat an unrelated later click.
  const timer = setTimeout(() => remove(), 300);
  function remove() {
    window.removeEventListener("click", handler, true);
    clearTimeout(timer);
    removeClickSwallow = null;
  }
  window.addEventListener("click", handler, true);
  removeClickSwallow = remove;
}
onBeforeUnmount(() => removeClickSwallow?.());

function zoomAt(factor: number, anchorX: number, anchorY: number) {
  const frame = mapFrame.value;
  const container = mapContainer.value;
  if (!frame || !container) return;
  const { x: lo, y: lt } = layoutOffset(frame, container);
  const { min, max } = scaleRange();
  const newScale = Math.max(min, Math.min(max, scale.value * factor));
  // Same anchor math as pinch: keep the map-space point under (anchorX,anchorY) fixed.
  const newTx = anchorX - lo - (anchorX - lo - tx.value) * (newScale / scale.value);
  const newTy = anchorY - lt - (anchorY - lt - ty.value) * (newScale / scale.value);
  const clamped = clampTranslate(newScale, newTx, newTy);
  scale.value = newScale;
  tx.value = clamped.tx;
  ty.value = clamped.ty;
}

function zoomBy(factor: number) {
  const frame = mapFrame.value;
  if (!frame) return;
  // +/- buttons zoom toward the frame's visible centre — the free rect's, when cards cover part of it.
  if (fill) {
    const area = freeArea.value;
    zoomAt(factor, area.x + area.width / 2, area.y + area.height / 2);
    return;
  }
  const rect = frame.getBoundingClientRect();
  zoomAt(factor, rect.width / 2, rect.height / 2);
}

function onFrameWheel(e: WheelEvent) {
  const frame = mapFrame.value;
  if (!frame) return;
  // Trackpad pinch-zoom arrives as a `wheel` event with `ctrlKey === true`
  // (a browser convention, fired even if no physical Ctrl is pressed).
  // Desktop users can also hold Ctrl/Cmd and scroll to zoom. Plain wheel is
  // ignored so normal page scrolling still works when the user's cursor
  // happens to be over the map. A filled frame has no page to scroll (the cards
  // are its siblings and scroll themselves), so there a plain wheel zooms.
  const pinch = e.ctrlKey || e.metaKey;
  if (!fill && !pinch) return;
  // CRITICAL: prevent the browser's default viewport-zoom for this gesture.
  // Without this, Mac Chrome zooms BOTH the map (via our handler) and the
  // page (via Chrome's built-in trackpad-pinch-to-zoom). Only prevent when
  // we're actually handling the event, so plain wheel scrolls still work.
  e.preventDefault();
  const rect = frame.getBoundingClientRect();
  const anchorX = e.clientX - rect.left;
  const anchorY = e.clientY - rect.top;
  // deltaY > 0 means scroll down (zoom out); negate and exponent-scale so
  // big deltas don't over-zoom on a single wheel tick.
  // A plain wheel notch is far larger than a pinch step, and Firefox counts it in lines.
  const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
  const factor = Math.exp(-delta * (pinch ? 0.01 : 0.002));
  zoomAt(factor, anchorX, anchorY);
}

function resetZoom() {
  scale.value = 1;
  tx.value = 0;
  ty.value = 0;
}

// ── Natural image size (#807, restacked #884) ─────────────────────────────
// Exposed so a slotted layer that needs image-space geometry (region cells,
// today) doesn't mount its own second image just to read
// naturalWidth/naturalHeight — this is the frame's own stack, and it is the
// only one rendering `stack.primary` (or the blank grid's synthetic size).
// Reset on every change of the primary layer's identity so a slower-loading
// replacement can't leave a stale size behind for the gap between the swap
// and the new `measured` event.
const imageNaturalWidth = ref(0);
const imageNaturalHeight = ref(0);

// True once the current primary layer has fired a `failed` event (#828) — a
// deleted asset, a CDN blip, an offline client. Drives the quiet placeholder
// above and is exposed below so a consumer with a better fallback (the
// player's explored-room list, today) can render one instead of nothing.
const imageFailed = ref(false);

function onMeasured(naturalWidth: number, naturalHeight: number) {
  imageNaturalWidth.value = naturalWidth;
  imageNaturalHeight.value = naturalHeight;
  imageFailed.value = false;
  fillPose.measured();
}

function onImageError() {
  imageFailed.value = true;
}

watch(
  () => stack.primary?.url ?? (stack.blank ? `blank:${stack.blank.cols}x${stack.blank.rows}` : null),
  () => {
    imageNaturalWidth.value = 0;
    imageNaturalHeight.value = 0;
    // A DM who fixes a broken URL shouldn't have to reload the page — a new
    // primary layer gets a fresh attempt, and the placeholder only comes
    // back if that attempt also errors.
    imageFailed.value = false;
    fillPose.reset();
  },
);

// ── Fill mode (#1460) ─────────────────────────────────────────────────────
const fillPose = useMapFillPose({
  fill: () => fill,
  frame: mapFrame,
  scale,
  tx,
  ty,
  naturalWidth: imageNaturalWidth,
  naturalHeight: imageNaturalHeight,
  free: () => free,
  rest: () => rest,
  focus: () => focus,
  reveal: () => reveal,
});
const freeArea = fillPose.free;

const atMaxScale = computed(() => scale.value >= scaleRange().max - 0.01);
const atMinScale = computed(() => scale.value <= scaleRange().min + 0.01);

const containerClass = computed(() => {
  if (!fill) return ["relative max-w-full mx-auto", imageFailed.value ? "w-full" : "w-fit"];
  return imageFailed.value ? "absolute inset-0 flex items-center justify-center p-8" : "absolute left-0 top-0";
});

const containerStyle = computed(() => {
  if (fill && imageFailed.value) return {};
  const style = {
    transform: `translate3d(${tx.value}px, ${ty.value}px, 0) scale(${scale.value})`,
    transformOrigin: "0 0",
    transition: isGesturing.value || (fill && !fillPose.settled.value) ? "none" : "transform 0.2s ease-out",
  };
  if (!fill) return style;
  // The map at its natural size, so `scale` is CSS pixels per image pixel.
  return {
    ...style,
    width: imageNaturalWidth.value ? `${imageNaturalWidth.value}px` : undefined,
    opacity: fillPose.aimed.value ? undefined : "0",
  };
});

/** Back to rest: the whole map in the page, or aimed again on the table. */
function fit() {
  if (fill) fillPose.fit();
  else resetZoom();
}

/** The box the map covers, in the frame's own pixels — where a travel zoom starts from. */
function contentBox(): Rect {
  const frame = mapFrame.value;
  const container = mapContainer.value;
  if (!frame || !container) return { x: 0, y: 0, width: 0, height: 0 };
  const layout = layoutOffset(frame, container);
  return boxOf(
    { scale: scale.value, x: layout.x + tx.value, y: layout.y + ty.value },
    fill
      ? { width: imageNaturalWidth.value, height: imageNaturalHeight.value }
      : { width: container.offsetWidth, height: container.offsetHeight },
  );
}

/**
 * Client coordinates → fraction (0..1, clamped) of the image, via the
 * transformed container's own on-screen box. `getBoundingClientRect()`
 * already reflects the current pan/zoom, so this needs no `scale` term of
 * its own.
 *
 * The single implementation `onPlacePin`, pin-drag repositioning, and
 * `MapRegionsLayer`'s `cellFromEvent` all share (#807) — previously
 * duplicated, `SiteMapView`'s canvas computed its own copy from
 * `canvas.getBoundingClientRect()` before that component was deleted.
 */
function toImageFraction(clientX: number, clientY: number): { x: number; y: number } | null {
  const container = mapContainer.value;
  if (!container) return null;
  const rect = container.getBoundingClientRect();
  const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
  return { x, y };
}

defineExpose({
  scale,
  /** The map's pan, in the frame's own pixels (read with `scale` to put an image point on screen). */
  tx,
  ty,
  toImageFraction,
  zoomBy,
  fit,
  contentBox,
  /** Exposed so a slotted layer can protect an action it just took (from a
   *  tap) against the synthetic click pointer capture still redirects here. */
  swallowClick: installClickSwallow,
  imageNaturalWidth,
  imageNaturalHeight,
  /** True while the map image has failed to load (#828). A parent with a
   *  better fallback than the frame's own quiet placeholder — the player's
   *  explored-room list, today — reads this to keep showing it. */
  imageFailed,
});
</script>
