/*
 * The quick drawing of a town that is still growing (#1456): flat shapes on paper, no lettering, a few
 * milliseconds. The finished map replaces it, so it only has to read as the same town.
 */
import { INK, PAPER, PIGMENTS } from "@/mapwright/lib/ink/palette";
import type { Rgb } from "@/mapwright/lib/ink/types";
import { unpack, type TownSnapshot } from "@/mapwright/lib/town/growth";
import { bornForPopulation, clamp, lerp } from "@/mapwright/lib/town/params";
import { SHEET_HEIGHT, SHEET_WIDTH, type Hand } from "@/mapwright/public/ink";
import type { Point, View } from "@/mapwright/public/types";

/** A village on the way to something bigger is shown at this many souls. */
const VILLAGE = 600;
/** Sheet widths the finished drawing takes at these populations, measured on default towns. */
const WIDTHS: readonly (readonly [souls: number, metres: number])[] = [[90, 455], [400, 550], [1000, 720], [2800, 1260], [10_000, 1770], [50_000, 3780]];
/** As the finished drawing: the sheet leans from the centre towards the crossing. */
const CROSSING_LEAN = 0.35;
/** The share of the sheet's width, from the centre, inside which lanes are drawn before the houses say which. */
const LANE_REACH = 0.3;

function widthFor(souls: number): number {
  const at = WIDTHS.findIndex(([n]) => n >= souls);
  if (at <= 0) return WIDTHS[at === 0 ? 0 : WIDTHS.length - 1][1];
  const [a, b] = [WIDTHS[at - 1], WIDTHS[at]];
  return lerp(a[1], b[1], clamp((souls - a[0]) / (b[0] - a[0]), 0, 1));
}

/** Where the sketch looks: the same for every stage, so the town grows in place. */
export function sketchView(snapshot: Pick<TownSnapshot, "centre" | "crossing">, souls: number): View {
  const [x, y] = snapshot.centre;
  const [bx, by] = snapshot.crossing ?? snapshot.centre;
  return { cx: lerp(x, bx, CROSSING_LEAN), cy: lerp(y, by, CROSSING_LEAN), width: widthFor(souls) };
}

const css = ([r, g, b]: Rgb, alpha = 1) => `rgba(${r},${g},${b},${alpha})`;

/** The canvas as a bare sheet: what is there before the generator has anything to tell. */
export function blankSheet(canvas: HTMLCanvasElement, hand: Hand): CanvasRenderingContext2D | null {
  canvas.width = SHEET_WIDTH;
  canvas.height = SHEET_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = css(PAPER[hand]);
  ctx.fillRect(0, 0, SHEET_WIDTH, SHEET_HEIGHT);
  return ctx;
}

export function drawSketch(canvas: HTMLCanvasElement, snapshot: TownSnapshot, { souls, hand }: { souls: number; hand: Hand }): void {
  const ctx = blankSheet(canvas, hand);
  if (!ctx) return;
  const view = sketchView(snapshot, souls);
  const scale = SHEET_WIDTH / view.width;
  const left = view.cx - view.width / 2;
  const top = view.cy - SHEET_HEIGHT / scale / 2;

  const trace = (lines: readonly Point[][], close: boolean) => {
    ctx.beginPath();
    for (const line of lines) {
      line.forEach(([x, y], i) => {
        const [px, py] = [(x - left) * scale, (y - top) * scale];
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      if (close) ctx.closePath();
    }
  };
  const stroke = (lines: readonly Point[][], metres: number, style: string) => {
    trace(lines, false);
    ctx.lineWidth = Math.max(1, metres * scale);
    ctx.strokeStyle = style;
    ctx.stroke();
  };

  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  trace(unpack(snapshot.water), true);
  ctx.fillStyle = css(PIGMENTS.water);
  ctx.fill("evenodd");

  stroke(unpack(snapshot.roads), 8, css(INK[hand], 0.55));
  const reach = view.width * LANE_REACH;
  const [cx, cy] = snapshot.centre;
  const near = ([x, y]: Point) => (x - cx) * (x - cx) + (y - cy) * (y - cy) <= reach * reach;
  stroke(unpack(snapshot.lanes).filter((lane) => lane.every(near)), 3.5, css(INK[hand], 0.4));

  const t = bornForPopulation(snapshot.stage === "village" ? Math.min(souls, VILLAGE) : souls);
  trace(unpack(snapshot.houses).filter((_, i) => snapshot.born[i] <= t), true);
  ctx.fillStyle = css(PIGMENTS.roof);
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = css(INK[hand], 0.7);
  ctx.stroke();

  stroke(unpack(snapshot.walls).filter((_, i) => snapshot.wallBorn[i] <= t), 4, css(INK[hand]));
}
