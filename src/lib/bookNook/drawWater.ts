/** Draws a water touch: takes what is painted under its box and lays it back, moved (./water.ts). */
import type { Scene } from "./scene.ts";
import { glintAlpha, glintAt, rippleAt, rippleReach, rollAt, rowAt, swellsAt, type Water } from "./water.ts";

/** Rows the water is moved in, at most: a television's is moved three pixels at a time, which nobody sees. */
const ROWS = 360;
/** Soft edges, as a share of the box: the sides and the foot blend, the line stays a line. */
const SOFT = 0.07;
const SOFT_LINE = 0.01;

interface Pads {
  under: HTMLCanvasElement;
  moved: HTMLCanvasElement;
  /** Only the bright spots of what is under: multiplied by itself, the rest falls away. */
  bright: HTMLCanvasElement;
}
const pads = new WeakMap<CanvasRenderingContext2D, Pads>();

function padsFor(ctx: CanvasRenderingContext2D, w: number, h: number): Pads {
  let p = pads.get(ctx);
  if (!p) {
    p = { under: document.createElement("canvas"), moved: document.createElement("canvas"), bright: document.createElement("canvas") };
    pads.set(ctx, p);
  }
  for (const canvas of [p.under, p.moved, p.bright]) {
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  }
  return p;
}

function fresh(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const c = canvas.getContext("2d");
  if (!c) throw new Error("No 2D canvas");
  c.globalCompositeOperation = "source-over";
  c.globalAlpha = 1;
  c.imageSmoothingQuality = "high";
  c.clearRect(0, 0, canvas.width, canvas.height);
  return c;
}

/** `ctx` is in room space, as every effect is drawn. */
export function drawWater(ctx: CanvasRenderingContext2D, scene: Scene, water: Water, t: number): void {
  if (water.strength <= 0) return;
  const m = ctx.getTransform();
  const box = { x: water.area.x * m.a + m.e, y: water.area.y * m.d + m.f, w: water.area.w * m.a, h: water.area.h * m.d };
  // Only what the canvas shows is taken; rows are still reckoned from the whole box.
  const x = Math.max(0, Math.floor(box.x));
  const y = Math.max(0, Math.floor(box.y));
  const w = Math.min(ctx.canvas.width, Math.ceil(box.x + box.w)) - x;
  const h = Math.min(ctx.canvas.height, Math.ceil(box.y + box.h)) - y;
  if (w < 2 || h < 2) return;

  const { under, moved, bright } = padsFor(ctx, w, h);
  fresh(under).drawImage(ctx.canvas, x, y, w, h, 0, 0, w, h);
  const b = fresh(bright);
  b.drawImage(under, 0, 0);
  b.globalCompositeOperation = "multiply";
  b.drawImage(under, 0, 0);
  const c = fresh(moved);
  const rowHeight = Math.max(2, Math.ceil(h / ROWS));
  const swells = swellsAt(scene, water.flow, t);
  const middle = box.x + box.w / 2 - x;
  const top = box.y - y;

  const lay = (paint: HTMLCanvasElement, row: number, f: number, d: number, dx: number, dy: number) => {
    const { from: at, scale: nearer } = rowAt(f, d);
    const from = rollAt(scene, water, at, t);
    // A hair wider than it must be, so a row pushed sideways never uncovers the box's edge.
    const scale = nearer * (1 + (2 * rippleReach(water, f) * box.h) / w);
    const sw = w / scale;
    // The point of the still painting that lands at the row's left end.
    const sx = middle - (middle + dx) / scale;
    const sy = Math.min(h - rowHeight, Math.max(0, top + from * box.h + dy - rowHeight / 2));
    c.drawImage(paint, sx, sy, sw, rowHeight / nearer, 0, row, w, rowHeight);
  };
  for (let row = 0; row < h; row += rowHeight) {
    const f = Math.min(1, Math.max(0, (row + rowHeight / 2 - top) / box.h));
    const push = rippleAt(scene, water, f, t) * box.h;
    const glint = glintAt(scene, water, f, t);
    c.globalCompositeOperation = "source-over";
    for (const swell of swells) {
      c.globalAlpha = swell.alpha;
      lay(under, row, f, swell.d, push, 0);
    }
    // Laid only where it is brighter than what is there, so a highlight slides over the water and nothing else is
    // doubled (a whole copy laid over itself blurred the near water).
    c.globalCompositeOperation = "lighten";
    for (const swell of swells) {
      c.globalAlpha = glintAlpha(water) * swell.seen;
      if (c.globalAlpha < 0.02) continue;
      for (const side of [1, -1]) lay(bright, row, f, swell.d, push + side * glint.dx * box.h, side * glint.dy * box.h);
    }
  }
  soften(c, scene, water, { x: box.x - x, y: box.y - y, w: box.w, h: box.h }, w, h);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.drawImage(moved, x, y);
}

/** Fades the moved water into the painting at the box's edges, except where the box runs to the room's own edge. */
function soften(c: CanvasRenderingContext2D, scene: Scene, water: Water, box: { x: number; y: number; w: number; h: number }, w: number, h: number): void {
  const { area } = water;
  const inside = { left: area.x > 0, right: area.x + area.w < scene.size.width, foot: area.y + area.h < scene.size.height };
  c.globalCompositeOperation = "destination-in";
  c.globalAlpha = 1;
  const across = c.createLinearGradient(box.x, 0, box.x + box.w, 0);
  across.addColorStop(0, inside.left ? "rgba(0,0,0,0)" : "#000");
  across.addColorStop(SOFT, "#000");
  across.addColorStop(1 - SOFT, "#000");
  across.addColorStop(1, inside.right ? "rgba(0,0,0,0)" : "#000");
  c.fillStyle = across;
  c.fillRect(0, 0, w, h);
  const down = c.createLinearGradient(0, box.y, 0, box.y + box.h);
  down.addColorStop(0, "rgba(0,0,0,0)");
  down.addColorStop(SOFT_LINE, "#000");
  down.addColorStop(1 - SOFT, "#000");
  down.addColorStop(1, inside.foot ? "rgba(0,0,0,0)" : "#000");
  c.fillStyle = down;
  c.fillRect(0, 0, w, h);
}
