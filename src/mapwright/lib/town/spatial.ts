/*
 * Hash grids so streets and houses only test their neighbours (#1456). Both answer in the order things were
 * added, never in cell order, so what a caller decides does not depend on how the grid is cut.
 */
import { boxesOverlap, type Box } from "@/mapwright/lib/town/geom";
import type { RoadSegment, SegmentIndex } from "@/mapwright/lib/town/stageTypes";

const SEGMENT_CELL = 48;
const BOX_CELL = 26;

interface CellGrid {
  /** Files `id` in every cell the rectangle touches. */
  put(id: number, x0: number, y0: number, x1: number, y1: number): void;
  /** Every id filed in a cell the rectangle touches, each once, ascending. */
  find(x0: number, y0: number, x1: number, y1: number): number[];
}

function cellGrid(size: number): CellGrid {
  const cells = new Map<number, number[]>();
  /* A number a cell, one row per 65,536: far wider than any sheet, and much cheaper to look up than text. */
  function keys(x0: number, y0: number, x1: number, y1: number): number[] {
    const out: number[] = [];
    for (let cx = Math.floor(x0 / size); cx <= Math.floor(x1 / size); cx++) {
      for (let cy = Math.floor(y0 / size); cy <= Math.floor(y1 / size); cy++) out.push(cx * 65536 + cy);
    }
    return out;
  }
  return {
    put(id, x0, y0, x1, y1) {
      for (const key of keys(x0, y0, x1, y1)) {
        const cell = cells.get(key);
        if (cell) cell.push(id);
        else cells.set(key, [id]);
      }
    },
    find(x0, y0, x1, y1) {
      const found = new Set<number>();
      for (const key of keys(x0, y0, x1, y1)) {
        for (const id of cells.get(key) ?? []) found.add(id);
      }
      return [...found].sort((a, b) => a - b);
    },
  };
}

export function createSegmentIndex(): SegmentIndex {
  const segments: RoadSegment[] = [];
  const grid = cellGrid(SEGMENT_CELL);
  return {
    add(road) {
      for (let i = 0; i + 1 < road.points.length; i++) {
        const [ax, ay] = road.points[i];
        const [bx, by] = road.points[i + 1];
        grid.put(segments.length, Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by));
        segments.push({ road, i });
      }
    },
    near(x, y, radius) {
      return grid.find(x - radius, y - radius, x + radius, y + radius).map((id) => segments[id]);
    },
  };
}

/** Centre to corner: nothing of a box lies further out. */
function reach(box: Box): number {
  return Math.sqrt(box.halfW * box.halfW + box.halfD * box.halfD);
}

export interface BoxIndex {
  add(box: Box): void;
  overlaps(box: Box): boolean;
  /** Every box that may come within `radius` of the point, each once, in the order added. */
  near(x: number, y: number, radius: number): Box[];
}

export function createBoxIndex(): BoxIndex {
  const boxes: Box[] = [];
  const grid = cellGrid(BOX_CELL);
  // Boxes are filed by centre, so every search widens by the biggest one filed.
  let widest = 0;
  function near(x: number, y: number, radius: number): Box[] {
    const r = radius + widest;
    return grid.find(x - r, y - r, x + r, y + r).map((id) => boxes[id]);
  }
  return {
    add(box) {
      grid.put(boxes.length, box.x, box.y, box.x, box.y);
      boxes.push(box);
      widest = Math.max(widest, reach(box));
    },
    overlaps: (box) => near(box.x, box.y, reach(box)).some((other) => boxesOverlap(box, other)),
    near,
  };
}
