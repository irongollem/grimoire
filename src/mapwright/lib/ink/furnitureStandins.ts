/*
 * The procedural art standing in for the maintainer's hand-drawn glyphs (#1456): border, plates, scale bar,
 * compass, pin and tree stamps. Only furniture.ts imports this, so swapping the art is a change to these two.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { capHeight } from "@/mapwright/lib/ink/fonts";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { PAPER, PIGMENTS, mix } from "@/mapwright/lib/ink/palette";
import { graphemes, needsWholeRun } from "@/mapwright/lib/ink/text";
import type { HandSpec } from "@/mapwright/lib/ink/hands";
import { BLOSSOM_FROM, type MoodSpec } from "@/mapwright/lib/ink/moods";
import type {
  Box,
  Brush,
  FontSpec,
  LayerId,
  OpSink,
  Pen,
  Rgb,
  Shape,
  TextMeasurer,
} from "@/mapwright/lib/ink/types";
import { direction } from "@/mapwright/lib/trig";
import { platePath } from "@/mapwright/lib/ink/furnitureCultureShapes";
import type { Culture, InkPin } from "@/mapwright/public/ink";
import type { Seed } from "@/mapwright/public/types";

const RULE = stage("ink.furniture.rule");
const TREE = stage("ink.furniture.tree");

const RADIANS = Math.PI / 180;

export function rectPath({ x0, y0, x1, y1 }: Box): number[] {
  return [x0, y0, x1, y0, x1, y1, x0, y1];
}

export function fillShape(sink: OpSink, layer: LayerId, shape: Shape, rgb: Rgb, alpha: number): void {
  sink.push(layer, { t: "fill", shape, rgb, alpha });
}

export function fillRect(sink: OpSink, layer: LayerId, box: Box, rgb: Rgb, alpha: number): void {
  fillShape(sink, layer, shapeOf([rectPath(box)], true), rgb, alpha);
}

export function strokeShape(sink: OpSink, layer: LayerId, shape: Shape, rgb: Rgb, alpha: number, width: number): void {
  sink.push(layer, { t: "stroke", shape, rgb, alpha, width, cap: "round", join: "round" });
}

/** Width the run takes, tracking between the glyphs included. */
export function textWidth(text: string, font: FontSpec, measure: TextMeasurer): number {
  return measure.width(text, font) + font.tracking * Math.max(0, graphemes(text).length - 1);
}

/** Level text centred on `centre`, sitting on `baseline`; a tracked run is set glyph by glyph. */
export function lettering(
  sink: OpSink,
  layer: LayerId,
  text: string,
  font: FontSpec,
  centre: number,
  baseline: number,
  rgb: Rgb,
  alpha: number,
  measure: TextMeasurer,
  scale = 1,
): void {
  const y = baseline - (capHeight(font) * scale) / 2;
  const glyph = (run: string, x: number) =>
    sink.push(layer, { t: "glyph", text: run, font, x, y, cos: 1, sin: 0, scale, rgb, alpha });
  if (font.tracking === 0 || needsWholeRun(text)) return glyph(text, centre);
  const left = centre - (textWidth(text, font, measure) * scale) / 2;
  const parts = graphemes(text);
  let done = "";
  parts.forEach((part, i) => {
    const before = measure.width(done, font);
    done += part;
    const after = measure.width(done, font);
    if (part !== " ") glyph(part, left + ((before + after) / 2 + font.tracking * i) * scale);
  });
}

/** Two ruled lines round `box`, the second `gap` inside, each running past its corners as the hand does. */
export function doubleRule(
  sink: OpSink,
  box: Box,
  gap: number,
  widths: readonly [outer: number, inner: number],
  hand: HandSpec,
  seed: Seed,
  salt: number,
): void {
  const over = hand.borderOvershoot;
  const waver = hand.pen === "quill" ? 0.65 : 0;
  widths.forEach((width, line) => {
    const inset = line * gap;
    const x0 = box.x0 + inset;
    const y0 = box.y0 + inset;
    const x1 = box.x1 - inset;
    const y1 = box.y1 - inset;
    const sides = [
      [x0 - over, y0, x1 + over, y0],
      [x1, y0 - over, x1, y1 + over],
      [x1 + over, y1, x0 - over, y1],
      [x0, y1 + over, x0, y0 - over],
    ];
    const paths = sides.map(([ax, ay, bx, by], side) => {
      const steps = waver > 0 ? 14 : 1;
      const path: number[] = [];
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        const jx = (rand01(seed, RULE, salt + line * 4 + side, i, 0) * 2 - 1) * waver;
        const jy = (rand01(seed, RULE, salt + line * 4 + side, i, 1) * 2 - 1) * waver;
        path.push(ax + (bx - ax) * f + jx, ay + (by - ay) * f + jy);
      }
      return path;
    });
    strokeShape(sink, "furniture", shapeOf(paths, false), hand.ink, hand.inkAlpha, width);
  });
}

/** Four bars, the first and third inked. */
export function scaleBar(sink: OpSink, x: number, y: number, length: number, height: number, hand: HandSpec): void {
  const quarter = length / 4;
  const bar = (i: number) => rectPath({ x0: x + i * quarter, y0: y, x1: x + (i + 1) * quarter, y1: y + height });
  fillShape(sink, "furniture", shapeOf([bar(1), bar(3)], true), hand.paperRgb, 1);
  fillShape(sink, "furniture", shapeOf([bar(0), bar(2)], true), hand.ink, hand.inkAlpha);
  const frame = shapeOf([rectPath({ x0: x, y0: y, x1: x + length, y1: y + height })], true);
  strokeShape(sink, "furniture", frame, hand.ink, hand.inkAlpha, 1);
}

export const COMPASS_RADIUS = 44;

/** The second ink of a compass rose: the quill's warmer, the print's straw. */
export function accentOf(hand: HandSpec, rubric: Rgb): Rgb {
  return hand.pen === "quill" ? mix(rubric, PIGMENTS.roof, 0.2) : mix(PIGMENTS.roof, PIGMENTS.straw, 0.5);
}

/** An eight-pointed rose, each point half inked and half light, the four winds longest. */
export function compassRose(sink: OpSink, x: number, y: number, hand: HandSpec, rubric: Rgb = PIGMENTS.rubric): void {
  const quill = hand.pen === "quill";
  const accent = accentOf(hand, rubric);
  const tilt = quill ? 0.03 : 0;
  const unit = COMPASS_RADIUS / 30;
  const at = (angle: number, r: number) => {
    const [cos, sin] = direction(angle + tilt);
    return [x + cos * r * unit, y + sin * r * unit];
  };
  sink.push("furniture", { t: "discs", xyr: new Float32Array([x, y, COMPASS_RADIUS]), rgb: hand.paperRgb, alpha: 0.72 });

  for (const long of [false, true]) {
    const dark: number[][] = [];
    const light: number[][] = [];
    for (let i = long ? 0 : 1; i < 8; i += 2) {
      const angle = (i * Math.PI) / 4;
      const tip = at(angle, long ? 25 : 14);
      dark.push([x, y, ...at(angle - 0.3, 6), ...tip]);
      light.push([x, y, ...tip, ...at(angle + 0.3, 6)]);
    }
    fillShape(sink, "furniture", shapeOf(dark, true), long ? hand.ink : accent, hand.inkAlpha);
    fillShape(sink, "furniture", shapeOf(light, true), hand.paperRgb, 1);
    strokeShape(sink, "furniture", shapeOf([...dark, ...light], true), hand.ink, hand.inkAlpha, 0.8);
  }

  const ring: number[] = [];
  for (let i = 0; i < 40; i++) ring.push(...at((i * Math.PI) / 20, 16));
  strokeShape(sink, "furniture", shapeOf([ring], true), hand.ink, 0.5, 0.6);
}

/** Where a pin's marker and its name plate sit, before the plate is moved clear of anything. */
export function pinGeometry(
  pin: InkPin,
  x: number,
  y: number,
  font: FontSpec,
  measure: TextMeasurer,
): { marker: Box; plate: Box } {
  const half = textWidth(pin.label, font, measure) / 2 + 7;
  return {
    marker: { x0: x - 9, y0: y - 31, x1: x + 9, y1: y + 1 },
    plate: { x0: x - half, y0: y - 53, x1: x + half, y1: y - 34 },
  };
}

/** A marker with its point on x,y and the name on a plate above it, the plate moved by `shift` to keep clear. */
export function pinStamp(
  sink: OpSink,
  pin: InkPin,
  x: number,
  y: number,
  font: FontSpec,
  measure: TextMeasurer,
  shift: { dx: number; dy: number },
  tones: { rubric: Rgb; hot: Rgb } = { rubric: PIGMENTS.rubric, hot: [178, 58, 44] },
  culture: Culture = "human",
): Box[] {
  const paper = PAPER.surveyor;
  const free = pin.state === "free";
  const body = free ? paper : pin.state === "hot" ? tones.hot : tones.rubric;
  const edge = free ? tones.rubric : paper;

  // A pin is drawn on the overlay, above the lettering and the furniture, so nothing can hide it.
  const marker = shapeOf([[x, y - 30, x + 8, y - 20, x, y, x - 8, y - 20]], true);
  fillShape(sink, "overlay", marker, body, 1);
  strokeShape(sink, "overlay", marker, edge, 1, 1.5);
  sink.push("overlay", { t: "discs", xyr: new Float32Array([x, y - 20, 2.6]), rgb: edge, alpha: 1 });

  const geometry = pinGeometry(pin, x, y, font, measure);
  const { plate: home } = geometry;
  const plate = { x0: home.x0 + shift.dx, y0: home.y0 + shift.dy, x1: home.x1 + shift.dx, y1: home.y1 + shift.dy };
  const outline = shapeOf([platePath(plate, culture)], true);
  fillShape(sink, "overlay", outline, body, 1);
  if (free) strokeShape(sink, "overlay", outline, edge, 1, 1);
  lettering(sink, "overlay", pin.label, font, x + shift.dx, y - 43.5 + shift.dy + capHeight(font) / 2, edge, 1, measure);

  return [
    geometry.marker,
    { x0: plate.x0 - 1, y0: plate.y0 - 1, x1: plate.x1 + 1, y1: plate.y1 + 1 },
  ];
}

const UNIT = Array.from({ length: 36 }, (_, i) => direction(i * 10 * RADIANS));

/** Points on a circle from `from` to `to` degrees (clockwise on screen), in steps of `step` tens of degrees. */
function arc(cx: number, cy: number, r: number, from: number, to: number, step: number): number[] {
  const out: number[] = [];
  const last = Math.round(to / 10);
  for (let i = Math.round(from / 10); ; i = Math.min(i + step, last)) {
    const [cos, sin] = UNIT[i % 36];
    out.push(cx + cos * r, cy + sin * r);
    if (i === last) return out;
  }
}

/** Below this radius in units a crown is too small to have a shape of its own. */
const SPECK = 1.6;

export function treeStamp(
  pen: Pen,
  brush: Brush,
  x: number,
  y: number,
  r: number,
  style: "disc" | "cloud" | "standing",
  key: number,
  mood: MoodSpec,
): void {
  const h = rand01(0, TREE, key, 0);
  const h2 = rand01(0, TREE, key, 1);
  const ink = { id: "tree", rgb: mood.greenInk, breaks: false };
  // A share of the crowns of spring are in blossom, the same share as the woods'.
  const leaf = mood.mood.season === "spring" && h2 > BLOSSOM_FROM ? ("blossom" as const) : ("green" as const);
  const green = { id: "tree", pigment: leaf, strength: 0.72 + 0.2 * h2, key };
  if (mood.bare) {
    bareTree(pen, brush, x, y, r, style, key, ink, h);
    return;
  }

  if (r < SPECK) {
    brush.wash(shapeOf([arc(x, y, r, 0, 360, 6)], true), green);
    pen.tick(x - r, y, x, y + r * 0.8, { ...ink, weight: 0, alpha: 0.7, key });
    return;
  }

  const trunk = (from: number, to: number, weight: 1 | 2) =>
    pen.tick(x, from, x + r * 0.08, to, { ...ink, weight, key: key ^ 1 });
  // The shaded side of a crown: a curve just inside its lower right.
  const shading = (cy: number) => {
    if (r > 3.2) pen.line(arc(x, cy, r * 0.62, 10, 110, 2), false, { ...ink, weight: 0, alpha: 0.6, key: key ^ 3 });
  };

  if (style === "disc") {
    const off = r * 0.4;
    brush.wash(shapeOf([arc(x + off, y + off * 1.2, r, 0, 360, 3)], true), {
      id: "tree-shadow",
      pigment: "shadow",
      strength: 0.16,
      key,
    });
    const crown = lobedCrown(x, y, r, h);
    if (r > 3.2) trunk(y + r * 0.75, y + r * 1.4, r > 7 ? 2 : 1);
    brush.wash(shapeOf([crown], true), green);
    pen.line(crown, true, { ...ink, weight: 1, alpha: 0.85, key });
    shading(y);
    return;
  }

  const standing = style === "standing";
  const cy = standing ? y - r * 0.35 : y;
  const sway = (h - 0.5) * r * 0.3;
  const lobes: [dx: number, dy: number, size: number, from: number, to: number][] = [
    [-0.42, 0.12, 0.62, 70, 250],
    [0, -0.38, 0.66, 190, 350],
    [0.42, 0.1, 0.6, 300, 440],
  ];
  const centre = (i: number) => (i === 1 ? x + sway : x + lobes[i][0] * r);

  if (standing || r > 3.2) {
    const foot = y + r * 1.55;
    trunk(cy + r * 0.5, foot, standing && r > 3.2 ? 2 : 1);
    if (standing) pen.tick(x + r * 0.1, foot, x + r * 0.9, foot - r * 0.1, { ...ink, weight: 0, alpha: 0.6, key: key ^ 2 });
  }
  brush.wash(
    shapeOf(
      lobes.map(([, dy, size], i) => arc(centre(i), cy + dy * r, size * r, 0, 360, 4)),
      true,
    ),
    green,
  );
  const outline = lobes.flatMap(([, dy, size, from, to], i) => arc(centre(i), cy + dy * r, size * r, from, to, 3));
  pen.line(outline, false, { ...ink, weight: 1, alpha: 0.85, key });
  shading(cy);
}

/**
 * A tree in winter: the trunk and a few branches. Seen from above (disc, cloud) the crown is a pale round of
 * what is left of it with its outline thin; the monk's standing tree has no crown at all.
 */
function bareTree(
  pen: Pen,
  brush: Brush,
  x: number,
  y: number,
  r: number,
  style: "disc" | "cloud" | "standing",
  key: number,
  ink: { id: string; rgb: Rgb; breaks: boolean },
  turn: number,
): void {
  if (r < SPECK) {
    pen.tick(x - r, y, x, y + r * 0.8, { ...ink, weight: 0, alpha: 0.5, key });
    return;
  }
  const standing = style === "standing";
  const top = standing ? y - r * 0.35 : y;
  if (!standing) {
    const crown = lobedCrown(x, y, r, turn);
    brush.wash(shapeOf([crown], true), { id: "tree", pigment: "snow", strength: 0.45, key });
    pen.line(crown, true, { ...ink, weight: 0, alpha: 0.5, key });
  } else {
    pen.tick(x, top + r * 0.5, x + r * 0.08, y + r * 1.55, { ...ink, weight: r > 3.2 ? 2 : 1, key: key ^ 1 });
  }
  // Branches fork up and out from the top of the trunk, three to five of them, each with a twig.
  const count = 3 + Math.floor(turn * 3);
  const base = standing ? top + r * 0.5 : y;
  for (let i = 0; i < count; i++) {
    const roll = rand01(0, TREE, key, 4 + i);
    // A standing tree's branches all go up (angles 200 to 350 degrees, y down); a plan tree's go round.
    const at = standing ? 20 + Math.floor(((i + 0.5) / count) * 15 + roll * 1.5) : Math.floor((i * 36) / count + roll * 6);
    const [cos, sin] = UNIT[at % 36];
    const reach = r * (standing ? 0.95 : 0.7) * (0.75 + 0.4 * roll);
    const bx = x + cos * reach;
    const by = base + sin * reach;
    pen.tick(x, base, bx, by, { ...ink, weight: 0, alpha: 0.75, key: key ^ (8 + i) });
    pen.tick(bx, by, bx + cos * reach * 0.35 - sin * reach * 0.25, by + sin * reach * 0.35 + cos * reach * 0.25, { ...ink, weight: 0, alpha: 0.55, key: key ^ (16 + i) });
  }
}

/** A round crown scalloped into six lobes, turned by `turn` (0..1) so neighbours differ. */
function lobedCrown(x: number, y: number, r: number, turn: number): number[] {
  const swell = [0.84, 1.02, 1.1, 1.02];
  const offset = Math.floor(turn * 36);
  const out: number[] = [];
  for (let i = 0; i < 24; i++) {
    const [cos, sin] = UNIT[(offset + Math.floor(i * 1.5)) % 36];
    const rr = r * swell[i % 4];
    out.push(x + cos * rr, y + sin * rr);
  }
  return out;
}
