/*
 * The lakes of a land, drawn (#1456, story 10, design 12 frame 07): each lake's shore as a closed ring in the pen's own
 * line, with the water laid inside it in the sea's colour (the day's blue-grey, or the mood's water: ice, lava), under
 * the ink so the rivers that run into it and out of it read over the water. The ground under a lake keeps its
 * heights, so the stamps (woods, hills, dunes) read it through `dryDraw`, which holds the lake's nodes under the sea.
 * Everything is keyed by metres, so a pan or a zoom leaves the shore where it was.
 */
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { visibleRuns } from "@/mapwright/lib/ink/land/landLines";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import { graded } from "@/mapwright/lib/ink/moods";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { OpSink, Rgb } from "@/mapwright/lib/ink/types";
import { inLake, onLake } from "@/mapwright/lib/land/lakes";
import type { LandGrid, LandLake } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

/** The sea's day colour, as landGroundWash lays it (a lake is the same water). */
const WATER: Rgb = [128, 170, 178];
/** How much of the water's colour a lake lays over the paper: the sea's, a little in from its shore. */
const WATER_ALPHA = 0.46;
/** Units under which a lake is too small to see: it is left out (its rivers still end in it). */
const LEAST_UNITS = 1.6;

/** The water's colour: the mood's own when it is not plain water (ice, lava). */
function waterTone(draw: LandDraw): Rgb {
  const { light, water } = draw.mood.mood;
  return water === "water" ? graded(light, WATER) : draw.mood.pigment("water");
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function boxOf(ring: readonly Point[]): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of ring) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1 };
}

/** The lakes the view shows and is near enough to see. */
function shown(draw: LandDraw): LandLake[] {
  const { sheet, view } = draw;
  const half = view.width / 2 + 4_000;
  const halfY = (sheet.height / sheet.k) / 2 + 4_000;
  return draw.model.lakes.filter((lake) => {
    const box = boxOf(lake.ring);
    if ((box.x1 - box.x0) * sheet.k < LEAST_UNITS && (box.y1 - box.y0) * sheet.k < LEAST_UNITS) return false;
    return box.x1 >= view.cx - half && box.x0 <= view.cx + half && box.y1 >= view.cy - halfY && box.y0 <= view.cy + halfY;
  });
}

const shoresOf = (lake: LandLake): Point[][] => [lake.ring, ...lake.islands];

/** The water of every lake on the wash layer, and its shore on the ink layer. */
export function lakeOps(draw: LandDraw, sink: OpSink): void {
  const { pen, sheet, hand, paint } = draw;
  const lakes = shown(draw);
  if (lakes.length === 0) return;
  if (paint.ground) {
    const rings = lakes.flatMap(shoresOf).map((shore) => sheet.ring(closed(shore), hand.wobble));
    sink.push("wash", { t: "fill", shape: shapeOf(rings, true), rgb: waterTone(draw), alpha: WATER_ALPHA });
  }
  for (const shore of lakes.flatMap(shoresOf)) {
    for (const run of visibleRuns(closed(shore), sheet)) {
      pen.line(sheet.ring(run, hand.wobble), false, { id: "coast", weight: 2, key: keyAt(run[0][0], run[0][1], 33) });
    }
  }
  pen.flush(sink, "ink");
}

/** A ring with its first point repeated at the end, as the coast's rings are. */
function closed(ring: readonly Point[]): Point[] {
  return [...ring, ring[0]];
}

const dried = new WeakMap<LandGrid, { lakes: readonly LandLake[]; grid: LandGrid }>();

/** `grid` with the nodes under a lake held below the sea, so what stands on land (stamps) is never drawn in a lake. */
export function lakesAsSea(grid: LandGrid, lakes: readonly LandLake[]): LandGrid {
  if (lakes.length === 0) return grid;
  const known = dried.get(grid);
  if (known && known.lakes === lakes) return known.grid;
  const height = grid.height.slice();
  for (const lake of lakes) {
    const box = boxOf(lake.ring);
    const c0 = Math.max(0, Math.ceil(box.x0 / grid.step) - grid.ix0);
    const c1 = Math.min(grid.cols - 1, Math.floor(box.x1 / grid.step) - grid.ix0);
    const r0 = Math.max(0, Math.ceil(box.y0 / grid.step) - grid.iy0);
    const r1 = Math.min(grid.rows - 1, Math.floor(box.y1 / grid.step) - grid.iy0);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (onLake(lake, (grid.ix0 + c) * grid.step, (grid.iy0 + r) * grid.step)) height[r * grid.cols + c] = -1;
      }
    }
  }
  const out = { ...grid, height };
  dried.set(grid, { lakes, grid: out });
  return out;
}

/** The draw as the stamps see it: the same, with the lakes' nodes under the sea. */
export function dryDraw(draw: LandDraw): LandDraw {
  const grid = lakesAsSea(draw.grid, draw.model.lakes);
  return grid === draw.grid ? draw : { ...draw, grid };
}

/** The lines of the sea's coast or soundings that are not under a lake: ground below the datum inside one has no coast. */
export function outOfLakes(lines: Point[][], lakes: readonly LandLake[]): Point[][] {
  return lines.filter((line) => line.filter(([x, y]) => inLake(lakes, x, y)).length < 0.8 * line.length);
}

/** `grid` with the nodes under a lake held on land, so the ground's wash lays no sea under its water. */
export function lakesAsLand(grid: LandGrid, lakes: readonly LandLake[]): LandGrid {
  let height: Float32Array | null = null;
  let shore: Float32Array | null = null;
  for (let i = 0; i < grid.height.length; i++) {
    if (grid.height[i] > 0) continue;
    if (!inLake(lakes, (grid.ix0 + (i % grid.cols)) * grid.step, (grid.iy0 + Math.floor(i / grid.cols)) * grid.step)) continue;
    height ??= grid.height.slice();
    shore ??= grid.shore.slice();
    height[i] = 1;
    shore[i] = 0;
  }
  return height && shore ? { ...grid, height, shore } : grid;
}
