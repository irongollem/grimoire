/*
 * A grown town filed by place, so a zoomed or panned redraw reads only what the sheet shows (#1456). Only the
 * four lists that run to thousands are culled; `townAt` still does all the cutting by time.
 */
import { townAt } from "@/mapwright/lib/town/view";
import type { Box } from "@/mapwright/lib/ink/types";
import type { TownModel } from "@/mapwright/public/town";
import type { Point, Rect } from "@/mapwright/public/types";

const CELL = 64;

/** Numbers per tree in `outskirts.trees`: x, y, radius, born, gone, kind. */
export const TREE_STRIDE = 6;

interface Filed {
  /** Entries in the cells the rectangle touches, born by `t`, whose box touches it; in the model's order. */
  find(rect: Rect, t: number): number[];
}

export interface TownIndex {
  model: TownModel;
  buildings: Filed;
  lots: Filed;
  fields: Filed;
  trees: Filed;
}

function boxOf(rings: readonly (readonly Point[])[]): Box {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const ring of rings) {
    for (const [x, y] of ring) {
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x);
      box.y1 = Math.max(box.y1, y);
    }
  }
  return box;
}

function file(count: number, bornOf: (i: number) => number, boxAt: (i: number) => Box): Filed {
  const born = Float64Array.from({ length: count }, (_, i) => bornOf(i));
  const boxes = Array.from({ length: count }, (_, i) => boxAt(i));
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const box of boxes) {
    x0 = Math.min(x0, box.x0);
    y0 = Math.min(y0, box.y0);
    x1 = Math.max(x1, box.x1);
    y1 = Math.max(y1, box.y1);
  }
  const cols = count ? Math.floor((x1 - x0) / CELL) + 1 : 0;
  const rows = count ? Math.floor((y1 - y0) / CELL) + 1 : 0;
  const column = (x: number) => Math.max(0, Math.min(cols - 1, Math.floor((x - x0) / CELL)));
  const row = (y: number) => Math.max(0, Math.min(rows - 1, Math.floor((y - y0) / CELL)));
  const cells: number[][] = Array.from({ length: cols * rows }, () => []);
  // Filed oldest first, so a search can leave a cell at the first entry still unborn.
  const byBorn = Array.from({ length: count }, (_, i) => i).sort((a, b) => born[a] - born[b]);
  for (const i of byBorn) {
    const box = boxes[i];
    for (let r = row(box.y0); r <= row(box.y1); r++) {
      for (let c = column(box.x0); c <= column(box.x1); c++) cells[r * cols + c].push(i);
    }
  }
  return {
    find(rect, t) {
      if (!count) return [];
      const hit = new Uint8Array(count);
      for (let r = row(rect.y0); r <= row(rect.y1); r++) {
        for (let c = column(rect.x0); c <= column(rect.x1); c++) {
          for (const i of cells[r * cols + c]) {
            if (born[i] > t) break;
            const box = boxes[i];
            if (box.x0 <= rect.x1 && box.x1 >= rect.x0 && box.y0 <= rect.y1 && box.y1 >= rect.y0) hit[i] = 1;
          }
        }
      }
      const found: number[] = [];
      for (let i = 0; i < count; i++) if (hit[i]) found.push(i);
      return found;
    },
  };
}

export function indexTown(model: TownModel): TownIndex {
  const { buildings, lots } = model;
  const { fields, trees } = model.outskirts;
  return {
    model,
    buildings: file(
      buildings.length,
      (i) => buildings[i].born,
      (i) => boxOf(buildings[i].parts.map((part) => part.ring)),
    ),
    lots: file(
      lots.length,
      (i) => lots[i].born,
      (i) => boxOf([lots[i].ring, lots[i].frontage, lots[i].garden?.ring ?? []]),
    ),
    fields: file(
      fields.length,
      (i) => fields[i].born,
      (i) => boxOf([fields[i].ring, ...fields[i].strips]),
    ),
    trees: file(
      trees.length / TREE_STRIDE,
      (i) => trees[i * TREE_STRIDE + 3],
      (i) => {
        const [x, y, radius] = [trees[i * TREE_STRIDE], trees[i * TREE_STRIDE + 1], trees[i * TREE_STRIDE + 2]];
        return { x0: x - radius, y0: y - radius, x1: x + radius, y1: y + radius };
      },
    ),
  };
}

/**
 * `townAt(model, t)` with the buildings, lots, fields and trees that touch `rect`, in metres. The caller adds
 * the margin to the rectangle. Everything else is whole, so lettering and the soul count see the full town.
 */
export function momentAt(index: TownIndex, t: number, rect: Rect): TownModel {
  const { model } = index;
  const { fields, trees } = model.outskirts;
  return townAt(
    {
      ...model,
      buildings: index.buildings.find(rect, t).map((i) => model.buildings[i]),
      lots: index.lots.find(rect, t).map((i) => model.lots[i]),
      outskirts: {
        ...model.outskirts,
        fields: index.fields.find(rect, t).map((i) => fields[i]),
        trees: index.trees.find(rect, t).flatMap((i) => trees.slice(i * TREE_STRIDE, (i + 1) * TREE_STRIDE)),
      },
    },
    t,
  );
}
