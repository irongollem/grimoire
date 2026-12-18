/*
 * What every stamp of a land shares (#1456, story 10, design 12 frames 07 and 10): where the spots lie, how many of
 * them a view asks for, and how the ground under one is read. A spot is a function of its cell in metres and of
 * nothing else, so a pan, a zoom or a bigger window never moves one; zooming only turns on a finer level of cells (and
 * thins out the coarser ones), and a new level grows from nothing, so no stamp pops.
 *
 * The canvas had two fixed levels and switched between them at one zoom. Here a level is a cell of `cell / 2^n`
 * metres, drawn when that cell is wide enough on the sheet to hold a mark.
 */
import { rand01, type StageKey } from "@/mapwright/lib/hash";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import { nodeOf } from "@/mapwright/lib/land/nodes";
import { smoothstep } from "@/mapwright/lib/town/params";
import { LAND_SHEET, type LandGrid, type LandSettlement } from "@/mapwright/public/land";
import type { Box } from "@/mapwright/lib/ink/types";

/** Metres in the reference drawing's unit: its 5-unit cell is about 2 km. */
export const CANVAS_UNIT = 402;

/** The reference drawing's units on the sheet at this zoom: 1 is the whole land at the sheet's width. */
export const canvasScale = (draw: LandDraw): number => draw.sheet.k * CANVAS_UNIT;

/** Cells nearer a level than this are not walked: a degenerate view cannot ask for millions of them. */
const MOST_CELLS = 160_000;

export interface LevelRule {
  /** Metres: the side of a level 0 cell. Level n is `cell / 2^n`. */
  cell: number;
  levels: number;
  /** Cell width in sheet units at which a level begins to grow in, and at which it is full grown. */
  minU: number;
  fullU: number;
  /** Cell width at which a level begins to thin out, and at which none of it is left. */
  outU: number;
  deadU: number;
}

export interface Spot {
  /** Metres. */
  x: number;
  y: number;
  /** Two more rolls, 0..1, that the stamp reads for its shape. */
  h1: number;
  h2: number;
  /** One more roll, 0..1, that a level reads to thin itself (a finer level keeps only a share of its spots). */
  pick: number;
  level: number;
  /** The level's cell in sheet units. */
  u: number;
  /** 0..1: how far the level has grown in. A stamp's size is multiplied by it. */
  grow: number;
}

/** The sheet rectangle of the view in metres, widened by `margin`. */
export function viewBounds(draw: LandDraw, margin: number): { x0: number; y0: number; x1: number; y1: number } {
  const { sheet } = draw;
  const halfX = sheet.view.width / 2;
  const halfY = sheet.height / (2 * sheet.k);
  return {
    x0: Math.max(LAND_SHEET.x0, sheet.view.cx - halfX - margin),
    x1: Math.min(LAND_SHEET.x1, sheet.view.cx + halfX + margin),
    y0: Math.max(LAND_SHEET.y0, sheet.view.cy - halfY - margin),
    y1: Math.min(LAND_SHEET.y1, sheet.view.cy + halfY + margin),
  };
}

/**
 * The spots of every level the view shows, level by level. Each is at a jittered place in its cell (alternate rows
 * leant half a cell, as the canvas leant them), and a level that is going out keeps the share of its spots whose own
 * roll is under what is left, so it thins instead of vanishing at once.
 */
export function spotsOf(draw: LandDraw, rule: LevelRule, st: StageKey, margin: number): Spot[] {
  const { sheet } = draw;
  const bounds = viewBounds(draw, margin);
  const out: Spot[] = [];
  for (let level = 0; level < rule.levels; level++) {
    const cell = rule.cell / (1 << level);
    const u = cell * sheet.k;
    if (u < rule.minU) break;
    const grow = smoothstep(rule.minU, rule.fullU, u);
    const keep = 1 - smoothstep(rule.outU, rule.deadU, u);
    if (keep <= 0) continue;
    const cx0 = Math.floor(bounds.x0 / cell) - 1;
    const cx1 = Math.ceil(bounds.x1 / cell);
    const cy0 = Math.floor(bounds.y0 / cell) - 1;
    const cy1 = Math.ceil(bounds.y1 / cell);
    if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > MOST_CELLS) continue;
    const slot = level * 8;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        if (keep < 1 && rand01(sheet.seed, st, cx, cy, slot + 4) >= keep) continue;
        out.push({
          x: (cx + 0.15 + 0.7 * rand01(sheet.seed, st, cx, cy, slot) + (cy & 1) * 0.5) * cell,
          y: (cy + 0.15 + 0.7 * rand01(sheet.seed, st, cx, cy, slot + 1)) * cell,
          h1: rand01(sheet.seed, st, cx, cy, slot + 2),
          h2: rand01(sheet.seed, st, cx, cy, slot + 3),
          pick: rand01(sheet.seed, st, cx, cy, slot + 5),
          level,
          u,
          grow,
        });
      }
    }
  }
  return out;
}

/**
 * The ground under a point, read from the view's own window where it reaches and from the base land beyond. `at`
 * answers false off the sheet; after a true answer the channels read the node it chose.
 */
export interface Field {
  at(x: number, y: number): boolean;
  /** Whether the point and the four points `r` metres round it are above the sea. */
  landAround(x: number, y: number, r: number): boolean;
  height(): number;
  ridge(): number;
  warmth(): number;
  wetness(): number;
  biome(): number;
  cover(): number;
}

function reaches(grid: LandGrid, x: number, y: number): boolean {
  return (
    x >= grid.ix0 * grid.step &&
    x <= (grid.ix0 + grid.cols - 1) * grid.step &&
    y >= grid.iy0 * grid.step &&
    y <= (grid.iy0 + grid.rows - 1) * grid.step
  );
}

export function fieldOf(draw: LandDraw): Field {
  let grid = draw.grid;
  let i = 0;
  const at = (x: number, y: number): boolean => {
    if (x < LAND_SHEET.x0 || x > LAND_SHEET.x1 || y < LAND_SHEET.y0 || y > LAND_SHEET.y1) return false;
    grid = reaches(draw.grid, x, y) ? draw.grid : draw.model.grid;
    i = nodeOf(grid, x, y);
    return true;
  };
  return {
    at,
    landAround: (x, y, r) => {
      for (const [dx, dy] of [
        [0, 0],
        [r, 0],
        [-r, 0],
        [0, r],
        [0, -r],
      ] as const) {
        if (!at(x + dx, y + dy) || grid.height[i] <= 0) return false;
      }
      return true;
    },
    height: () => grid.height[i],
    ridge: () => grid.ridge[i],
    warmth: () => grid.warmth[i],
    wetness: () => grid.wetness[i],
    biome: () => grid.biome[i],
    cover: () => grid.cover[i],
  };
}

/**
 * The settlements that exist at the year, as a test of whether a point lies within a settlement's cleared ground. The
 * canvas kept its woods and dunes this far from a place, by tier.
 */
export const CLEARING: readonly number[] = [9, 15, 24, 32];

export function clearingOf(settlements: readonly LandSettlement[], shownTier: (s: LandSettlement) => number): (x: number, y: number) => boolean {
  const near = settlements.map((s) => ({ x: s.x, y: s.y, r: CLEARING[shownTier(s)] * CANVAS_UNIT })).filter((s) => s.r > 0);
  return (x, y) => {
    for (const s of near) {
      if (Math.abs(s.x - x) < s.r && Math.abs(s.y - y) < s.r && (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) < s.r * s.r) return true;
    }
    return false;
  };
}

/**
 * Whether a point lies in ground a region's own people have cleared: within a hamlet's clearing, or on (or just
 * beside) one of the fields round it. A forest sea would otherwise leave a hamlet no room for fields. Hamlets and
 * fields exist only at a region window, and only the ones the year has reached.
 */
export function clearedByRegion(detail: LandDraw["detail"], growth: number): (x: number, y: number) => boolean {
  const hamlets = (detail?.hamlets ?? []).filter((h) => h.born <= growth);
  const reach = CLEARING[0] * CANVAS_UNIT;
  const plots = (detail?.fields ?? [])
    .filter((f) => f.born <= growth && f.ring.length > 0)
    .map((f) => {
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const [x, y] of f.ring) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
      return { x0: x0 - FIELD_MARGIN, y0: y0 - FIELD_MARGIN, x1: x1 + FIELD_MARGIN, y1: y1 + FIELD_MARGIN };
    });
  return (x, y) => {
    for (const h of hamlets) if (Math.abs(h.x - x) < reach && Math.abs(h.y - y) < reach && (h.x - x) * (h.x - x) + (h.y - y) * (h.y - y) < reach * reach) return true;
    for (const p of plots) if (x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1) return true;
    return false;
  };
}

/** Metres of bare ground kept round a field's box. */
const FIELD_MARGIN = 120;

/** The tier a settlement shows at a year: a village at its founding, then one tier each 0.2 of a year, up to its own. */
export function tierAt(s: LandSettlement, growth: number): number {
  if (growth < s.born) return -1;
  return Math.min(s.tier, Math.floor((growth - s.born) / 0.2));
}

/** True when the box is within the sheet, so a stamp off it is neither drawn nor kept clear of. */
export function onSheet(box: Box, width: number, height: number): boolean {
  return box.x1 > -20 && box.y1 > -20 && box.x0 < width + 20 && box.y0 < height + 20;
}
