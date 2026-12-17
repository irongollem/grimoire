/*
 * Plays one layer of an ink scene on a canvas (#1456). Ops are in sheet units; `ratio` turns them into device
 * pixels. State that would leak from one op to the next (erasing, dashes, a glyph's turn, a clip) is undone
 * here, so no op depends on what was played before it.
 */
import type { FontSpec, ImageName, Op, Rgb, Shape } from "@/mapwright/lib/ink/types";

/** What the rasteriser uses of a 2D context; a canvas's and an OffscreenCanvas's both satisfy it. */
export type Ctx2D = Pick<
  CanvasRenderingContext2D,
  | "save"
  | "restore"
  | "setTransform"
  | "beginPath"
  | "closePath"
  | "moveTo"
  | "lineTo"
  | "arc"
  | "clip"
  | "fill"
  | "stroke"
  | "fillRect"
  | "fillText"
  | "strokeText"
  | "drawImage"
  | "createRadialGradient"
  | "setLineDash"
  | "fillStyle"
  | "strokeStyle"
  | "lineWidth"
  | "lineCap"
  | "lineJoin"
  | "globalAlpha"
  | "globalCompositeOperation"
  | "imageSmoothingEnabled"
  | "imageSmoothingQuality"
  | "font"
  | "textAlign"
  | "textBaseline"
> & { readonly canvas: { readonly width: number; readonly height: number } };

/** The pictures the image ops name. The caller owns them and builds each pattern on the context it passes. */
export interface ImageSource {
  drawable(name: ImageName): CanvasImageSource | undefined;
  /** A repeating pattern of the picture, for a tiled op; a pixel of it covers one sheet unit. */
  pattern(name: ImageName): CanvasPattern | undefined;
}

/** Device pixels; a thinner stroke disappears on a small screen. */
const MIN_STROKE = 0.6;

/** The CSS font of a spec. Whoever measures text must use this too, or glyphs are spaced for another face. */
export function cssFont(font: FontSpec): string {
  return `${font.style} ${font.weight} ${font.size}px "${font.family}", Georgia, serif`;
}

const rgba = (rgb: Rgb, alpha: number) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;

function trace(ctx: Ctx2D, shape: Shape): void {
  const { points, starts, closed } = shape;
  ctx.beginPath();
  for (let s = 0; s < starts.length; s++) {
    const first = 2 * starts[s];
    const end = s + 1 < starts.length ? 2 * starts[s + 1] : points.length;
    ctx.moveTo(points[first], points[first + 1]);
    for (let i = first + 2; i < end; i += 2) ctx.lineTo(points[i], points[i + 1]);
    if (closed) ctx.closePath();
  }
}

function disc(ctx: Ctx2D, x: number, y: number, r: number): void {
  ctx.moveTo(x + r, y);
  ctx.arc(x, y, r, 0, 2 * Math.PI);
}

export function playLayer(ctx: Ctx2D, ops: readonly Op[], images: ImageSource, ratio: number): void {
  const width = ctx.canvas.width / ratio;
  const height = ctx.canvas.height / ratio;
  const strokeWidth = (units: number) => Math.max(units * ratio, MIN_STROKE) / ratio;
  const sheet = () => ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  let turned = false;
  let font: FontSpec | undefined;

  sheet();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.setLineDash([]);

  for (const op of ops) {
    if (op.t !== "glyph" && turned) {
      sheet();
      turned = false;
    }
    const erase = "erase" in op && op.erase === true;
    if (erase) ctx.globalCompositeOperation = "destination-out";

    switch (op.t) {
      case "fill":
      case "stroke": {
        if (op.clip) {
          ctx.save();
          trace(ctx, op.clip);
          ctx.clip();
        }
        trace(ctx, op.shape);
        if (op.t === "fill") {
          ctx.fillStyle = rgba(op.rgb, op.alpha);
          ctx.fill();
        } else {
          ctx.strokeStyle = rgba(op.rgb, op.alpha);
          ctx.lineWidth = strokeWidth(op.width);
          ctx.lineCap = op.cap;
          ctx.lineJoin = op.join;
          if (op.dash) ctx.setLineDash([...op.dash]);
          ctx.stroke();
          if (op.dash) ctx.setLineDash([]);
        }
        if (op.clip) ctx.restore();
        break;
      }
      case "discs": {
        const { xyr, outline } = op;
        ctx.fillStyle = rgba(op.rgb, op.alpha);
        if (outline) {
          ctx.strokeStyle = rgba(outline.rgb, outline.alpha);
          ctx.lineWidth = strokeWidth(outline.width);
          // One path each, so a disc covers the outline of the one behind it.
          for (let i = 0; i < xyr.length; i += 3) {
            ctx.beginPath();
            disc(ctx, xyr[i], xyr[i + 1], xyr[i + 2]);
            ctx.fill();
            ctx.stroke();
          }
        } else {
          ctx.beginPath();
          for (let i = 0; i < xyr.length; i += 3) disc(ctx, xyr[i], xyr[i + 1], xyr[i + 2]);
          ctx.fill();
        }
        break;
      }
      case "glyph": {
        const a = ratio * op.scale * op.cos;
        const b = ratio * op.scale * op.sin;
        ctx.setTransform(a, b, -b, a, ratio * op.x, ratio * op.y);
        turned = true;
        if (op.font !== font) {
          font = op.font;
          ctx.font = cssFont(font);
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
        }
        const colour = rgba(op.rgb, op.alpha);
        if (op.halo) {
          ctx.strokeStyle = colour;
          ctx.lineWidth = op.halo / op.scale;
          ctx.lineJoin = "round";
          ctx.strokeText(op.text, 0, 0);
        }
        ctx.fillStyle = colour;
        ctx.fillText(op.text, 0, 0);
        break;
      }
      case "image": {
        ctx.globalAlpha = op.alpha;
        if (op.tile) {
          const pattern = images.pattern(op.image);
          if (!pattern) throw new Error(`No pattern for the image "${op.image}"`);
          ctx.fillStyle = pattern;
          ctx.fillRect(0, 0, width, height);
        } else {
          const drawable = images.drawable(op.image);
          if (!drawable) throw new Error(`No picture for the image "${op.image}"`);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(drawable, 0, 0, width, height);
        }
        ctx.globalAlpha = 1;
        break;
      }
      case "radial": {
        const gradient = ctx.createRadialGradient(op.x, op.y, op.r0, op.x, op.y, op.r1);
        let outer = 0;
        let outerAt = -1;
        for (const [offset, rgb, alpha] of op.stops) {
          gradient.addColorStop(offset, rgba(rgb, alpha));
          if (offset >= outerAt) {
            outerAt = offset;
            outer = alpha;
          }
        }
        ctx.fillStyle = gradient;
        // Past r1 the last stop carries on, so only a gradient that fades out can be painted in its own square.
        if (outer === 0) ctx.fillRect(op.x - op.r1, op.y - op.r1, 2 * op.r1, 2 * op.r1);
        else ctx.fillRect(0, 0, width, height);
        break;
      }
    }

    if (erase) ctx.globalCompositeOperation = "source-over";
  }
  if (turned) sheet();
}
