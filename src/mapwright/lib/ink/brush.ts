/*
 * The wash brush (#1456): where a paint turns "this shape is earth" into ops. Watercolour sits a little off
 * its linework, pools and thins from wash to wash, and dries darker inside its edge; flat lays the same
 * colour evenly; ink only lays nothing but the paper that hides what is underneath.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import type { MoodSpec } from "@/mapwright/lib/ink/moods";
import { subpathsOf } from "@/mapwright/lib/ink/opList";
import type { PaintSpec } from "@/mapwright/lib/ink/paints";
import { mix } from "@/mapwright/lib/ink/palette";
import type { Brush, Op, OpSink, Rgb, Shape, Sheet, WashStroke } from "@/mapwright/lib/ink/types";
import { clamp, lerp } from "@/mapwright/lib/town/params";

const WASH = stage("ink.brush.wash");
/** How far a pooled rim leans from its pigment toward the ink. */
const RIM_DEPTH = 0.35;

export const nullBrush: Brush = { wash: () => {}, flush: () => {} };

function shifted(shape: Shape, dx: number, dy: number): Shape {
  const points = shape.points.slice();
  for (const path of subpathsOf({ ...shape, points })) {
    for (let i = 0; i < path.length; i += 2) {
      path[i] += dx;
      path[i + 1] += dy;
    }
  }
  return { ...shape, points };
}

/**
 * `strength` is the alpha, except for the "roof" pigment, where it picks within the paint's `roofAlpha`
 * (so a flat roof is solid and a watercolour roof lets the ground through).
 */
export function createBrush(paint: PaintSpec, mood: MoodSpec, sheet: Sheet): Brush {
  let ops: Op[] = [];
  const { hand } = mood;

  const rgbOf = (pigment: WashStroke["pigment"]): Rgb => (pigment === "paper" ? hand.paperRgb : mood.pigment(pigment));

  return {
    wash: (shape, stroke) => {
      if (paint.fills === "knockout") {
        // Lava is a light of its own: even a sheet with no colour lays it down.
        if (stroke.knockout) ops.push({ t: "fill", shape, rgb: stroke.pigment === "water" && mood.glow ? rgbOf("water") : hand.paperRgb, alpha: 1 });
        return;
      }
      const rgb = rgbOf(stroke.pigment);
      const base =
        stroke.pigment === "roof" ? lerp(paint.roofAlpha[0], paint.roofAlpha[1], stroke.strength) : stroke.strength;
      // Paper is there to hide things: it neither thins nor slips off what it covers.
      if (stroke.pigment === "paper") {
        ops.push({ t: "fill", shape, rgb, alpha: clamp(base, 0, 1) });
        return;
      }
      const roll = (extra: number) => rand01(sheet.seed, WASH, stroke.key, 0, extra) - 0.5;
      const alpha = clamp(base * (1 + roll(0) * paint.alphaNoise), 0, 1);
      const laid = paint.register > 0 ? shifted(shape, roll(1) * 2 * paint.register, roll(2) * 2 * paint.register) : shape;
      ops.push({ t: "fill", shape: laid, rgb, alpha });
      if (stroke.rim && paint.rim) {
        ops.push({
          t: "stroke",
          shape: stroke.rimAlong ? shifted(stroke.rimAlong, roll(1) * 2 * paint.register, roll(2) * 2 * paint.register) : laid,
          clip: laid,
          rgb: mix(rgb, mood.deep, RIM_DEPTH),
          alpha: paint.rim.alpha,
          // The clip eats the outer half.
          width: paint.rim.width * 2,
          cap: "round",
          join: "round",
        });
      }
    },
    flush: (sink: OpSink) => {
      for (const op of ops) sink.push("wash", op);
      ops = [];
    },
  };
}
