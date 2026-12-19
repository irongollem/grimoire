/*
 * No long ruled stretch of coast: where a base grid's coast stays near one straight line for tens of kilometres, the
 * nodes round that stretch read the grid through a bent copy of their position, so the shore there gains bays and
 * headlands and the rest of the land is untouched. Regions lock their coast to the base, so they follow.
 */
import { stage } from "@/mapwright/lib/hash";
import { fbm, type FbmSpec } from "@/mapwright/lib/noise";
import { compileStrokes } from "@/mapwright/lib/strokes";
import { coastOf } from "@/mapwright/lib/land/coast";
import { RIM } from "@/mapwright/lib/land/ground";
import { heightAt, shoreOf } from "@/mapwright/lib/land/grid";
import { BASE_LOD, SHEET_H, SHEET_W, smoothstep } from "@/mapwright/lib/land/params";
import type { LandGrid } from "@/mapwright/public/land";
import type { Point, Seed, Stroke } from "@/mapwright/public/types";

/** Metres a coast may stray from a straight line and still be called ruled. */
export const RULED = 3000;
/** Metres of straight line from which a ruled stretch is bent. */
const LONG = 25_000;
/** Metres either side of the stretch that the bend reaches. */
const REACH = 10_000;
/** Metres a node's reading moves for each unit of noise. */
const BEND = 16_000;
/** A guard only: each pass bends what is still straight, with its own noise. */
const PASSES = 8;
const SPEC: FbmSpec = { top: 14, bottom: 12, gain: 0.7 };
const BEND_X = stage("land.bendx");
const BEND_Y = stage("land.bendy");

/** The stretches of `line` that stay within `RULED` of the chord across them for over `longer` metres, as their two ends. */
export function ruledRuns(line: readonly Point[], longer: number): [Point, Point][] {
  const strays = (from: number, to: number): boolean => {
    const dx = line[to][0] - line[from][0];
    const dy = line[to][1] - line[from][1];
    const chord = Math.sqrt(dx * dx + dy * dy);
    for (let i = from + 1; i < to; i++) {
      if (Math.abs((line[i][0] - line[from][0]) * dy - (line[i][1] - line[from][1]) * dx) > RULED * chord) return true;
    }
    return false;
  };
  const runs: [Point, Point][] = [];
  let to = 1;
  let done = 0;
  for (let from = 0; from < line.length - 1; from++) {
    to = Math.max(to, from + 1);
    while (to + 1 < line.length && !strays(from, to + 1)) to++;
    const dx = line[to][0] - line[from][0];
    const dy = line[to][1] - line[from][1];
    if (to > done && dx * dx + dy * dy > longer * longer) {
      runs.push([line[from], line[to]]);
      done = to;
      from = to - 1;
    }
  }
  return runs;
}

/** How strongly each node is bent: 1 on a ruled stretch, fading to 0 at `REACH` from it. */
function weights(grid: LandGrid, runs: readonly [Point, Point][]): Map<number, number> {
  const { cols, rows, step, ix0, iy0 } = grid;
  const out = new Map<number, number>();
  for (const [[ax, ay], [bx, by]] of runs) {
    const dx = bx - ax;
    const dy = by - ay;
    const c1 = Math.min(cols - 1, Math.floor((Math.max(ax, bx) + REACH) / step) - ix0);
    const r1 = Math.min(rows - 1, Math.floor((Math.max(ay, by) + REACH) / step) - iy0);
    for (let r = Math.max(0, Math.ceil((Math.min(ay, by) - REACH) / step) - iy0); r <= r1; r++) {
      for (let c = Math.max(0, Math.ceil((Math.min(ax, bx) - REACH) / step) - ix0); c <= c1; c++) {
        const px = (ix0 + c) * step - ax;
        const py = (iy0 + r) * step - ay;
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
        const ex = px - t * dx;
        const ey = py - t * dy;
        const weight = 1 - smoothstep(0, REACH, Math.sqrt(ex * ex + ey * ey));
        const i = r * cols + c;
        if (weight > (out.get(i) ?? 0)) out.set(i, weight);
      }
    }
  }
  return out;
}

/** Whether the DM's brush made the ground at a point land or water: a coast drawn by hand stays where it was drawn. */
function paintedBy(strokes: readonly Stroke[]): (x: number, y: number) => boolean {
  const shaping = strokes.filter((s) => s.kind === "sea" || s.kind === "water" || s.kind === "land");
  if (shaping.length === 0) return () => false;
  const brush = compileStrokes(shaping, { waterDepth: 1, rise: 0 });
  return (x, y) =>
    [-500, 500].some((height) => {
      const probe = { height, cover: 0, clear: 0, arid: 0, frozen: 0 };
      brush.apply(probe, x, y);
      return probe.height !== height;
    });
}

/** Bends `grid` in place wherever its coast is ruled; the rim of the sheet stays sea. */
export function breakStraights(grid: LandGrid, seed: Seed, strokes: readonly Stroke[] = []): void {
  const { cols, step, ix0, iy0 } = grid;
  const painted = paintedBy(strokes);
  for (let pass = 0; pass < PASSES; pass++) {
    const runs = coastOf(grid).flatMap((line) => ruledRuns(line, LONG));
    if (runs.length === 0) return;
    const was = { ...grid, height: grid.height.slice(), ridge: grid.ridge.slice(), warmth: grid.warmth.slice(), wetness: grid.wetness.slice(), biome: grid.biome.slice(), cover: grid.cover.slice() };
    for (const [i, weight] of weights(grid, runs)) {
      const x = (ix0 + (i % cols)) * step;
      const y = (iy0 + Math.floor(i / cols)) * step;
      if (painted(x, y)) continue;
      // Each pass reads its own noise, off to one side.
      const nx = x + pass * 1_048_576;
      const fromX = x + weight * BEND * fbm(seed, BEND_X, nx, y, SPEC, BASE_LOD);
      const fromY = y + weight * BEND * fbm(seed, BEND_Y, nx, y, SPEC, BASE_LOD);
      const height = heightAt(was, fromX, fromY);
      const inset = Math.min(0.5 - Math.abs(x / SHEET_W), 0.5 - Math.abs(y / SHEET_H));
      if (inset < RIM && height > 0) continue;
      const col = Math.max(0, Math.min(cols - 1, Math.round(fromX / step) - ix0));
      const row = Math.max(0, Math.min(grid.rows - 1, Math.round(fromY / step) - iy0));
      const from = row * cols + col;
      grid.height[i] = height;
      grid.ridge[i] = was.ridge[from];
      grid.warmth[i] = was.warmth[from];
      grid.wetness[i] = was.wetness[from];
      grid.biome[i] = was.biome[from];
      grid.cover[i] = was.cover[from];
    }
    shoreOf(grid);
  }
}
