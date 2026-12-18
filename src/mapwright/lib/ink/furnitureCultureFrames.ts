/*
 * The builders' frames (#1456): the ruled border of the sheet and the rule round the title plate, in each
 * non-human culture. The dwarves cut theirs in stone with a rune between two rules, the elves grow a vine with
 * leaves, the halflings clip a hedge with a few flowers in it. Everything lies inside the 20 units of border
 * the layout keeps clear, and is drawn in the hand's ink, the paper's own and the mood's rubric.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import type { HandSpec } from "@/mapwright/lib/ink/hands";
import { fillShape, strokeShape, doubleRule } from "@/mapwright/lib/ink/furnitureStandins";
import {
  TAU,
  alongSide,
  arcPoints,
  chamfered,
  circlePoints,
  leaf,
  taperedLeaf,
  onSide,
  sidesOf,
  spiral,
  type Side,
} from "@/mapwright/lib/ink/furnitureCultureShapes";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { Box, OpSink, Rgb } from "@/mapwright/lib/ink/types";
import { direction } from "@/mapwright/lib/trig";
import type { Culture } from "@/mapwright/public/ink";
import type { Seed } from "@/mapwright/public/types";

const FRAME = stage("ink.furniture.culture");
/** The corner of a frame: a square this many units on a side, where the sides meet; a side's own work runs between two corners. */
const CORNER = 13;
/** How far in from the border's outer line the inner rule lies. */
const DEPTH = 8.6;

type Widths = readonly [outer: number, inner: number];

/** A rule from `u0` to `u1` along a side at depth `v`; the quill's wavers, as its other rules do. */
function ruleLine(side: Side, u0: number, u1: number, v: number, hand: HandSpec, seed: Seed, salt: number): number[] {
  const waver = hand.pen === "quill" ? 0.65 : 0;
  const steps = waver > 0 ? Math.max(2, Math.round(Math.abs(u1 - u0) / 28)) : 1;
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const ju = (rand01(seed, FRAME, salt, i, 0) * 2 - 1) * waver;
    const jv = (rand01(seed, FRAME, salt, i, 1) * 2 - 1) * waver;
    out.push(...onSide(side, u0 + (u1 - u0) * f + ju, v + jv));
  }
  return out;
}

/** A path given as (u, v) pairs on a side, as sheet points. */
function onSidePath(side: Side, uv: readonly number[], du = 0, dv = 0): number[] {
  const out: number[] = [];
  for (let i = 0; i < uv.length; i += 2) out.push(...onSide(side, uv[i] + du, uv[i + 1] + dv));
  return out;
}

/** The runes between a dwarven border's rules, each drawn in a box 4 wide and 5.2 tall about its middle. */
const RUNES: readonly (readonly (readonly number[])[])[] = [
  [[0, -2.6, 0, 2.6]],
  [[0, -2.6, 0, 2.6], [0, -1.4, 2.2, -2.6], [0, 0.4, 2.2, -0.8]],
  [[-1.5, -2.6, -1.5, 2.6, 1.5, 0.6, 1.5, -2.6]],
  [[-1.2, -2.6, -1.2, 2.6], [-1.2, -1.4, 1.6, 0, -1.2, 1.4]],
  [[0, -2.6, 1.8, 0, 0, 2.6, -1.8, 0, 0, -2.6]],
  [[-1.8, -2.6, 1.8, 2.6], [1.8, -2.6, -1.8, 2.6]],
  [[0, -2.6, 0, 2.6], [-1.8, -1, 0, -2.6, 1.8, -1]],
  [[-1.2, -2.6, -1.2, 2.6], [-1.2, -2.6, 1.6, -1.2, -1.2, 0.2]],
];
const RUNE_EVERY = 29;
/** A rune's box is 4 by 5.2 as drawn above; this makes it fill the gap between the rules. */
const RUNE_SCALE = 1.22;

/** Stone cut: two square rules with a rune between them every few paces and a square boss at each corner. */
function dwarvenBorder(sink: OpSink, box: Box, widths: Widths, hand: HandSpec, seed: Seed): void {
  const sides = sidesOf(box);
  const runes: number[][] = [];
  const bosses: number[][] = [];
  const hearts: number[][] = [];
  const dots: number[] = [];
  const rules: number[][] = [];
  sides.forEach((side, s) => {
    rules.push(ruleLine(side, 0, side.length, 0, hand, seed, s * 4));
    rules.push(ruleLine(side, 10, side.length - 10, DEPTH, hand, seed, s * 4 + 1));
    const [bx, by] = onSide(side, 0, 0);
    const [cx, cy] = onSide(side, 10, 10);
    bosses.push([bx, by, ...onSide(side, 10, 0), cx, cy, ...onSide(side, 0, 10)]);
    hearts.push([...onSide(side, 3, 3), ...onSide(side, 7, 3), ...onSide(side, 7, 7), ...onSide(side, 3, 7)]);
    dots.push(...onSide(side, 5, 5), 0.9);
    const count = Math.floor((side.length - 2 * CORNER) / RUNE_EVERY);
    const first = (side.length - (count - 1) * RUNE_EVERY) / 2;
    for (let i = 0; i < count; i++) {
      const rune = RUNES[Math.floor(rand01(seed, FRAME, s, i, 7) * RUNES.length)];
      for (const path of rune) runes.push(onSidePath(side, path.map((n) => n * RUNE_SCALE), first + i * RUNE_EVERY, DEPTH / 2));
    }
  });
  fillShape(sink, "furniture", shapeOf(bosses, true), hand.ink, hand.inkAlpha);
  fillShape(sink, "furniture", shapeOf(hearts, true), hand.paperRgb, 1);
  sink.push("furniture", {
    t: "discs",
    xyr: new Float32Array(dots),
    rgb: hand.ink,
    alpha: hand.inkAlpha,
  });
  strokeShape(sink, "furniture", shapeOf(rules, false), hand.ink, hand.inkAlpha, widths[0]);
  strokeShape(sink, "furniture", shapeOf(runes, false), hand.ink, hand.inkAlpha, Math.max(1, widths[1] + 1.1));
}

/** A leaf of the elven vine: `VINE_LEAF.length` long and `VINE_LEAF.width` across at its widest half (about 2.4 times the old leaf's area). */
export const VINE_LEAF = { length: 8.6, width: 2.3 } as const;
/** The vine's stem: its gentle wave is this long and this deep, and a leaf grows every half wave. */
const WAVE = 38;
const SWAY = 2;

/**
 * One stem running the length of a side with a long leaf on alternate sides every half wave, pointing the way the
 * stem runs, and a tendril curling off it between every third pair; a curl and a leaf in each corner.
 */
function elvenBorder(sink: OpSink, box: Box, widths: Widths, hand: HandSpec, seed: Seed, rubric: Rgb): void {
  const sides = sidesOf(box);
  const thin = Math.max(0.7, widths[1] + 0.7);
  const rules: number[][] = [];
  const vines: number[][] = [];
  const leaves: number[][] = [];
  const buds: number[] = [];
  const mid = DEPTH / 2;
  sides.forEach((side, s) => {
    rules.push(ruleLine(side, 0, side.length, 0, hand, seed, s * 4));
    rules.push(ruleLine(side, CORNER, side.length - CORNER, DEPTH, hand, seed, s * 4 + 1));
    const run = side.length - 2 * CORNER;
    const halves = Math.max(2, Math.round(run / (WAVE / 2)));
    const steps = halves * 8;
    const stem = (u: number) => mid + SWAY * Math.sin((TAU * (u - CORNER) * halves) / (2 * run));
    const vine: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const u = CORNER + (run * i) / steps;
      vine.push(...onSide(side, u, stem(u)));
    }
    vines.push(vine);
    for (let k = 0; k < halves; k++) {
      // A leaf springs at every bend of the stem and sweeps forward across the band to the other side.
      const u = CORNER + (run * (k + 0.5 - 0.12)) / halves;
      const toOuter = k % 2 === 0 ? -1 : 1;
      const base = onSide(side, u, stem(u));
      const [dx, dy] = alongSide(side, Math.cos(0.7), toOuter * Math.sin(0.7));
      leaves.push(taperedLeaf(base[0], base[1], dx, dy, VINE_LEAF.length, VINE_LEAF.width));
      // A tendril curls off the stem where it crosses the middle, on the side the leaf did not take, its end a bud.
      if (k % 3 === 0 && k + 1 < halves) {
        const tu = CORNER + (run * (k + 1)) / halves;
        const [ox, oy] = onSide(side, tu, mid - toOuter * 1.7);
        const curl = spiral(ox, oy, 0.4, 1.6, 1.1, toOuter > 0 ? 0.4 + s * (TAU / 4) : 3.5 + s * (TAU / 4));
        vines.push([...onSide(side, tu, mid), ...curl]);
        buds.push(curl[curl.length - 2], curl[curl.length - 1], 0.9);
      }
    }
    // The curl of this side's first corner, with a leaf pointing in and a bud on its end.
    const [cx, cy] = onSide(side, 5.5, 5.5);
    const curl = spiral(cx, cy, 0.8, 4.3, 1.35, 0.4 + s * (TAU / 4));
    vines.push(curl);
    buds.push(curl[curl.length - 2], curl[curl.length - 1], 1.2);
    const [lx, ly] = alongSide(side, 0.707, 0.707);
    leaves.push(taperedLeaf(cx + lx * 0.6, cy + ly * 0.6, lx, ly, 6.6, 3.2));
  });
  strokeShape(sink, "furniture", shapeOf(rules, false), hand.ink, hand.inkAlpha, thin);
  strokeShape(sink, "furniture", shapeOf(vines, false), hand.ink, hand.inkAlpha, thin + 0.2);
  fillShape(sink, "furniture", shapeOf(leaves, true), hand.ink, hand.inkAlpha * 0.78);
  sink.push("furniture", { t: "discs", xyr: new Float32Array(buds), rgb: rubric, alpha: 1 });
}

const BUMP = 9.4;

/** A scalloped hedge: round bumps along each side, a flower in some, and a round bush in each corner. */
function halflingBorder(sink: OpSink, box: Box, widths: Widths, hand: HandSpec, seed: Seed, rubric: Rgb, green: Rgb | null): void {
  const sides = sidesOf(box);
  const thin = Math.max(0.7, widths[1] + 0.7);
  const hedge: number[][] = [];
  const chains: number[][] = [];
  const rules: number[][] = [];
  const petals: number[] = [];
  const hearts: number[] = [];
  const flower = (x: number, y: number, r: number) => {
    for (let i = 0; i < 5; i++) {
      const [cos, sin] = direction((TAU * i) / 5 - TAU / 4);
      petals.push(x + cos * r * 1.25, y + sin * r * 1.25, r * 0.78);
    }
    hearts.push(x, y, r * 0.62);
  };
  sides.forEach((side, s) => {
    rules.push(ruleLine(side, CORNER, side.length - CORNER, DEPTH, hand, seed, s * 4 + 1));
    const run = side.length - 2 * CORNER;
    const bumps = Math.max(1, Math.round(run / BUMP));
    const r = run / bumps / 2;
    const chain: number[] = [];
    for (let k = 0; k < bumps; k++) {
      const u = CORNER + r * (2 * k + 1);
      const arc = arcPoints(u, 3 + r, r, TAU / 2, TAU, 8);
      for (let i = 0; i < arc.length; i += 2) chain.push(...onSide(side, arc[i], arc[i + 1]));
      if (rand01(seed, FRAME, s, k, 3) > 0.8) {
        const [fx, fy] = onSide(side, u, 3 + r - r * 0.25);
        flower(fx, fy, 1.45);
      }
    }
    chains.push(chain);
    hedge.push([...chain, ...onSide(side, CORNER + run, DEPTH), ...onSide(side, CORNER, DEPTH)]);
    const [cx, cy] = onSide(side, 5.6, 5.6);
    hedge.push(circlePoints(cx, cy, 4.9, 24));
    chains.push(circlePoints(cx, cy, 4.9, 24));
    flower(cx, cy, 2);
  });
  // The hedge is green where the paint has colour: a wash under its ink. It lies on the furniture layer, which the
  // fade at the sheet's edge does not cover and which is relisted on every draw, so a change of paint reaches it.
  if (green) fillShape(sink, "furniture", shapeOf(hedge, true), green, 0.8);
  fillShape(sink, "furniture", shapeOf(hedge, true), hand.ink, hand.inkAlpha * (green ? 0.14 : 0.2));
  strokeShape(sink, "furniture", shapeOf(chains, false), hand.ink, hand.inkAlpha, thin + 0.2);
  strokeShape(sink, "furniture", shapeOf(rules, false), hand.ink, hand.inkAlpha, thin);
  sink.push("furniture", { t: "discs", xyr: new Float32Array(petals), rgb: rubric, alpha: 1 });
  sink.push("furniture", { t: "discs", xyr: new Float32Array(hearts), rgb: hand.paperRgb, alpha: 1 });
}

/** The ruled border of the sheet in a culture's own frame; `box` is the outer rule. */
export function cultureBorder(
  sink: OpSink,
  culture: Exclude<Culture, "human">,
  box: Box,
  widths: Widths,
  hand: HandSpec,
  seed: Seed,
  rubric: Rgb,
  green: Rgb | null = null,
): void {
  if (culture === "dwarven") dwarvenBorder(sink, box, widths, hand, seed);
  else if (culture === "elven") elvenBorder(sink, box, widths, hand, seed, rubric);
  else halflingBorder(sink, box, widths, hand, seed, rubric, green);
}

/** The rule round the title plate: cut corners and bosses, leaves in the corners, or round bushes. */
export function culturePlateRule(
  sink: OpSink,
  culture: Exclude<Culture, "human">,
  plate: Box,
  widths: Widths,
  hand: HandSpec,
  seed: Seed,
  rubric: Rgb,
): void {
  const inner = { x0: plate.x0 + 3.5, y0: plate.y0 + 3.5, x1: plate.x1 - 3.5, y1: plate.y1 - 3.5 };
  if (culture === "dwarven") {
    strokeShape(sink, "furniture", shapeOf([chamfered(plate, 6)], true), hand.ink, hand.inkAlpha, widths[0]);
    strokeShape(sink, "furniture", shapeOf([chamfered(inner, 3)], true), hand.ink, hand.inkAlpha, Math.max(0.8, widths[1] + 0.8));
    const bosses = [plate.x0, plate.y0, 2.4, plate.x1, plate.y0, 2.4, plate.x1, plate.y1, 2.4, plate.x0, plate.y1, 2.4];
    sink.push("furniture", { t: "discs", xyr: new Float32Array(bosses), rgb: hand.ink, alpha: hand.inkAlpha });
    return;
  }
  doubleRule(sink, plate, 3.5, widths, hand, seed, 100);
  const corners = [
    [plate.x0, plate.y0, -1, -1],
    [plate.x1, plate.y0, 1, -1],
    [plate.x1, plate.y1, 1, 1],
    [plate.x0, plate.y1, -1, 1],
  ];
  if (culture === "elven") {
    const leaves = corners.map(([x, y, sx, sy]) => leaf(x, y, sx * 0.707, sy * 0.707, 9, 2.1));
    fillShape(sink, "furniture", shapeOf(leaves, true), hand.ink, hand.inkAlpha * 0.85);
    return;
  }
  const ring = (r: number) => new Float32Array(corners.flatMap(([x, y]) => [x, y, r]));
  sink.push("furniture", { t: "discs", xyr: ring(4.6), rgb: hand.ink, alpha: hand.inkAlpha });
  sink.push("furniture", { t: "discs", xyr: ring(3.6), rgb: hand.paperRgb, alpha: 1 });
  sink.push("furniture", { t: "discs", xyr: ring(1.5), rgb: rubric, alpha: 1 });
}
