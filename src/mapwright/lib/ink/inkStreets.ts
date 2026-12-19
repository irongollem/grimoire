/*
 * Which ground is a street's (#1456): every standing stretch of road filed by place, so a house, a tree or a garden
 * only meets the roads near it. The monk keeps his houses off them; the builders' cultures keep their trees and
 * gardens off them.
 */
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { ROAD_WIDTHS, type TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** Metres kept between a glyph and the edge of a road's fill. */
const ROAD_MARGIN = 0.6;
/** Below this many units a metre the sheet is a town or a city seen from above, and everything is drawn heavier. */
export const HEAVY_BELOW = 2.5;
/** The first road class (a street) a glyph steps back from in a crowd; lanes and trails run between the roofs. */
export const KEPT_CLEAR = 2;
/** Sheet units of pale ground kept each side of a street's axis, and of a wall's line, at a city's height. */
const STREET_GAP = 4.2;
const WALL_GAP = 3.4;

export interface Streets {
  /** Whether a point (metres) is within the fill of a road, and a margin. */
  covers(x: number, y: number): boolean;
}

const STREET_CELL = 32;

/**
 * Every standing stretch of road filed by place, so a glyph only meets the roads near it. A crowd lets trails and
 * lanes run between the roofs and keeps off the streets only.
 */
export function streetsOf(town: TownModel, t: number, crowd: boolean, k: number, keptClear = KEPT_CLEAR, walls = crowd): Streets {
  interface Piece {
    a: Point;
    b: Point;
    reach: number;
  }
  const cells = new Map<string, Piece[]>();
  const cell = (v: number) => Math.floor(v / STREET_CELL);
  const file = (a: Point, b: Point, reach: number) => {
    const piece = { a, b, reach };
    for (let cx = cell(Math.min(a[0], b[0]) - reach); cx <= cell(Math.max(a[0], b[0]) + reach); cx++) {
      for (let cy = cell(Math.min(a[1], b[1]) - reach); cy <= cell(Math.max(a[1], b[1]) + reach); cy++) {
        const key = `${cx},${cy}`;
        const list = cells.get(key);
        if (list) list.push(piece);
        else cells.set(key, [piece]);
      }
    }
  };
  // From a city's height a street is a few units wide on the sheet, so houses stand back a pale gap of their own.
  const gap = k < HEAVY_BELOW ? STREET_GAP / k : 0;
  if (walls) {
    // Every stone wall, the inner rings too, keeps the houses off its line so it reads between the roofs.
    const off = WALL_GAP / k;
    for (const wall of town.walls) {
      for (const run of wall.runs) for (let i = 0; i + 1 < run.length; i++) file(run[i], run[i + 1], off);
    }
  }
  for (const road of town.roads) {
    for (let i = 0; i + 1 < road.points.length; i++) {
      let top = 0;
      for (let c = 0; c < road.since.length; c++) if (road.since[c][i] <= t && road.since[c][i + 1] <= t) top = c;
      if (crowd && top < keptClear) continue;
      file(road.points[i], road.points[i + 1], Math.max(ROAD_WIDTHS[top] / 2 + ROAD_MARGIN, gap));
    }
  }
  return {
    covers: (x, y) => (cells.get(`${cell(x)},${cell(y)}`) ?? []).some((p) => nearestOnSegment(p.a, p.b, x, y).distance < p.reach),
  };
}

