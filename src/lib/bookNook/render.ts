/**
 * Draws a picture-book scene (./scene.ts) on a canvas, one moment at a time.
 *
 * `drawScene(ctx, scene, images, t, view?)` paints the frame at `t` seconds and
 * keeps no state of its own (only caches of silhouettes), so filming can step
 * through exact frames and a page can play it live. Without a `view` the canvas
 * is the whole room; with one it is the view's window onto it. Under the OS's
 * reduce-motion setting `play` draws the opening frame and stops.
 *
 * No Node and no `@/` imports: film.ts bundles this file with esbuild.
 */
import {
  billowOffset,
  cameraAt,
  frameShift,
  layersOf,
  lightAt,
  motesAt,
  onPlane,
  parallax,
  poseAt,
  steamAt,
  type Effect,
  screenFit,
  type Layer,
  type Moment,
  type Scene,
  type View,
} from "./scene.ts";
import { elapsedFor, isHidden, momentAlpha, momentAt, travelAt, wipeRegions, type MomentClock, type MomentState } from "./moment.ts";
import { frameCover, frameSlices } from "./frameSlices.ts";
import { particlesAt, type Particles } from "./particles.ts";
import { drawWater } from "./drawWater.ts";
import { castAt } from "./shadows.ts";

export type Images = Map<string, HTMLImageElement>;

/** The images-map key of a scene's ornamental frame. */
export const FRAME_KEY = "$frame";

/** The images-map key of the second picture of a layer whose moment becomes something else. */
export function momentImageKey(layerId: string): string {
  return `${layerId}:moment`;
}

/** The key a frame's `shape` is held under when both shapes are loaded side by side (the studio). */
export function frameImageKey(shape: "tall" | "wide"): string {
  return `${FRAME_KEY}:${shape}`;
}

/**
 * `images` as `drawScene` wants them for one screen: the frame of `shape` under `FRAME_KEY`, or none (an Atlas
 * picture sits in a page and has no frame). Returns `images` itself when there is nothing to add.
 */
export function framedImages(images: Images, shape: "tall" | "wide" | null): Images {
  const frame = shape ? images.get(frameImageKey(shape)) : undefined;
  if (!frame) return images;
  return new Map(images).set(FRAME_KEY, frame);
}

/**
 * Loads every layer's image (and the frame's, in the `screen`'s shape), each from `urlOf(src)`, and fails naming
 * each one that is missing. Loaded cross-origin-clean (`anonymous`) so a canvas may read pixels of a CDN's art.
 */
export async function loadImages(scene: Scene, urlOf: (src: string) => string, screen: "wide" | "tall" = "wide"): Promise<Images> {
  const images: Images = new Map();
  const missing: string[] = [];
  const layers = layersOf(scene);
  const wanted = layers.map((layer) => ({ key: layer.id, src: layer.src }));
  for (const layer of layers) {
    const change = layer.moment?.change;
    if (change?.kind === "become") wanted.push({ key: momentImageKey(layer.id), src: change.src });
  }
  const frameSrc = scene.frame?.[screen];
  const frame = frameSrc ? [{ key: FRAME_KEY, src: frameSrc }] : [];
  await Promise.all(
    [...wanted, ...frame].map(
      ({ key, src }) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => {
            images.set(key, img);
            resolve();
          };
          img.onerror = () => {
            // A frame is ornament: the nook plays without it rather than dropping to its still.
            if (key === FRAME_KEY) console.warn(`Scene ${scene.id}: the frame ${src} could not be loaded`);
            else missing.push(src);
            resolve();
          };
          img.src = urlOf(src);
        }),
    ),
  );
  if (missing.length > 0) throw new Error(`Scene ${scene.id} is missing ${missing.join(", ")}`);
  return images;
}

/**
 * Paints the scene at `t` seconds, through `view` when given. `clock` (the time now and when each part was
 * tapped) lets tap moments play; without it they stay at rest, while timed moments still play by `t`.
 */
export function drawScene(ctx: CanvasRenderingContext2D, scene: Scene, images: Images, t: number, view?: View, clock?: MomentClock): void {
  const screen = view ? { width: ctx.canvas.width, height: ctx.canvas.height } : scene.size;
  const fit = screenFit(scene, screen, view);
  const camera = cameraAt(scene, t, view);
  ctx.save();
  // A plate drawn wide enough to pan across is enlarged more than a still one: resample it with care.
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, screen.width, screen.height);
  /** Runs `draw` in room space, moved and scaled as a thing at `depth` is by the camera. */
  const atDepth = (depth: number, draw: () => void) => {
    const p = parallax(camera, depth);
    ctx.save();
    ctx.translate(fit.origin.x + p.dx * fit.scale, fit.origin.y + p.dy * fit.scale);
    ctx.scale(fit.scale * p.scale, fit.scale * p.scale);
    ctx.translate(-fit.centre.x, -fit.centre.y);
    draw();
    ctx.restore();
  };
  for (const [index, item] of scene.stack.entries()) {
    if (item.kind === "layer") {
      const img = images.get(item.id);
      if (!img) throw new Error(`No image loaded for layer ${item.id}`);
      const moment = momentOf(item, images, t, clock);
      // A part that has not appeared yet casts nothing either.
      if (moment && isHidden(moment.moment, moment.state)) continue;
      const cast = item.cast;
      if (cast) atDepth(cast.depth, () => drawCast(ctx, scene, item, img, t, moment));
      atDepth(item.depth, () => drawLayer(ctx, scene, item, img, t, moment));
    } else atDepth(item.depth, () => drawEffect(ctx, scene, item, t, index));
  }
  grade(ctx, scene, screen);
  const frame = scene.frame ? images.get(FRAME_KEY) : undefined;
  if (frame) drawFrame(ctx, frame, screen, view, scene.frame?.fit, frameShift(scene, t));
  ctx.restore();
}

/** A layer's moment as it stands now: what it is doing and the second picture it may swap to. */
interface Drawn {
  moment: Moment;
  state: MomentState;
  second: HTMLImageElement | null;
}

function momentOf(layer: Layer, images: Images, t: number, clock: MomentClock | undefined): Drawn | null {
  const moment = layer.moment;
  if (!moment) return null;
  const state = momentAt(moment, elapsedFor(layer, t, clock), layer.width);
  let second: HTMLImageElement | null = null;
  if (moment.change.kind === "become") {
    second = images.get(momentImageKey(layer.id)) ?? null;
    if (!second) throw new Error(`No second image loaded for layer ${layer.id}`);
  }
  return { moment, state, second };
}

/** What a moment adds to a part's own pose: the shudder, a travel along its path (growing as it goes), and its opacity. */
function momentPose(d: Drawn | null): { dx: number; dy: number; rotate: number; scale: number; alpha: number } {
  if (!d) return { dx: 0, dy: 0, rotate: 0, scale: 1, alpha: 1 };
  const travel = d.moment.change.kind === "travel" ? travelAt(d.moment.change, d.state) : { dx: 0, dy: 0, rotate: 0, scale: 1 };
  return {
    dx: d.state.shake.dx + travel.dx,
    dy: d.state.shake.dy + travel.dy,
    rotate: d.state.shake.rotate + travel.rotate,
    scale: travel.scale,
    alpha: momentAlpha(d.moment, d.state),
  };
}

/** Seen through any of these the frame is a silhouette: dark, soft-edged, thrown on the room. */
const SHADOW_COLOUR = "rgba(26,16,8,1)";
const silhouettes = new WeakMap<HTMLImageElement | HTMLCanvasElement, { key: string; canvas: HTMLCanvasElement }>();

/** A dark, blurred copy of `img` drawn at `width` x `height`, padded by `pad`; built once per size and blur. */
function silhouetteOf(img: HTMLImageElement | HTMLCanvasElement, width: number, height: number, blur: number, pad: number, alpha: number): HTMLCanvasElement {
  const key = `${width}x${height}/${blur}/${pad}/${alpha}`;
  const cached = silhouettes.get(img);
  if (cached && cached.key === key) return cached.canvas;
  const solid = document.createElement("canvas");
  solid.width = width + 2 * pad;
  solid.height = height + 2 * pad;
  const c = context(solid);
  c.drawImage(img, pad, pad, width, height);
  c.globalCompositeOperation = "source-in";
  c.fillStyle = SHADOW_COLOUR;
  c.fillRect(0, 0, solid.width, solid.height);
  const soft = document.createElement("canvas");
  soft.width = solid.width;
  soft.height = solid.height;
  const s = context(soft);
  // Where the canvas cannot blur (an old browser), the shadow is hard-edged rather than missing.
  if ("filter" in s) s.filter = `blur(${blur}px)`;
  s.globalAlpha = alpha;
  s.drawImage(solid, 0, 0);
  silhouettes.set(img, { key, canvas: soft });
  return soft;
}

/** A part's shadow on the surface behind it, pinned at its anchor and leaning away from the light. */
function drawCast(ctx: CanvasRenderingContext2D, scene: Scene, layer: Layer, img: HTMLImageElement, t: number, moment: Drawn | null): void {
  const cast = layer.cast;
  if (!cast) return;
  const { skew, scaleY, alpha } = castAt(scene, layer, t);
  const w = layer.width;
  const h = (w * img.naturalHeight) / img.naturalWidth;
  const scale = img.naturalWidth / w;
  const blur = (cast.blur ?? 6) * scale;
  const pad = Math.ceil(blur * 3);
  const soft = silhouetteOf(img, img.naturalWidth, img.naturalHeight, blur, pad, 1);
  const padRoom = pad / scale;
  const m = momentPose(moment);
  // The shadow follows a travelling part and fades with an appearing one; it keeps the first picture's shape.
  ctx.translate(layer.at.x + m.dx, layer.at.y + m.dy);
  ctx.transform(1, 0, -skew, scaleY, 0, 0);
  ctx.globalAlpha = alpha * m.alpha;
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(soft, -layer.anchor.x * w - padRoom, -layer.anchor.y * h - padRoom, w + 2 * padRoom, h + 2 * padRoom);
}

/**
 * The ornamental frame, fixed to the screen: neither the camera, breathing nor tilt touches it. Under it, its
 * shadow on the room shifts with the tilt, so the opening has thickness.
 */
function drawFrame(
  ctx: CanvasRenderingContext2D,
  frame: HTMLImageElement,
  screen: { width: number; height: number },
  view: View | undefined,
  fit: "slice" | "cover" = "slice",
  shift: { dx: number; dy: number; mx: number; my: number } = { dx: 0, dy: 0, mx: 0, my: 0 },
): void {
  const { width, height } = screen;
  const tilt = view?.tilt ?? { x: 0, y: 0 };
  // A frame that follows the camera is fitted larger by the most it shifts, so the screen's edge stays covered.
  const fw = width + 2 * shift.mx;
  const fh = height + 2 * shift.my;
  const fitted = fittedFrame(frame, fw, fh, fit);
  const shadow = silhouetteOf(fitted, fw, fh, Math.max(1, width * 0.015), 0, 0.7);
  const x = shift.dx - shift.mx;
  const y = shift.dy - shift.my;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(shadow, x + tilt.x * 0.012 * width, y + tilt.y * 0.01 * height + 0.004 * height);
  ctx.drawImage(fitted, x, y);
}

const fittedFrames = new WeakMap<HTMLImageElement, HTMLCanvasElement>();
/** The fit each cached canvas was built with, so a changed fit rebuilds it. */
const fittedWith = new WeakMap<HTMLCanvasElement, string>();

/** The frame laid onto a canvas of the screen's size (`frameSlices`, or `frameCover`), built once per size and fit. */
function fittedFrame(frame: HTMLImageElement, width: number, height: number, fit: "slice" | "cover"): HTMLCanvasElement {
  const cached = fittedFrames.get(frame);
  if (cached && cached.width === width && cached.height === height && fittedWith.get(cached) === fit) return cached;
  const canvas = scratch(fittedFrames, frame, width, height);
  fittedWith.set(canvas, fit);
  const c = context(canvas);
  c.clearRect(0, 0, width, height);
  const image = { width: frame.naturalWidth, height: frame.naturalHeight };
  const slices = fit === "cover" ? [frameCover(image, { width, height })] : frameSlices(image, { width, height });
  for (const { from, to } of slices) {
    c.drawImage(frame, from[0], from[1], from[2], from[3], to[0], to[1], to[2], to[3]);
  }
  return canvas;
}

function drawLayer(ctx: CanvasRenderingContext2D, scene: Scene, layer: Layer, img: HTMLImageElement, t: number, moment: Drawn | null): void {
  const pose = poseAt(scene, layer, t);
  const m = momentPose(moment);
  pose.dx += m.dx;
  pose.dy += m.dy;
  pose.rotate += m.rotate;
  pose.scaleX *= m.scale;
  pose.scaleY *= m.scale;
  pose.alpha *= m.alpha;
  const w = layer.width;
  const h = (w * img.naturalHeight) / img.naturalWidth;
  ctx.translate(layer.at.x + pose.dx, layer.at.y + pose.dy);
  if (layer.shadow) {
    // Under the part and outside its own movement: a contact shadow stays on the table while a flame leans.
    const s = layer.shadow;
    ctx.save();
    ctx.translate(s.dx ?? 0, s.dy ?? 0);
    ctx.scale(1, s.ry / s.rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s.rx);
    g.addColorStop(0, `rgba(28,14,6,${s.opacity})`);
    g.addColorStop(0.55, `rgba(28,14,6,${s.opacity * 0.55})`);
    g.addColorStop(1, "rgba(28,14,6,0)");
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, s.rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.rotate(pose.rotate);
  ctx.scale(pose.scaleX * (layer.plane?.across ?? 1), pose.scaleY);
  ctx.globalAlpha = (layer.opacity ?? 1) * pose.alpha;
  ctx.globalCompositeOperation = layer.blend === "screen" ? "screen" : "source-over";
  const x0 = -layer.anchor.x * w;
  const y0 = -layer.anchor.y * h;
  const alpha = (layer.opacity ?? 1) * pose.alpha;
  const paintFirst = () => paintPicture(ctx, layer, img, pose, w, h, x0, y0);
  const change = moment?.moment.change;
  if (!moment || !change || change.kind === "travel") {
    paintFirst();
    return;
  }
  const { progress } = moment.state;
  const reveal = change.reveal;
  if (change.kind === "appear") {
    if (reveal.kind === "fade") paintFirst();
    else clipped(ctx, wipeRegions(reveal.from, progress).revealed, x0, y0, w, h, paintFirst);
    return;
  }
  // become. The second picture takes the plain path only (no billow, no plane): it is a different picture of the
  // same part, placed and sized as the first, and a swap that also had to bend would be a second cloth to author.
  const second = moment.second;
  if (!second) return;
  const h2 = (w * second.naturalHeight) / second.naturalWidth;
  const paintSecond = () => ctx.drawImage(second, x0, -layer.anchor.y * h2, w, h2);
  if (reveal.kind === "fade") {
    // The first picture holds solid for the first half and fades under the second for the rest. Fading both
    // together (1 - p and p) left them each half clear at the midpoint, and the room showed through the part.
    ctx.globalAlpha = alpha * Math.min(1, 2 * (1 - progress));
    paintFirst();
    ctx.globalAlpha = alpha * progress;
    paintSecond();
    return;
  }
  const regions = wipeRegions(reveal.from, progress);
  clipped(ctx, regions.rest, x0, y0, w, h, paintFirst);
  clipped(ctx, regions.revealed, x0, y0, w, h, paintSecond);
}

/** Runs `draw` inside `region` (fractions of the rectangle x0, y0, w, h), leaving the context as it was. */
function clipped(ctx: CanvasRenderingContext2D, region: { x: number; y: number; w: number; h: number }, x0: number, y0: number, w: number, h: number, draw: () => void): void {
  if (region.w <= 0 || region.h <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0 + region.x * w, y0 + region.y * h, region.w * w, region.h * h);
  ctx.clip();
  draw();
  ctx.restore();
}

/** The part's first picture, bent as cloth or laid on a wall when it is either. */
function paintPicture(ctx: CanvasRenderingContext2D, layer: Layer, img: HTMLImageElement, pose: ReturnType<typeof poseAt>, w: number, h: number, x0: number, y0: number): void {
  if (!pose.billow && !layer.plane) {
    ctx.drawImage(img, x0, y0, w, h);
    return;
  }
  // Cloth and walls: bent and warped on canvases of their own at the image's pixel size, in whole rows and
  // columns, then drawn as one image. Strips scaled straight onto the frame leave a seam wherever two meet,
  // and on sheer cloth the overlap that hides it doubles the alpha into a visible line.
  const scale = img.naturalWidth / w;
  const bent = pose.billow ? bendCloth(img, pose.billow, layer.anchor.y, scale) : { canvas: img, pad: 0 };
  // The eye level in the image's own rows, from where this layer is drawn now.
  const horizon = layer.plane ? (layer.plane.horizon - layer.at.y - pose.dy) * scale + layer.anchor.y * img.naturalHeight : 0;
  const source = layer.plane ? warpToPlane(layer, bent.canvas, bent.pad, img.naturalWidth, { ...layer.plane, horizon }) : bent.canvas;
  const pad = bent.pad / scale;
  ctx.drawImage(source, x0 - pad, y0, w + 2 * pad, h);
}

/** Columns of source pixels scaled together toward the eye level; whole columns, so nothing seams. */
const PLANE_COLUMN = 2;
const planes = new WeakMap<Layer, HTMLCanvasElement>();

/** `source` (an image `iw` wide inside `pad` either side) closed in on the eye level toward its far edge. */
function warpToPlane(layer: Layer, source: CanvasImageSource & { width: number; height: number }, pad: number, iw: number, plane: { horizon: number; far: number }): HTMLCanvasElement {
  const canvas = scratch(planes, layer, source.width, source.height);
  const c = context(canvas);
  c.clearRect(0, 0, canvas.width, canvas.height);
  for (let x = 0; x < source.width; x += PLANE_COLUMN) {
    const cols = Math.min(PLANE_COLUMN, source.width - x);
    const f = Math.min(1, Math.max(0, (x + cols / 2 - pad) / iw));
    const top = onPlane(plane, f, 0);
    c.drawImage(source, x, 0, cols, source.height, x, top, cols, onPlane(plane, f, source.height) - top);
  }
  return canvas;
}

function scratch<K extends object>(cache: WeakMap<K, HTMLCanvasElement>, key: K, width: number, height: number): HTMLCanvasElement {
  let canvas = cache.get(key);
  if (!canvas) {
    canvas = document.createElement("canvas");
    cache.set(key, canvas);
  }
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return canvas;
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const c = canvas.getContext("2d");
  if (!c) throw new Error("No 2D canvas");
  return c;
}

/** Rows of source pixels moved sideways together; whole rows, so nothing is resampled vertically. */
const CLOTH_ROW = 4;
const cloths = new WeakMap<HTMLImageElement, HTMLCanvasElement>();

/**
 * The cloth image with each row pushed sideways by `billowOffset`, padded either side by `pad`, the widest
 * push. `scale` is image pixels per frame pixel, since the push is authored in frame pixels.
 */
function bendCloth(
  img: HTMLImageElement,
  billow: NonNullable<ReturnType<typeof poseAt>["billow"]>,
  anchorY: number,
  scale: number,
): { canvas: HTMLCanvasElement; pad: number } {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const pad = Math.ceil(Math.abs(billow.amount) * scale) + 2;
  const canvas = scratch(cloths, img, iw + 2 * pad, ih);
  const c = context(canvas);
  c.clearRect(0, 0, canvas.width, canvas.height);
  const top = anchorY * ih;
  for (let row = 0; row < ih; row += CLOTH_ROW) {
    const rows = Math.min(CLOTH_ROW, ih - row);
    const f = Math.max(0, row + rows / 2 - top) / Math.max(1, ih - top);
    c.drawImage(img, 0, row, iw, rows, pad + billowOffset(billow, f) * scale, row, iw, rows);
  }
  return { canvas, pad };
}

const rgba = (c: [number, number, number], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

function drawEffect(ctx: CanvasRenderingContext2D, scene: Scene, effect: Effect, t: number, index: number): void {
  if (effect.kind === "water") return drawWater(ctx, scene, effect, t);
  // Light adds to what is under it. Steam is pale paint over the wall: added light cannot lift a wall that is
  // already pale enough to show it.
  ctx.globalCompositeOperation = effect.kind === "steam" ? "source-over" : "screen";
  if (effect.kind === "light") {
    const a = lightAt(scene, effect, t);
    const g = ctx.createRadialGradient(effect.at.x, effect.at.y, 0, effect.at.x, effect.at.y, effect.radius);
    g.addColorStop(0, rgba(effect.color, Math.min(1, a)));
    g.addColorStop(0.35, rgba(effect.color, Math.min(1, a) * 0.35));
    g.addColorStop(1, rgba(effect.color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(effect.at.x - effect.radius, effect.at.y - effect.radius, effect.radius * 2, effect.radius * 2);
    return;
  }
  if (effect.kind === "particles") {
    drawParticles(ctx, effect, particlesAt(scene, effect, t, index));
    return;
  }
  const blots = effect.kind === "steam" ? steamAt(scene, effect, t, index) : motesAt(scene, effect, t, index);
  for (const b of blots) softDot(ctx, effect.color, b);
}

function softDot(ctx: CanvasRenderingContext2D, color: [number, number, number], b: { x: number; y: number; radius: number; alpha: number }): void {
  if (b.alpha <= 0.002) return;
  const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.radius);
  g.addColorStop(0, rgba(color, b.alpha));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(b.x - b.radius, b.y - b.radius, b.radius * 2, b.radius * 2);
}

/** Embers and fireflies glow (added light); snow is soft; rain is thin slanted lines; leaves are turned ellipses. */
function drawParticles(ctx: CanvasRenderingContext2D, effect: Particles, particles: ReturnType<typeof particlesAt>): void {
  const glows = effect.style === "embers" || effect.style === "fireflies";
  ctx.globalCompositeOperation = glows ? "screen" : "source-over";
  for (const p of particles) {
    if (p.alpha <= 0.002) continue;
    if (effect.style === "rain") {
      const length = p.radius * 6;
      ctx.strokeStyle = rgba(effect.color, p.alpha);
      ctx.lineWidth = Math.max(1, p.radius * 0.4);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - Math.sin(p.angle) * length, p.y - Math.cos(p.angle) * length);
      ctx.stroke();
    } else if (effect.style === "leaves") {
      ctx.fillStyle = rgba(effect.color, p.alpha);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.radius, p.radius * 0.5, p.angle, 0, Math.PI * 2);
      ctx.fill();
    } else softDot(ctx, effect.color, { ...p, radius: glows ? p.radius * 2.5 : p.radius });
  }
}

/** One tint and a vignette over everything, so the cut-outs and the plate share one light. */
function grade(ctx: CanvasRenderingContext2D, scene: Scene, screen: { width: number; height: number }): void {
  const { width, height } = screen;
  const { tint, vignette } = scene.grade;
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "soft-light";
  ctx.fillStyle = rgba(tint.color, tint.amount);
  ctx.fillRect(0, 0, width, height);
  if (vignette > 0) {
    const r = Math.hypot(width, height) / 2;
    const g = ctx.createRadialGradient(width / 2, height / 2, r * 0.45, width / 2, height / 2, r);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, `rgba(${255 - 235 * vignette},${255 - 240 * vignette},${255 - 245 * vignette},1)`);
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  }
}

/** Plays the scene on `canvas` until the returned stop is called; a still frame under reduce-motion. */
export function play(canvas: HTMLCanvasElement, scene: Scene, images: Images, view?: () => View): () => void {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D canvas");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    drawScene(ctx, scene, images, 0, view?.());
    return () => undefined;
  }
  let frame = 0;
  const start = performance.now();
  const tick = (now: number) => {
    drawScene(ctx, scene, images, ((now - start) / 1000) % scene.loop, view?.());
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}
