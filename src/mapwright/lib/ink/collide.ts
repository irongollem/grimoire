/*
 * Boxes and a uniform grid over them (#1456), so that a city of 50,000 finds what a letter touches without
 * looking at everything else.
 */
import type { Box } from "@/mapwright/lib/ink/types";

/** Units. */
export const GRID_CELL = 32;

export function overlaps(a: Box, b: Box): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

export function grown(box: Box, by: number): Box {
  return { x0: box.x0 - by, y0: box.y0 - by, x1: box.x1 + by, y1: box.y1 + by };
}

/** The upright box round a letter turned by (cos, sin). */
export function turnedBox(x: number, y: number, cos: number, sin: number, halfWidth: number, halfHeight: number): Box {
  const w = Math.abs(cos) * halfWidth + Math.abs(sin) * halfHeight;
  const h = Math.abs(sin) * halfWidth + Math.abs(cos) * halfHeight;
  return { x0: x - w, y0: y - h, x1: x + w, y1: y + h };
}

export interface BoxGrid<T> {
  add(box: Box, item: T): void;
  /** Every item whose box overlaps, each once. */
  hits(box: Box): T[];
}

export function boxGrid<T>(): BoxGrid<T> {
  const cells = new Map<string, { box: Box; item: T }[]>();
  const visit = (box: Box, at: (key: string) => void) => {
    for (let cx = Math.floor(box.x0 / GRID_CELL); cx <= Math.floor(box.x1 / GRID_CELL); cx++) {
      for (let cy = Math.floor(box.y0 / GRID_CELL); cy <= Math.floor(box.y1 / GRID_CELL); cy++) at(`${cx},${cy}`);
    }
  };
  return {
    add: (box, item) => {
      const entry = { box, item };
      visit(box, (key) => {
        const cell = cells.get(key);
        if (cell) cell.push(entry);
        else cells.set(key, [entry]);
      });
    },
    hits: (box) => {
      const found = new Set<T>();
      visit(box, (key) => {
        for (const entry of cells.get(key) ?? []) if (overlaps(entry.box, box)) found.add(entry.item);
      });
      return [...found];
    },
  };
}
