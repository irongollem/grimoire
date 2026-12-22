/*
 * What a flood looks like (#1456 M3b): water lying over the ground with an uneven, penned waterline, the roads and
 * furrows ghosted through it, ripples where it is deep, silt and wrack left round its edge
 * (houses standing in it are `declineFloodHouses.ts`) and, where a town was abandoned, reeds. Under frost the water is ice. Which places are wet is `Harm` (harm.ts);
 * this file only draws, and is free when nothing flooded.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { blobPath } from "@/mapwright/lib/ink/declineFrost";
import { freezeOf } from "@/mapwright/lib/ink/frostWater";
import { isDraft, touches, viewRect } from "@/mapwright/lib/ink/inkGeometry";
import { keyAt, valueNoise2 } from "@/mapwright/lib/ink/inkNoise";
import { waterArea } from "@/mapwright/lib/ink/inkWater";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { mix, PIGMENTS } from "@/mapwright/lib/ink/palette";
import type { FireInput } from "@/mapwright/lib/ink/declineFire";
import type { DrawInput, OpSink } from "@/mapwright/lib/ink/types";
import type { Point, Rect, Seed } from "@/mapwright/public/types";

const FIXED: Seed = 0x0f100d;
const EDGE = stage("ink.flood.edge");
const DEEP = stage("ink.flood.deep");
const RIPPLE = stage("ink.flood.ripple");
const WRACK = stage("ink.flood.wrack");
const REED = stage("ink.flood.reed");

/** Water deeper than this is over a place (`hurtOf`'s own measure). */
const WET = 0.1;

/** Whether a place is under water. */
export const wetAt = (input: Pick<DrawInput, "harm">, x: number, y: number): boolean => !!input.harm?.flood && input.harm.depth(x, y) > WET;

/** A field's ring as a hand would draw it: strayed by place, at even steps. `by` scales how far it strays. */
export function uneven(ring: readonly Point[], by = 1): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [zx, zy] = ring[(i + 1) % ring.length];
    const span = Math.sqrt((zx - ax) * (zx - ax) + (zy - ay) * (zy - ay));
    const parts = Math.max(1, Math.ceil(span / 5));
    for (let p = 0; p < parts; p++) {
      const x = ax + ((zx - ax) * p) / parts;
      const y = ay + ((zy - ay) * p) / parts;
      const [u, v] = [x / by, y / by];
      const dx = (valueNoise2(FIXED, EDGE, u / 11, v / 11) - 0.5) * 4.5 + (valueNoise2(FIXED, EDGE, u / 4, v / 4) - 0.5) * 1.6;
      const dy = (valueNoise2(FIXED, EDGE, v / 11 + 57, u / 11) - 0.5) * 4.5 + (valueNoise2(FIXED, EDGE, v / 4, u / 4 + 31) - 0.5) * 1.6;
      out.push([x + dx * by, y + dy * by]);
    }
  }
  return out;
}

/** A point `by` metres off the ring at vertex `i`, toward the wet side or the dry one. */
function beside(ring: readonly Point[], i: number, by: number, wet: boolean, input: DrawInput): Point | null {
  const [ax, ay] = ring[(i + ring.length - 1) % ring.length];
  const [bx, zy] = ring[(i + 1) % ring.length];
  const length = Math.sqrt((bx - ax) * (bx - ax) + (zy - ay) * (zy - ay)) || 1;
  const [nx, ny] = [-(zy - ay) / length, (bx - ax) / length];
  for (const side of [1, -1]) {
    const p: Point = [ring[i][0] + nx * by * side, ring[i][1] + ny * by * side];
    if (wetAt(input, p[0], p[1]) === wet) return p;
  }
  return null;
}

/** A dash that wavers: the pen's mark for moving water. */
function ripple(input: DrawInput, x: number, y: number, length: number, alpha: number, key: number): void {
  const { pen, mood } = input;
  const h = length * 0.14;
  pen.line([x - length / 2, y, x - length / 6, y - h, x + length / 6, y + h * 0.4, x + length / 2, y - h * 0.6], false, { id: "ripple", weight: 1, rgb: mood.waterInk, alpha, key });
}

/** The water over the ground: after the bridges and before the walls, so what stands up stands clear of it. */
export function inkFlood(input: FireInput, sink: OpSink): void {
  const { harm, sheet, brush, pen, mood, hand } = input;
  if (!harm?.flood) return;
  const rect = viewRect(sheet, 20);
  const rings = harm.floodRings(rect).filter((ring) => ring.length > 2 && touches(rect, ring)).map((ring) => uneven(ring));
  if (!rings.length) return;
  const freeze = freezeOf(input);
  const shape = shapeOf(rings.map((ring) => sheet.ring(ring, 0)), true);
  pen.flush(sink, "ink");
  if (freeze) sink.push("ink", { t: "fill", shape, rgb: freeze.ice, alpha: 0.85 });
  else {
    // Lava is a light of its own: even a sheet with no colour lays it down.
    // Paper first, so the meadow does not turn the water to mud: it is the river come out of its bed.
    brush.wash(shape, { id: "flood:under", pigment: "paper", strength: 0.72, key: keyAt(0, 0, 611) });
    brush.wash(shape, { id: "flood", pigment: "water", strength: 0.74, rim: true, knockout: !!mood.glow, key: keyAt(0, 0, 610) });
    deeper(input, rect);
    // Roads, furrows and banks are still there, seen through the water.
    sink.push("ink", { t: "fill", shape, rgb: hand.paperRgb, alpha: 0.6, erase: true });
  }
  const winter = mood.mood.season === "winter";
  const line = mood.bankInk ?? hand.ink;
  for (const [n, ring] of rings.entries()) {
    const key = keyAt(ring[0][0], ring[0][1], 620 + n);
    pen.line(sheet.ring(ring, hand.wobble), true, { id: "waterline", weight: 1, rgb: line, alpha: 0.7, breaks: true, key });
    // The water's own lines following the shore inside it, broken, as a hand shades a margin.
    let run: Point[] = [];
    const close = () => {
      if (run.length > 1) {
        const inner = sheet.ring(run, hand.wobble);
        if (winter && !freeze) pen.line(inner, false, { id: "rime", weight: 2, rgb: mood.frost, alpha: 0.6, key: key + 1 });
        else pen.line(inner, false, { id: "waterline-inner", weight: 0, rgb: mood.waterInk, alpha: freeze ? 0.3 : 0.45, key: key + 2 });
      }
      run = [];
    };
    for (const [reach, often] of [[2.6, 0.72], [7, 0.4]] as const) {
      for (let i = 0; i < ring.length; i++) {
        const p = rand01(FIXED, EDGE, Math.round(ring[i][0] / 14) + Math.round(reach), Math.round(ring[i][1] / 14)) < often ? beside(ring, i, reach, true, input) : null;
        if (p && sheet.visible(p[0], p[1], 20)) run.push(p);
        else close();
      }
      close();
    }
  }
  if (!freeze) channels(input, rect);
  wrack(input, sink, rings);
  if (freeze) {
    // Long forked cracks in the ice, none flowing.
    ripples(input, rect, Math.max(26, 17 / sheet.k), (x, y, key) => {
      const long = 11 + 12 * rand01(FIXED, RIPPLE, key, 4);
      const lean = (rand01(FIXED, RIPPLE, key, 5) - 0.5) * long;
      pen.line([x - long, y - lean, x - long * 0.3, y + 1.5, x + long * 0.15, y - 1.5, x + long, y + lean], false, { id: "ice-crack", weight: 1, rgb: mood.waterInk, alpha: 0.55, key });
      pen.tick(x + long * 0.15, y - 1.5, x + long * 0.45, y - 1.5 - long * 0.3, { id: "ice-crack", weight: 0, rgb: mood.waterInk, alpha: 0.45, key: key + 1 });
    });
  } else if (!isDraft(input)) {
    // With no colour the ripples are most of what says water.
    // As far apart on the ground as on the sheet: close up, the water must not go bare.
    const apart = Math.min(input.inkOnly ? 11 : 14, (input.inkOnly ? 34 : 42) / sheet.k) * (winter ? 1.42 : 1);
    ripples(input, rect, Math.max(apart, 17 / sheet.k), (x, y, key, deep) => {
      const length = 7 + 6 * rand01(FIXED, RIPPLE, key, 3);
      ripple(input, x, y, length, 0.6, key);
      if (deep) ripple(input, x + length * 0.45, y + 3.5, length * 0.6, 0.45, key + 1);
    });
  }
  pen.flush(sink, "ink");
}

/**
 * Deeper water, unevenly: long dabs that crowd where the flood stands high, which is toward the river, and the
 * river's own bed darkest of all.
 */
function deeper(input: DrawInput, rect: Rect): void {
  const { harm, sheet, brush, town } = input;
  const dabs: number[][] = [];
  const cell = Math.max(17, 16 / sheet.k);
  for (let iy = Math.floor(rect.y0 / cell); iy * cell < rect.y1; iy++) {
    for (let ix = Math.floor(rect.x0 / cell); ix * cell < rect.x1; ix++) {
      const roll = (extra: number) => rand01(FIXED, DEEP, ix, iy, extra);
      const mx = (ix + roll(0)) * cell;
      const my = (iy + roll(1)) * cell;
      const depth = harm!.depth(mx, my);
      if (depth < 0.5 || roll(2) > depth * 0.32) continue;
      const r = sheet.len(cell) * (0.4 + 0.4 * roll(3));
      dabs.push(blobPath(FIXED, keyAt(mx, my, 1), sheet.x(mx), sheet.y(my), r * 1.5, r * 0.5, 13));
    }
  }
  if (dabs.length) {
    brush.wash(shapeOf(dabs, true), { id: "flood:deep", pigment: "water", strength: 0.7, key: keyAt(0, 0, 612) });
    // Water over water hardly shows; a breath of shade is what makes a dab read as depth.
    brush.wash(shapeOf(dabs, true), { id: "flood:deep-shade", pigment: "shadow", strength: 0.11, key: keyAt(0, 0, 612) });
  }
  const beds = town.water.flatMap(waterArea).filter((ring) => touches(rect, ring));
  if (beds.length) brush.wash(shapeOf(beds.map((ring) => sheet.ring(ring, 0)), true), { id: "flood:bed", pigment: "water", strength: 0.5, key: keyAt(0, 0, 613) });
}

/** The banks the water has gone over, still to be read through it: the river keeps its channel. */
function channels(input: DrawInput, rect: Rect): void {
  const { town, sheet, pen, mood, hand } = input;
  for (const ring of town.water.flatMap(waterArea)) {
    if (!touches(rect, ring)) continue;
    let run: Point[] = [];
    const close = () => {
      if (run.length > 1) pen.line(sheet.ring(run, hand.wobble), false, { id: "channel", weight: 2, rgb: mood.bankInk ?? mix(mood.waterInk, hand.ink, 0.5), alpha: 0.8, breaks: true, key: keyAt(run[0][0], run[0][1], 670) });
      run = [];
    };
    for (let i = 0; i <= ring.length; i++) {
      const [x, y] = ring[i % ring.length];
      const next = ring[(i + 1) % ring.length];
      // A long straight side is where the sheet cut the water off, not a bank.
      const cut = (next[0] - x) * (next[0] - x) + (next[1] - y) * (next[1] - y) > 90 * 90;
      if (wetAt(input, x, y)) run.push([x, y]);
      else close();
      if (cut) close();
    }
    close();
  }
}

/** One mark on each cell of a lattice inside the water, in sheet units. */
function ripples(input: DrawInput, rect: Rect, cell: number, mark: (x: number, y: number, key: number, deep: boolean) => void): void {
  const { harm, sheet } = input;
  for (let iy = Math.floor(rect.y0 / cell); iy * cell < rect.y1; iy++) {
    for (let ix = Math.floor(rect.x0 / cell); ix * cell < rect.x1; ix++) {
      const mx = (ix + rand01(FIXED, RIPPLE, ix, iy, 0)) * cell;
      const my = (iy + rand01(FIXED, RIPPLE, ix, iy, 1)) * cell;
      const depth = harm!.depth(mx, my);
      if (depth > 0.14) mark(sheet.x(mx), sheet.y(my), keyAt(mx, my, 630), depth > 1.2);
    }
  }
}

/** Silt and what the water carried, left a few paces out on the dry side: short earth strokes and pale bits of wood. */
function wrack(input: DrawInput, sink: OpSink, rings: readonly Point[][]): void {
  const { sheet, pen, hand, decline } = input;
  const silt = mix(hand.ink, PIGMENTS.earth, 0.3);
  const often = decline === "waning" || decline === "none" ? 0.2 : 0.34;
  const bits: number[] = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [x, y] = ring[i];
      const roll = (extra: number) => rand01(FIXED, WRACK, Math.round(x), Math.round(y), extra);
      if (roll(0) >= often || !sheet.visible(x, y, 10)) continue;
      const p = beside(ring, i, 1.5 + 3 * roll(1), false, input);
      if (!p) continue;
      const [px, py] = [sheet.x(p[0]), sheet.y(p[1])];
      const run = Math.max(2, sheet.len(1 + 1.6 * roll(2)));
      pen.tick(px - run / 2, py + (roll(3) - 0.5) * run, px + run / 2, py - (roll(4) - 0.5) * run, { id: "wrack", weight: 1, rgb: silt, alpha: 0.75, key: keyAt(x, y, 640) });
      // A bit of wood or a stone: never large enough to read as a bubble.
      if (roll(5) < 0.25) bits.push(px + run * 0.7, py + run * 0.3, Math.min(2.2, Math.max(0.9, sheet.len(0.3 + 0.3 * roll(6)))));
    }
  }
  if (bits.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(bits), rgb: hand.paperRgb, alpha: 1, outline: { rgb: hand.ink, alpha: hand.inkAlpha * 0.8, width: sheet.weight(0) } });
}

/** Reeds taking the shallows of an abandoned town. */
export function reedsIn(input: DrawInput, sink: OpSink): void {
  const { harm, decline, sheet, pen, mood } = input;
  if (!harm?.flood || decline !== "abandoned" || freezeOf(input) || mood.mood.water !== "water") return;
  const rect = viewRect(sheet, 10);
  const cell = Math.max(9, 10 / sheet.k);
  for (let iy = Math.floor(rect.y0 / cell); iy * cell < rect.y1; iy++) {
    for (let ix = Math.floor(rect.x0 / cell); ix * cell < rect.x1; ix++) {
      const roll = (extra: number) => rand01(FIXED, REED, ix, iy, extra);
      const mx = (ix + roll(0)) * cell;
      const my = (iy + roll(1)) * cell;
      const depth = harm.depth(mx, my);
      if (depth <= WET || depth >= 0.5 || roll(2) > 0.6) continue;
      const [x, y] = [sheet.x(mx), sheet.y(my)];
      const h = Math.max(3.5, sheet.len(2 + 1.6 * roll(3)));
      for (let j = -2; j <= 2; j++) {
        pen.tick(x + j * h * 0.14, y, x + j * h * 0.3, y - h * (1 - Math.abs(j) * 0.16), { id: "reed", weight: 0, rgb: mood.greenInk, alpha: 0.85, key: keyAt(mx, my, 650 + j) });
      }
      pen.tick(x - h * 0.45, y + 1, x + h * 0.5, y + 1, { id: "reed", weight: 0, rgb: mood.waterInk, alpha: 0.6, key: keyAt(mx, my, 660) });
    }
  }
  pen.flush(sink, "ink");
}
