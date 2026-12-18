/*
 * Reading the base grid by node: which node a point is nearest, where a node is, the flow of the rivers written onto
 * the nodes, and which pieces of land are one piece (a road can only join two places on the same one).
 */
import { RIVER_FLOW } from "@/mapwright/lib/land/rivers";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { LAND_SHEET, type LandGrid, type LandRiver } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

/** Nodes in from the sheet's edge where nothing is founded: a town needs room round it. */
export const SHEET_INSET = 4;

export function colOf(grid: LandGrid, i: number): number {
  return i % grid.cols;
}

export function rowOf(grid: LandGrid, i: number): number {
  return (i - (i % grid.cols)) / grid.cols;
}

export function nodeX(grid: LandGrid, i: number): number {
  return (grid.ix0 + colOf(grid, i)) * grid.step;
}

export function nodeY(grid: LandGrid, i: number): number {
  return (grid.iy0 + rowOf(grid, i)) * grid.step;
}

/** The lattice position of a node (what a name or a hash is keyed on). */
export function latticeOf(grid: LandGrid, i: number): [ix: number, iy: number] {
  return [grid.ix0 + colOf(grid, i), grid.iy0 + rowOf(grid, i)];
}

/** The node nearest a point, clamped to the grid. */
export function nodeOf(grid: LandGrid, x: number, y: number): number {
  const c = Math.max(0, Math.min(grid.cols - 1, Math.round(x / grid.step) - grid.ix0));
  const r = Math.max(0, Math.min(grid.rows - 1, Math.round(y / grid.step) - grid.iy0));
  return r * grid.cols + c;
}

/** Whether the node is on the sheet with `inset` nodes to spare. */
export function onSheet(grid: LandGrid, i: number, inset: number): boolean {
  const room = inset * grid.step;
  const x = nodeX(grid, i);
  const y = nodeY(grid, i);
  return x >= LAND_SHEET.x0 + room && x <= LAND_SHEET.x1 - room && y >= LAND_SHEET.y0 + room && y <= LAND_SHEET.y1 - room;
}

export function isLand(grid: LandGrid, i: number): boolean {
  return grid.height[i] > 0;
}

/** The nodes written with the largest flow of any river (not brook) that passes them; 0 elsewhere. */
export function riverFlowOf(grid: LandGrid, rivers: readonly LandRiver[]): Float32Array {
  const flow = new Float32Array(grid.cols * grid.rows);
  for (const river of rivers) {
    if (river.brook) continue;
    for (let k = 0; k < river.points.length; k++) {
      const [x, y] = river.points[k];
      const i = nodeOf(grid, x, y);
      if (isLand(grid, i) && river.flow[k] > flow[i]) flow[i] = river.flow[k];
    }
  }
  // A river's points are finer than the nodes: close the gaps between two of its points that skip a node.
  for (const river of rivers) {
    if (river.brook) continue;
    for (let k = 1; k < river.points.length; k++) {
      const a = nodeOf(grid, river.points[k - 1][0], river.points[k - 1][1]);
      const b = nodeOf(grid, river.points[k][0], river.points[k][1]);
      if (a === b) continue;
      const carried = Math.min(river.flow[k - 1], river.flow[k]);
      for (const i of [a, b]) if (isLand(grid, i) && carried > flow[i]) flow[i] = carried;
    }
  }
  return flow;
}

/** Whether a river of any size runs through a node. */
export function onRiver(flow: Float32Array, i: number): boolean {
  return flow[i] >= RIVER_FLOW;
}

/**
 * The piece of land each node is part of, four ways joined (a road cannot cut a corner), numbered from 0 in scan order;
 * -1 for sea. A route between two places exists only inside one piece.
 */
export function landPieces(grid: LandGrid): Int32Array {
  const { cols, rows } = grid;
  const piece = new Int32Array(cols * rows).fill(-1);
  let next = 0;
  const stack: number[] = [];
  for (let start = 0; start < piece.length; start++) {
    if (piece[start] >= 0 || !isLand(grid, start)) continue;
    piece[start] = next;
    stack.push(start);
    while (stack.length > 0) {
      const at = stack.pop() as number;
      const c = at % cols;
      if (c > 0) join(at - 1);
      if (c < cols - 1) join(at + 1);
      if (at >= cols) join(at - cols);
      if (at < cols * (rows - 1)) join(at + cols);
    }
    next++;
  }
  return piece;

  function join(to: number): void {
    if (piece[to] >= 0 || !isLand(grid, to)) return;
    piece[to] = next;
    stack.push(to);
  }
}

/** The distance from a point to a line of points. */
export function distanceTo(points: readonly Point[], x: number, y: number): number {
  return nearestOnPolyline(points, x, y).distance;
}
