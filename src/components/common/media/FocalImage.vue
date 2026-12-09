<template>
  <div
    ref="rootRef"
    v-bind="$attrs"
    :class="[
      'w-full h-full',
      format === 'token' && 'rounded-full overflow-hidden',
      format === 'square' && 'overflow-hidden',
      isZoomed(zoom) && 'relative overflow-hidden',
      aiBadge && !isPositioned && 'relative',
      lightbox && shownSrc && !hidden && (lightboxPending ? 'cursor-progress' : 'cursor-zoom-in'),
    ]"
    @click="handleImageClick"
  >
    <img
      v-if="!hidden && shownSrc"
      ref="imgRef"
      :src="displaySrc"
      :alt="alt ?? ''"
      :class="isClipped ? 'w-full' : 'w-full h-full object-cover'"
      :style="imageStyle"
      :loading="print ? 'eager' : 'lazy'"
      @load="onLoad"
      @error="onError"
    />
    <!-- The same two modes as the real image above. A placeholder taller than
         its frame (every portrait placeholder in a party card or a wide row)
         goes clipped, and applyFocalPoint then moves translateY, not
         object-position — so a placeholder pinned to `h-full object-cover`
         ignored its admin focal point entirely and showed its default crop. -->
    <img
      v-else-if="!hidden && !waitingOnAiCheck && placeholder"
      ref="placeholderImgRef"
      :src="placeholder"
      :alt="alt ?? ''"
      :class="isClipped ? 'w-full opacity-40' : 'w-full h-full object-cover opacity-40'"
      :style="imageStyle"
      loading="lazy"
      @load="onPlaceholderLoad"
    />
    <AiImageBadge v-if="!hidden && aiBadge && shownSrc" :src="shownSrc" :corner="aiBadge" :class="aiBadgeClass" />
  </div>
  <ImageLightbox
    v-if="lightbox"
    :src="lightboxSrc"
    :alt="alt ?? undefined"
    :origin="lightboxOrigin"
    @close="closeLightbox"
  />
</template>

<script setup lang="ts">
import { safeLocalStorage } from "@/lib/safeLocalStorage";
import { ref, computed, watch, onBeforeUnmount, useAttrs, type CSSProperties } from "vue";
import smartcrop from "smartcrop";
import { backfillVariants, type VariantWidth } from "@/lib/storage";
import ImageLightbox from "@/components/common/overlays/ImageLightbox.vue";
import AiImageBadge from "@/components/common/ai/AiImageBadge.vue";
import type { ModalOrigin } from "@/lib/modalOrigin";
import { focalZoomFrame, isZoomed, type FocalZoomFrame } from "@/components/common/media/focalZoom";
import { useLowArt } from "@/composables/useLowArt";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { initPlaceholderFocalPoints, getPlaceholderFocalPoint } from "@/lib/placeholderFocalPoints";

export type ImageFormat = "portrait" | "landscape" | "token" | "square";

defineOptions({ inheritAttrs: false });

// Target crop ratios passed to smartcrop — should match the display context:
//   portrait  → playing card back  (63 × 88 mm ≈ 2:3)
//   landscape → MTG art box        (63 × 28 mm ≈ 9:4)
//   token     → circular token     (1:1)
const FORMAT_TARGETS: Record<ImageFormat, { width: number; height: number }> = {
  portrait: { width: 2, height: 3 },
  landscape: { width: 9, height: 4 },
  token: { width: 1, height: 1 },
  square: { width: 1, height: 1 },
};

// Default object-position before the focal point is resolved
const FORMAT_DEFAULTS: Record<ImageFormat, string> = {
  portrait: "50% 25%",
  landscape: "50% 40%",
  token: "50% 25%",
  square: "50% 25%",
};

// Bump when analysis logic or cache format changes
const CACHE_PREFIX = "focal_v3:";

// Vue 3.5 destructured defaults; the rest stays a reactive `props` for every other read.
const { zoom = 1, zoomAnchorY = 0.5, aiBadgeClass, ...props } = defineProps<{
  src?: string | null;
  alt?: string;
  format: ImageFormat;
  /** Manual override — when set, skips smartcrop entirely. Values are 0–100 percentages of the source image. */
  focalPoint?: { x: number; y: number } | null;
  /** Override the default variant width for this format. Use 600 for large detail-view portraits. */
  renderWidth?: VariantWidth;
  /** When true, skip variant URL derivation and serve the full-resolution original.
   *  Use this in Card Forge where images are printed at ~300 DPI. */
  print?: boolean;
  /** When true, clicking the image opens a full-resolution lightbox overlay. */
  lightbox?: boolean;
  /** Fallback image URL shown (dimmed) when src is null/undefined. */
  placeholder?: string;
  /** Scale the image by this factor around the focal point (the point stays where
   *  centring put it). 1 = no zoom and no transform at all. */
  zoom?: number;
  /** Where the zoomed focal point lands, as a fraction (0..1) of the container height. */
  zoomAnchorY?: number;
  /** Shows the "AI" chip over the image (when it has a provenance record), in this bottom
   *  corner. Absent = no chip. The chip lives inside the root, so the root becomes `relative`
   *  and any clamp (`max-h-* overflow-hidden`) stays on the same element that detects clipping. */
  aiBadge?: "left" | "right";
  /** Extra classes for the chip, to lift it over a footer strip (e.g. `bottom-9!`). */
  aiBadgeClass?: string;
  /** This picture belongs to a record (a portrait, a monster's or item's art, a place's picture,
   *  an emblem). With low art on, a record's picture is not drawn. Opt-in on purpose: a surface
   *  that is its picture (battle map, token, gallery tile, mini, handout) never sets it, so a
   *  missed opt-in leaves a picture showing rather than blanking a map. */
  record?: boolean;
}>();

const { lowArt } = useLowArt();
// Low art (#1179): a record's picture is not drawn. The root stays (callers' layout classes still
// apply) but holds no <img>, no chip (its provenance lookup is a request) and runs no focal
// analysis, so nothing is fetched for this picture.
const hidden = computed(() => props.record === true && lowArt.value);

// Hide AI art (#1178): an AI-made picture is drawn exactly as if `src` were empty, so it falls
// back to the placeholder or nothing, and its chip goes with it. While the answer is out the
// root stays empty, neither picture nor placeholder: painting the art first is the flash this
// viewer asked not to see, and painting the placeholder first would flash it over every picture
// that turns out not to be AI. Every read of the picture below goes through `shownSrc`.
const { artState } = useHideAiArt();
// A picture low art already hides is not asked about: that would be a request for nothing.
const aiCheck = computed(() => (hidden.value ? "show" : artState(props.src)));
const waitingOnAiCheck = computed(() => aiCheck.value === "wait");
const shownSrc = computed(() => (aiCheck.value === "show" ? props.src : null));

// The chip needs a positioned root. A caller that already positions the root itself
// (`absolute inset-0` as the mobile hero does) keeps its own; adding `relative` beside
// it would fight it in the stylesheet and un-position the image.
const attrs = useAttrs();
const isPositioned = computed(() => /\b(absolute|fixed|sticky|relative)\b/.test(String(attrs.class ?? "")));

const FORMAT_RENDER_WIDTHS: Record<ImageFormat, VariantWidth> = {
  portrait: 400,
  landscape: 600,
  token: 200,
  square: 300,
};

function toVariantUrl(url: string, width: VariantWidth): string {
  // Variants are always .webp regardless of the original's extension (png/jpeg/webp).
  const lastDot = url.lastIndexOf(".");
  const stem = lastDot === -1 ? url : url.slice(0, lastDot);
  return `${stem}_w${width}.webp`;
}

// Set to true when the variant URL returns a 4xx — falls back to original.
// Reset when props.src changes (new upload will have variants).
const variantFailed = ref(false);

const lightboxSrc = ref<string | null>(null);

/**
 * Where the full-size view should fly out of: this thumbnail, measured at the
 * moment it was clicked.
 *
 * Measured here rather than inside the lightbox because by the time the
 * lightbox exists the page may have scrolled under it, and because this element
 * is the only one that knows which thumbnail was pressed — the lightbox is
 * teleported to `body` and has no idea. Every `lightbox` FocalImage in the app
 * gets the animation from this, not just the Gallery.
 */
const lightboxOrigin = ref<ModalOrigin | null>(null);

/** True while the full-size image is being fetched, before the overlay opens. */
const lightboxPending = ref(false);

/**
 * Resolves once `url` is decoded and paintable — or once it has failed.
 *
 * Never rejects on purpose: a broken URL should still open the lightbox and let
 * the browser show its own broken-image state, because swallowing the click
 * instead would look like the picture simply is not clickable.
 */
function preload(url: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.src = url;
    // `decode()` resolves when the frame is ready to paint, not merely when the
    // bytes have arrived, which is the difference between the animation flying
    // a real picture and flying an empty box for its first frames.
    if (img.decode) img.decode().then(() => resolve(), () => resolve());
    else {
      img.onload = () => resolve();
      img.onerror = () => resolve();
    }
  });
}

/**
 * Opens the full-size view, but only once the image is actually ready.
 *
 * The overlay used to mount on the click and start its flight from the image's
 * own `load` event. Both halves were right individually and wrong together: the
 * backdrop appeared instantly, then held a dark empty screen while the
 * full-resolution file downloaded, and the flight began after the eye had
 * already been pulled away from the thumbnail it was supposed to fly out of.
 *
 * It is a real second download, not a cache hit — the card renders a `_w300`
 * variant and the lightbox opens the original — so the gap is not theoretical.
 * Waiting first means the overlay and the picture arrive together and the
 * animation has something to carry.
 */
async function handleImageClick() {
  if (hidden.value || !props.lightbox || !shownSrc.value || lightboxPending.value) return;
  const url = shownSrc.value;

  lightboxPending.value = true;
  await preload(url);
  lightboxPending.value = false;

  // Re-measured after the wait rather than before it: the rect that matters is
  // where this thumbnail is when the overlay opens, and the page may have
  // scrolled while the file was coming down. Gone from the DOM entirely (a
  // filter changed under the click) means no origin, which falls back to a fade.
  const rect = rootRef.value?.getBoundingClientRect();
  lightboxOrigin.value = rect
    ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
    : null;

  // `shownSrc` rather than the captured `url`: if the source swapped during
  // the wait, opening the old one would show a picture that is no longer here.
  if (shownSrc.value !== url) return;
  lightboxSrc.value = url;
}

function closeLightbox() {
  lightboxSrc.value = null;
  lightboxOrigin.value = null;
}

// Matches URLs that are already pre-sized variants (_w200/_w300/_w400/_w600).
// If image_url in the DB was accidentally set to a variant path (e.g. by the
// old one-time backfill script), deriving another variant would double the
// suffix (_w400_w600.webp) — serve the stored variant as-is instead.
const VARIANT_URL_RE = /_w(?:200|300|400|600)\.webp$/;

const renderVariantWidth = computed<VariantWidth>(
  () => props.renderWidth ?? FORMAT_RENDER_WIDTHS[props.format],
);

const displaySrc = computed(() => {
  const src = shownSrc.value;
  if (!src) return undefined;
  // blob:/data: URLs can't be converted to variant paths — serve as-is.
  if (props.print || variantFailed.value || !src.startsWith("http")) return src;
  // Already a variant URL in DB — use it directly, skip double-suffixing.
  if (VARIANT_URL_RE.test(src)) return src;
  return toVariantUrl(src, renderVariantWidth.value);
});

const rootRef = ref<HTMLElement | null>(null);
const imgRef = ref<HTMLImageElement | null>(null);
const placeholderImgRef = ref<HTMLImageElement | null>(null);
const objectPosition = ref(FORMAT_DEFAULTS[props.format]);
// Clipped mode: image taller than its overflow:hidden container (no h-full in chain).
// Use translateY to center the focal point instead of object-position.
const isClipped = ref(false);
const clippedTranslateY = ref(0);
// Zoom mode (zoom > 1): the image is drawn oversized and absolutely positioned so the
// focal point lands on the anchor. Null until the image has loaded.
const zoomFrame = ref<FocalZoomFrame | null>(null);

const imageStyle = computed<CSSProperties>(() => {
  if (isZoomed(zoom) && zoomFrame.value) {
    const f = zoomFrame.value;
    return {
      position: "absolute",
      maxWidth: "none",
      width: `${f.width}px`,
      height: `${f.height}px`,
      left: `${f.left}px`,
      top: `${f.top}px`,
    };
  }
  if (isClipped.value) {
    return { transform: `translateY(${clippedTranslateY.value}px)` };
  }
  return { objectPosition: objectPosition.value };
});

/** FORMAT_DEFAULTS ("50% 25%") as a focal point, for before a real one resolves. */
function defaultFocal(): { x: number; y: number } {
  const [x, y] = FORMAT_DEFAULTS[props.format].split(" ").map((v) => Number.parseFloat(v));
  return { x, y };
}

function applyZoomFrame(img: HTMLImageElement, fp: { x: number; y: number }) {
  const root = rootRef.value;
  if (!root || !img.naturalWidth || !img.naturalHeight) return;
  const { width: proxyW, height: proxyH } = FORMAT_TARGETS[props.format];
  zoomFrame.value = focalZoomFrame({
    containerW: root.offsetWidth || proxyW,
    containerH: root.offsetHeight || proxyH,
    naturalW: img.naturalWidth,
    naturalH: img.naturalHeight,
    focal: fp,
    zoom: zoom,
    anchor: { x: 0.5, y: zoomAnchorY },
  });
}

// Raw focal point: 0–100 percentages of the SOURCE IMAGE dimensions.
// This is stored/cached. The display object-position is computed separately
// using computeCenteredPosition() once the image dimensions are known.
const rawFocalPoint = ref<{ x: number; y: number } | null>(null);

/**
 * Convert a raw focal point (0–100% of source image) to the CSS object-position
 * value that centers that point in the displayed container.
 *
 * object-position: X% Y% aligns the X%-point of the image with the X%-point of
 * the container — NOT centering. To center focal point fp in the container we
 * need: objectPos = (fp_px - containerSize/2) / excessSize
 */
function computeCenteredPosition(
  img: HTMLImageElement,
  fp: { x: number; y: number },
): string {
  const cw = img.offsetWidth;
  const ch = img.offsetHeight;
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;

  if (!iw || !ih) return FORMAT_DEFAULTS[props.format];
  // Element has no layout dimensions (e.g. inside display:none print container).
  // Use the format's known aspect ratio as proxy container dimensions — the
  // math is ratio-based so this gives the exact same result as real pixel dims.
  const { width: proxyW, height: proxyH } = FORMAT_TARGETS[props.format];
  const _cw = cw || proxyW;
  const _ch = ch || proxyH;

  // object-fit: cover scale
  const scale = Math.max(_cw / iw, _ch / ih);
  const scaledW = iw * scale;
  const scaledH = ih * scale;

  const excessX = scaledW - _cw;
  const excessY = scaledH - _ch;

  const fpXpx = (fp.x / 100) * scaledW;
  const fpYpx = (fp.y / 100) * scaledH;

  const x =
    excessX <= 0
      ? 50
      : Math.max(0, Math.min(100, ((fpXpx - _cw / 2) / excessX) * 100));
  const y =
    excessY <= 0
      ? 50
      : Math.max(0, Math.min(100, ((fpYpx - _ch / 2) / excessY) * 100));

  return `${Math.round(x)}% ${Math.round(y)}%`;
}

function applyFocalPoint(img: HTMLImageElement, fp: { x: number; y: number }) {
  if (isZoomed(zoom)) {
    applyZoomFrame(img, fp);
    return;
  }
  zoomFrame.value = null;
  const containerH = rootRef.value?.offsetHeight ?? 0;
  const renderedH = img.naturalHeight * (img.offsetWidth / img.naturalWidth);

  // Clipped mode: image renders at natural height, container clips it via overflow:hidden.
  // object-position has no effect here — use translateY to center the focal point.
  if (containerH > 0 && renderedH > containerH + 2) {
    isClipped.value = true;
    const focusY = (fp.y / 100) * renderedH;
    const offset = Math.max(
      0,
      Math.min(renderedH - containerH, focusY - containerH / 2),
    );
    clippedTranslateY.value = -offset;
  } else {
    isClipped.value = false;
    clippedTranslateY.value = 0;
    objectPosition.value = computeCenteredPosition(img, fp);
  }
}

function onLoad() {
  const img = imgRef.value;
  if (!img) return;
  if (rawFocalPoint.value) applyFocalPoint(img, rawFocalPoint.value);
  else if (isZoomed(zoom)) applyZoomFrame(img, defaultFocal());
}

function onPlaceholderLoad() {
  const img = placeholderImgRef.value;
  if (!img || !rawFocalPoint.value) return;
  applyFocalPoint(img, rawFocalPoint.value);
}

function onError() {
  // Variant is missing — flip to original. variantFailed causes displaySrc to
  // return props.src, so Vue re-renders cleanly without any further 4xx.
  variantFailed.value = true;
  // Backfill the missing variants in the background so future loads use them.
  if (shownSrc.value) void backfillVariants(shownSrc.value);
}

// ── Cache helpers ──────────────────────────────────────────────────────────────

function cacheKey(url: string) {
  return CACHE_PREFIX + url;
}
function readCache(url: string): { x: number; y: number } | null {
  try {
    const raw = safeLocalStorage().getItem(cacheKey(url));
    return raw ? (JSON.parse(raw) as { x: number; y: number }) : null;
  } catch {
    return null;
  }
}
function writeCache(url: string, fp: { x: number; y: number }) {
  try {
    safeLocalStorage().setItem(cacheKey(url), JSON.stringify(fp));
  } catch {}
}

// ── Smartcrop analysis ─────────────────────────────────────────────────────────

async function runSmartcrop(
  src: string,
): Promise<{ x: number; y: number } | null> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((resolve) => {
    img.onload = () => resolve();
    img.onerror = () => {
      // Variant missing — fall back to original for smartcrop analysis.
      if (img.src !== src) { img.src = src; } else { resolve(); }
    };
    // Analyse the SAME variant the <img> renders rather than a fixed _w400, so
    // the probe reuses the display fetch from cache instead of pulling a second,
    // differently-sized copy of every image on the page.
    // Local assets (placeholders) have no variants — use them as-is to avoid 404s.
    img.src = src.startsWith("http") ? toVariantUrl(src, renderVariantWidth.value) : src;
  });

  if (!img.naturalWidth) return null;

  // For portrait-oriented source images (taller than wide), boost the upper 45%
  // so smartcrop favours the face over high-saturation details lower down.
  const isPortraitImage = img.naturalHeight > img.naturalWidth;
  const boosts = isPortraitImage
    ? [
        {
          x: 0,
          y: 0,
          width: img.naturalWidth,
          height: Math.floor(img.naturalHeight * 0.45),
          weight: 1.0,
        },
      ]
    : [];

  try {
    const result = await smartcrop.crop(img, {
      ...FORMAT_TARGETS[props.format],
      boost: boosts,
    });
    const crop = result.topCrop;
    return {
      x: Math.round(((crop.x + crop.width / 2) / img.naturalWidth) * 100),
      y: Math.round(((crop.y + crop.height / 2) / img.naturalHeight) * 100),
    };
  } catch {
    return null;
  }
}

// ── Main resolution logic ──────────────────────────────────────────────────────

async function resolve(
  src: string,
  manualFp: { x: number; y: number } | null | undefined,
) {
  if (manualFp) {
    rawFocalPoint.value = manualFp;
  } else {
    const cached = readCache(src);
    if (cached) {
      rawFocalPoint.value = cached;
    } else {
      const computed = await runSmartcrop(src);
      if (computed) {
        rawFocalPoint.value = computed;
        writeCache(src, computed);
      }
    }
  }

  // Apply if the image element already finished loading
  const img = imgRef.value;
  if (!img?.complete || !img.naturalWidth) return;
  if (rawFocalPoint.value) applyFocalPoint(img, rawFocalPoint.value);
  else if (isZoomed(zoom)) applyZoomFrame(img, defaultFocal());
}

// Matches the filename stem, tolerating an optional content-hash segment
// inserted before the extension by art-manifest routing (artUrl()):
//   npc.webp             → "npc"
//   npc.a1b2c3d4.webp    → "npc"   (CDN-shaped, content-hashed)
// A naive "strip the last extension" parse returns "npc.a1b2c3d4" for the
// second shape, which silently stops matching admin-configured focal points
// once a placeholder resolves to a CDN URL — see #864/#877.
const PLACEHOLDER_FILENAME_RE = /^([a-z0-9]+)(?:\.[0-9a-f]{8})?\.[a-z0-9]+$/i;

/** Extract entity type key from a placeholder URL: /assets/placeholders/npc.webp → "npc" */
function entityTypeFromPlaceholder(url: string): string | null {
  const filename = url.split("?")[0]?.split("/").pop();
  if (!filename) return null;
  return filename.match(PLACEHOLDER_FILENAME_RE)?.[1] ?? null;
}

async function resolvePlaceholder(url: string) {
  // Ensure admin-configured focal points are loaded (no-op after first call).
  await initPlaceholderFocalPoints();

  // 1. Admin DB override takes priority
  const entityType = entityTypeFromPlaceholder(url);
  if (entityType) {
    const adminFp = getPlaceholderFocalPoint(entityType);
    if (adminFp) {
      rawFocalPoint.value = adminFp;
      const img = placeholderImgRef.value;
      if (img?.complete && img.naturalWidth) applyFocalPoint(img, adminFp);
      return;
    }
  }

  // 2. localStorage cache (previous smartcrop result)
  const cached = readCache(url);
  if (cached) {
    rawFocalPoint.value = cached;
    const img = placeholderImgRef.value;
    if (img?.complete && img.naturalWidth) applyFocalPoint(img, cached);
    return;
  }

  // 3. Run smartcrop on the placeholder image (portrait targets for face detection)
  const computed = await runSmartcrop(url);
  if (computed) {
    rawFocalPoint.value = computed;
    writeCache(url, computed);
    const img = placeholderImgRef.value;
    if (img?.complete && img.naturalWidth) applyFocalPoint(img, computed);
  }
}

// ── Viewport gating ────────────────────────────────────────────────────────────
//
// Resolving a focal point without a manual/cached value runs smartcrop, which
// downloads the image through a second `new Image()`. Doing that on mount fetched
// every image on the page immediately — a list of 200 locations pulled 200 images
// before the user scrolled past the first row, which silently defeated the
// `loading="lazy"` on the rendered <img>. Gate the whole resolve pass on the
// element approaching the viewport so the probe costs nothing for images that are
// never scrolled to.
//
// Print mode is exempt: Card Forge renders into an off-screen/hidden container
// that never intersects, and it needs focal points resolved to lay the card out.
// Without IntersectionObserver support there is no way to tell — resolve eagerly.
const nearViewport = ref(props.print === true || typeof IntersectionObserver === "undefined");

const intersectionObserver: IntersectionObserver | null = nearViewport.value
  ? null
  : new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        nearViewport.value = true;
        intersectionObserver?.disconnect();
      },
      { rootMargin: "200px" },
    );

watch(
  [shownSrc, () => props.placeholder, () => props.focalPoint, nearViewport, hidden, waitingOnAiCheck],
  ([url, ph, fp, visible, isHidden, waiting]) => {
    rawFocalPoint.value = null;
    objectPosition.value = FORMAT_DEFAULTS[props.format];
    zoomFrame.value = null;
    variantFailed.value = false;
    if (!visible || isHidden || waiting) return;
    if (url) {
      void resolve(url, fp);
    } else if (ph) {
      void resolvePlaceholder(ph);
    }
  },
  { immediate: true },
);

// Recalculate focal position on resize — translateY depends on both the
// rendered image height and the container clip height, both of which change
// when the viewport is resized.
const resizeObserver = new ResizeObserver(() => {
  const img = imgRef.value ?? placeholderImgRef.value;
  if (!img?.complete || !img.naturalWidth) return;
  if (rawFocalPoint.value) applyFocalPoint(img, rawFocalPoint.value);
  else if (isZoomed(zoom)) applyZoomFrame(img, defaultFocal());
});

// Zoom or anchor changes reframe an already-loaded image.
watch([() => zoom, () => zoomAnchorY], () => {
  const img = imgRef.value ?? placeholderImgRef.value;
  if (!img?.complete || !img.naturalWidth) return;
  applyFocalPoint(img, rawFocalPoint.value ?? defaultFocal());
});

watch(rootRef, (el, prev) => {
  if (prev) {
    resizeObserver.unobserve(prev);
    intersectionObserver?.unobserve(prev);
  }
  if (el) {
    resizeObserver.observe(el);
    intersectionObserver?.observe(el);
  }
});

onBeforeUnmount(() => {
  resizeObserver.disconnect();
  intersectionObserver?.disconnect();
});
</script>
