/*
 * Plays an ink scene on canvases (#1456). The base (paper, ground, wash) and the ink are kept as canvases of
 * their own, so a change of paint redraws only the base. A caller empties the slot it wants redrawn and builds
 * the scene with the matching parts; a slot that is filled is composed as it stands.
 */
import { playLayer, type Ctx2D, type ImageSource } from "@/mapwright/lib/ink/raster";
import type { Op, ImageName, InkScene, LayerId, RasterImage } from "@/mapwright/lib/ink/types";

export type RenderCtx = Ctx2D &
  Pick<CanvasRenderingContext2D, "createImageData" | "putImageData" | "createPattern" | "shadowColor" | "shadowBlur">;

export interface CanvasLike {
  width: number;
  height: number;
  getContext(id: "2d"): unknown;
}

export interface LayerCache {
  base: CanvasLike | null;
  ink: CanvasLike | null;
}

export type MakeCanvas = (width: number, height: number) => CanvasLike;

/** `letters` is the finished picture: the two kept layers with the edge, lettering and furniture over them. */
export type DrawnPhase = "base" | "ink" | "letters";

/**
 * One half of a picture, for painting over (M3d). "bare" is the base and the ink alone; its scene is built with
 * `lettered: false`. "lettering" is what goes back on top: the sheet's edge, the names and the furniture, on a
 * transparent canvas. Neither has the grain or the pins.
 */
export type Plate = "bare" | "lettering";

/** The soft bed a water's name gets on a painting, as a district's or a landmark's has on the drawn sheet. */
const WATER_BED = [
  { halo: 11, alpha: 0.55 },
  { halo: 6, alpha: 0.85 },
];

/**
 * The water's names are thin, pale ink, which dark painted water swallows. On the lettering plate they get a bed of
 * paper under them (all beds first, so none washes over another name) and full ink.
 */
export function bedWaterNames({ layers, paper, water }: InkScene): Op[] {
  const isWater = (op: Op) => op.t === "glyph" && !op.halo && op.rgb.every((c, i) => c === water[i]);
  const names = layers.letters.filter(isWater);
  const beds = WATER_BED.flatMap(({ halo, alpha }) => names.map((op) => ({ ...op, rgb: paper, halo, alpha })));
  return [...beds, ...layers.letters.map((op) => (isWater(op) ? { ...op, alpha: 1 } : op))];
}

/** How far a name's light reaches on the lettering plate, in sheet units. */
const NAME_GLOW = 4;

function context(canvas: CanvasLike): RenderCtx {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser would not give a canvas to draw on.");
  return ctx as RenderCtx;
}

function imageSource(images: InkScene["images"], make: MakeCanvas, on: RenderCtx): ImageSource {
  const pictures = new Map<ImageName, CanvasImageSource>();
  const picture = (name: ImageName): CanvasImageSource | undefined => {
    const held = pictures.get(name);
    if (held) return held;
    const raster: RasterImage | undefined = images[name];
    if (!raster) return undefined;
    const canvas = make(raster.cols, raster.rows);
    const ctx = context(canvas);
    const data = ctx.createImageData(raster.cols, raster.rows);
    data.data.set(raster.rgba);
    ctx.putImageData(data, 0, 0);
    const drawable = canvas as unknown as CanvasImageSource;
    pictures.set(name, drawable);
    return drawable;
  };
  return {
    drawable: picture,
    pattern: (name) => {
      const tile = picture(name);
      return tile ? (on.createPattern(tile, "repeat") ?? undefined) : undefined;
    },
  };
}

export function renderScene(
  scene: InkScene,
  cache: LayerCache,
  make: MakeCanvas,
  ratio: number,
  onDrawn?: (phase: DrawnPhase) => void,
  plate?: Plate,
): CanvasLike {
  const width = Math.floor(scene.width * ratio);
  const height = Math.floor(scene.height * ratio);

  const paint = (canvas: CanvasLike, layers: readonly LayerId[]) => {
    const ctx = context(canvas);
    const images = imageSource(scene.images, make, ctx);
    for (const layer of layers) playLayer(ctx, scene.layers[layer], images, ratio);
  };
  const kept = (layers: readonly LayerId[]) => {
    const canvas = make(width, height);
    paint(canvas, layers);
    return canvas;
  };

  if (plate === "lettering") {
    const lettering = kept(["fade"]);
    // A painting has no pale paper under a name, so each gets a soft light of the paper's colour. Twice, which
    // also firms up the names the drawn sheet letters thinly (seas, realms).
    const names = make(width, height);
    playLayer(context(names), bedWaterNames(scene), imageSource(scene.images, make, context(names)), ratio);
    const under = context(lettering);
    under.setTransform(1, 0, 0, 1, 0, 0);
    under.shadowColor = `rgb(${scene.paper.join(" ")})`;
    under.shadowBlur = NAME_GLOW * ratio;
    for (let pass = 0; pass < 2; pass++) under.drawImage(names as unknown as CanvasImageSource, 0, 0);
    under.shadowBlur = 0;
    under.shadowColor = "transparent";
    paint(lettering, ["furniture"]);
    onDrawn?.("letters");
    return lettering;
  }

  cache.base ??= kept(["paper", "ground", "wash"]);
  onDrawn?.("base");
  cache.ink ??= kept(["ink"]);
  onDrawn?.("ink");

  const out = make(width, height);
  const ctx = context(out);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(cache.base as unknown as CanvasImageSource, 0, 0);
  ctx.drawImage(cache.ink as unknown as CanvasImageSource, 0, 0);
  if (plate !== "bare") paint(out, ["fade", "letters", "furniture", "overlay"]);
  onDrawn?.("letters");
  return out;
}
