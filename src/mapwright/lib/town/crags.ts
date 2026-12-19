/*
 * Cliffs nobody painted (#1456): where the ground of hills or mountains drops sharply, the upper edge of the drop
 * is a crest, the same shape as a brushed cliff's (high ground on the left of travel). Derived from the heights
 * each time and never stored in the recipe. The slope is read over `REACH_NODES` nodes to each side, so a bump
 * no bigger than a house is not a crag, and water's own banks are left out.
 */
import { contourLines } from "@/mapwright/lib/land/coast";
import { chaikin } from "@/mapwright/lib/polyline";
import type { Cliff } from "@/mapwright/lib/strokes";
import type { Point } from "@/mapwright/public/types";

/** Rise over run past which the ground is a crag. Hills seldom pass it; mountains do in a few places. */
export const CRAG = 0.43;
/** Metres of crest, at least: a shorter one reads as a speck. */
export const CRAG_LENGTH = 70;
/** Nodes to each side the slope is read across: 24 m at a step of 8. */
const REACH_NODES = 3;
/** Metres kept clear of water and of brushed cliffs, whose own banks and faces are steep. */
export const CRAG_APART = 40;

export interface CragGround {
  cols: number;
  rows: number;
  step: number;
  ix0: number;
  iy0: number;
  height: ArrayLike<number>;
}

export function cragsOf(window: CragGround, apart: (x: number, y: number) => boolean): Cliff[] {
  const { cols, rows, step, ix0, iy0, height } = window;
  const gx = new Float64Array(cols * rows);
  const gy = new Float64Array(cols * rows);
  const steep = new Float64Array(cols * rows);
  // The margin stays flat: a slope read off the sheet's edge would be half a slope.
  for (let r = REACH_NODES; r < rows - REACH_NODES; r++) {
    for (let c = REACH_NODES; c < cols - REACH_NODES; c++) {
      const at = r * cols + c;
      const run = 2 * REACH_NODES * step;
      gx[at] = (height[at + REACH_NODES] - height[at - REACH_NODES]) / run;
      gy[at] = (height[at + REACH_NODES * cols] - height[at - REACH_NODES * cols]) / run;
      steep[at] = Math.sqrt(gx[at] * gx[at] + gy[at] * gy[at]);
    }
  }

  const nodeOf = (x: number, y: number): number => {
    const c = Math.max(0, Math.min(cols - 1, Math.round(x / step) - ix0));
    const r = Math.max(0, Math.min(rows - 1, Math.round(y / step) - iy0));
    return r * cols + c;
  };

  const crags: Cliff[] = [];
  /** A run of the contour along the top of a drop: oriented, and kept when it is long enough. */
  function keep(run: Point[]): void {
    let length = 0;
    for (let i = 1; i < run.length; i++) {
      const dx = run[i][0] - run[i - 1][0];
      const dy = run[i][1] - run[i - 1][1];
      length += Math.sqrt(dx * dx + dy * dy);
    }
    if (length < CRAG_LENGTH) return;
    // The low side of travel is its right, so the ground must fall towards (-dy, dx).
    let falls = 0;
    for (let i = 1; i < run.length; i++) {
      const at = nodeOf(run[i][0], run[i][1]);
      falls -= -(run[i][1] - run[i - 1][1]) * gx[at] + (run[i][0] - run[i - 1][0]) * gy[at];
    }
    const points = chaikin(falls >= 0 ? run : [...run].reverse(), 1);
    const [x, y] = points[0];
    crags.push({ strokeId: `crag:${Math.round(x)}:${Math.round(y)}`, points });
  }

  for (const line of contourLines(window, steep, CRAG)) {
    // The edge of a steep patch runs along its foot and its top; only the top is a crest. There the way out of
    // the patch is the way up the hill.
    let run: Point[] = [];
    for (const point of line) {
      const [x, y] = point;
      const at = nodeOf(x, y);
      const out = (dx: number, dy: number) => steep[nodeOf(x + dx * step, y + dy * step)];
      const uphill = (out(1, 0) - out(-1, 0)) * gx[at] + (out(0, 1) - out(0, -1)) * gy[at] < 0;
      if (uphill && !apart(x, y)) run.push(point);
      else {
        if (run.length > 1) keep(run);
        run = [];
      }
    }
    if (run.length > 1) keep(run);
  }
  return crags;
}
