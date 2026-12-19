import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { describe, expect, it } from "vitest";
import { createBrush, nullBrush } from "@/mapwright/lib/ink/brush";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { createOpList, shapeOf } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW } from "@/mapwright/lib/ink/testTown";
import type { Brush, Op, WashStroke } from "@/mapwright/lib/ink/types";
import type { Paint } from "@/mapwright/public/ink";

const sheet = makeSheet(TEST_VIEW, { width: 1600, height: 1131 }, TEST_SEED);
const hand = HAND_SPECS.quill;
const square = shapeOf([[10, 10, 50, 10, 50, 50, 10, 50]], true);

function paintWith(paint: Paint, ...strokes: Partial<WashStroke>[]): Op[] {
  const brush = createBrush(PAINT_SPECS[paint], moodSpec(DEFAULT_MOOD, hand), sheet);
  for (const stroke of strokes) brush.wash(square, { id: "w", pigment: "earth", strength: 0.6, key: 1, ...stroke });
  return drain(brush);
}

function drain(brush: Brush): Op[] {
  const list = createOpList();
  brush.flush(list);
  return list.layers.wash;
}

describe("createBrush", () => {
  it("lays only knockout paper in ink only, so no colour leaks and roofs still hide what is under them", () => {
    const ops = paintWith("ink", { rim: true }, { pigment: "roof", knockout: true });
    expect(ops).toEqual([{ t: "fill", shape: square, rgb: hand.paperRgb, alpha: 1 }]);
  });

  it("pools a watercolour rim inside the wash's own edge, not around it or around the unshifted shape", () => {
    const [fill, rim] = paintWith("watercolour", { rim: true });
    if (fill.t !== "fill" || rim.t !== "stroke") throw new Error("expected a fill and its rim");
    expect(rim.clip).toBe(fill.shape);
    expect(rim.shape).toBe(fill.shape);
    expect(rim.width).toBe(PAINT_SPECS.watercolour.rim!.width * 2);
    expect(rim.rgb[0]).toBeLessThan(fill.rgb[0]);
  });

  it("lays flat colour evenly: the asked alpha, a solid roof, nothing shifted and no rim", () => {
    const ops = paintWith("flat", { rim: true, key: 1 }, { pigment: "roof", strength: 0.2, key: 2 });
    expect(ops).toHaveLength(2);
    expect(ops[0]).toMatchObject({ t: "fill", shape: square, alpha: 0.6 });
    expect(ops[1]).toMatchObject({ t: "fill", shape: square, alpha: 1 });
  });

  it("thins and misregisters watercolour by key alone, so a redraw does not shimmer", () => {
    expect(paintWith("watercolour", { key: 7 })).toEqual(paintWith("watercolour", { key: 7 }));
    const [a, b] = paintWith("watercolour", { key: 7 }, { key: 8 });
    if (a.t !== "fill" || b.t !== "fill") throw new Error("expected fills");
    expect(a.alpha).not.toBe(b.alpha);
    expect(Array.from(a.shape.points)).not.toEqual(Array.from(b.shape.points));
    const shift = a.shape.points[0] - square.points[0];
    expect(Math.abs(shift)).toBeLessThanOrEqual(PAINT_SPECS.watercolour.register);
    expect(Array.from(square.points.slice(0, 2))).toEqual([10, 10]);
  });

  it("keeps a paper fill solid and in place under watercolour, so it still hides what it covers", () => {
    const [fill] = paintWith("watercolour", { pigment: "paper", strength: 1 });
    expect(fill).toEqual({ t: "fill", shape: square, rgb: hand.paperRgb, alpha: 1 });
  });

  it("does not paint a wash twice when flushed twice, and the null brush paints nothing", () => {
    const brush = createBrush(PAINT_SPECS.flat, moodSpec(DEFAULT_MOOD, hand), sheet);
    brush.wash(square, { id: "w", pigment: "green", strength: 1, key: 1 });
    expect(drain(brush)).toHaveLength(1);
    expect(drain(brush)).toHaveLength(0);
    nullBrush.wash(square, { id: "w", pigment: "green", strength: 1, key: 1, knockout: true });
    expect(drain(nullBrush)).toHaveLength(0);
  });
});
