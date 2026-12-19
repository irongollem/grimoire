/*
 * The little buildings a land's places are drawn with (#1456, story 10, design 12 frames 07 and 08): a house, a tower,
 * and the three ways a culture changes them. The canvas drew them standing up, in a three-quarter view; so do these. A
 * house's colour goes to the wash (the brush hands paper to the ink paint), its lines to the ink, and the ground and
 * lines behind it are knocked out, so a symbol stands on the map and not in it.
 */
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { Pigment } from "@/mapwright/lib/ink/types";
import { direction } from "@/mapwright/lib/trig";

/** What a symbol is laid on: the draw, and the silhouettes that will knock out what is behind it. */
export interface Plot {
  draw: LandDraw;
  knock: number[][];
  /** Metres: what keys this plot's strokes. */
  mx: number;
  my: number;
}

const HALF_RING = Array.from({ length: 9 }, (_, i) => direction(Math.PI + (i / 8) * Math.PI)).flat();

function edgesOf(plot: Plot, poly: readonly number[], id: string, extra: number, weight: 0 | 1 = 0): void {
  plot.draw.pen.edges(poly, true, { id, weight, key: keyAt(plot.mx, plot.my, extra) });
}

function wash(plot: Plot, poly: readonly number[], pigment: Pigment, strength: number, extra: number): void {
  plot.draw.brush.wash(shapeOf([poly], true), { id: "symbol", pigment, strength, knockout: pigment === "paper", key: keyAt(plot.mx, plot.my, extra) });
}

/** The roof pigment of a place: its own, or white under snow. */
export const roofOf = (draw: LandDraw, capital: boolean): Pigment => (capital ? "rubric" : draw.mood.roof("roof"));

/** A house, `s` units across its gable, its foot at x, y. A culture builds it its own way. */
export function house(plot: Plot, x: number, y: number, s: number, roof: Pigment): void {
  const culture = plot.draw.options.culture;
  const e = Math.round(x * 7 + y * 13);
  if (culture === "halfling") return burrow(plot, x, y, s, e);
  if (culture === "dwarven") return hall(plot, x, y, s, e);
  const narrow = culture === "elven" ? 0.72 : 1;
  const tall = culture === "elven" ? 1.3 : 1;
  const w = 0.3 * s * narrow;
  const a = [x - w, y];
  const b = [x + w, y];
  const c = [x + w, y - 0.42 * s * tall];
  const d = [x - w, y - 0.42 * s * tall];
  const pk = [x, y - 0.85 * s * tall];
  const b2 = [x + 0.95 * s * narrow, y - 0.12 * s];
  const c2 = [x + 0.95 * s * narrow, y - 0.54 * s * tall];
  const p2 = [x + 0.66 * s * narrow, y - 0.97 * s * tall];
  const front = [...a, ...b, ...c, ...pk, ...d];
  const side = [...b, ...b2, ...c2, ...c];
  const slope = [...c, ...pk, ...p2, ...c2];
  plot.knock.push([...a, ...b, ...b2, ...c2, ...p2, ...pk, ...d]);
  wash(plot, side, "stone", 0.55, e);
  wash(plot, slope, roof, 0.85, e + 1);
  wash(plot, front, "paper", 1, e + 2);
  edgesOf(plot, front, "house", e, s >= 5 ? 1 : 0);
  edgesOf(plot, side, "house:side", e + 1);
  edgesOf(plot, slope, "house:roof", e + 2);
}

/** A halfling's house: a mound with a round door. */
function burrow(plot: Plot, x: number, y: number, s: number, e: number): void {
  const dome: number[] = [];
  for (let i = 0; i < HALF_RING.length; i += 2) dome.push(x + HALF_RING[i] * s * 0.6, y + HALF_RING[i + 1] * s * 0.62);
  plot.knock.push(dome);
  wash(plot, dome, plot.draw.mood.roof("green"), 0.55, e);
  edgesOf(plot, dome, "burrow", e);
  const door = [x - s * 0.13, y, x - s * 0.13, y - s * 0.16, x + s * 0.13, y - s * 0.16, x + s * 0.13, y];
  plot.draw.pen.line(door, false, { id: "burrow:door", weight: 0, key: keyAt(plot.mx, plot.my, e + 1) });
}

/** A dwarf's house: a squat block of stone with a flat, notched top. */
function hall(plot: Plot, x: number, y: number, s: number, e: number): void {
  const w = s * 0.42;
  const h = s * 0.5;
  const block = [x - w, y, x + w, y, x + w, y - h, x + w * 0.5, y - h, x + w * 0.5, y - h - s * 0.1, x + w * 0.1, y - h - s * 0.1, x + w * 0.1, y - h, x - w * 0.3, y - h, x - w * 0.3, y - h - s * 0.1, x - w, y - h - s * 0.1];
  plot.knock.push(block);
  wash(plot, block, "stone", 0.8, e);
  edgesOf(plot, block, "hall", e);
}

/** A tower of width `w` and height `h`; with a `roof` it is pointed, without one it is crenellated. */
export function tower(plot: Plot, x: number, y: number, w: number, h: number, roof: Pigment | null): void {
  const e = Math.round(x * 5 + y * 11) + 40;
  const body = [x - w / 2, y, x + w / 2, y, x + w / 2, y - h, x - w / 2, y - h];
  plot.knock.push(body);
  wash(plot, body, "paper", 1, e);
  edgesOf(plot, body, "tower", e, w >= 3 ? 1 : 0);
  if (roof) {
    const cap = [x - w * 0.7, y - h, x, y - h - w * 1.5, x + w * 0.7, y - h];
    plot.knock.push(cap);
    wash(plot, cap, roof, 0.85, e + 1);
    edgesOf(plot, cap, "tower:roof", e + 1);
    return;
  }
  for (let n = 0; n < 3; n++) {
    const bx = x - w * 0.62 + n * w * 0.47;
    const merlon = [bx, y - h, bx, y - h - w * 0.3, bx + w * 0.3, y - h - w * 0.3, bx + w * 0.3, y - h];
    wash(plot, merlon, "paper", 1, e + 2 + n);
    edgesOf(plot, merlon, "tower:merlon", e + 2 + n);
  }
}
