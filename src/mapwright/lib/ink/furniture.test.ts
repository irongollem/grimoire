import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { FONTS } from "@/mapwright/lib/ink/fonts";
import { grouped, proceduralFurniture, scaleFor } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { createOpList, fakeMeasurer, spyPen } from "@/mapwright/lib/ink/opList";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import type { Box, Brush, Op, TitleBlock, WashStroke } from "@/mapwright/lib/ink/types";
import { HANDS, type Hand } from "@/mapwright/public/ink";

const sheet = makeSheet({ cx: 0, cy: 0, width: 640 }, { width: 1600, height: 1131 }, 7);
const village: TitleBlock = { name: "Harmere", band: "village", souls: 600, dateLine: "as it stood in the year 961" };

function drawn(hand: Hand, title = village) {
  const fonts = FONTS[hand];
  const { boxes, plan } = proceduralFurniture.layout(sheet, title, "feet", fonts, fakeMeasurer);
  const sink = createOpList();
  proceduralFurniture.draw(sink, plan, HAND_SPECS[hand], spyPen());
  return { boxes, sink };
}

function extent(op: Op): Box[] {
  const around = (x: number, y: number, rx: number, ry = rx) => ({ x0: x - rx, y0: y - ry, x1: x + rx, y1: y + ry });
  if (op.t === "glyph") {
    const half = (fakeMeasurer.width(op.text, op.font) * op.scale) / 2;
    return [around(op.x, op.y, half, (op.font.size * op.scale) / 2)];
  }
  if (op.t === "discs") return [around(op.xyr[0], op.xyr[1], op.xyr[2])];
  if (op.t !== "fill" && op.t !== "stroke") throw new Error(`furniture emitted ${op.t}`);
  const pad = op.t === "stroke" ? op.width / 2 : 0;
  return Array.from({ length: op.shape.points.length / 2 }, (_, i) =>
    around(op.shape.points[2 * i], op.shape.points[2 * i + 1], pad),
  );
}

const inside = (a: Box, b: Box) => a.x0 >= b.x0 && a.y0 >= b.y0 && a.x1 <= b.x1 && a.y1 <= b.y1;

const words = (ops: Op[]) => ops.flatMap((op) => (op.t === "glyph" ? [op.text] : [])).join("");

describe("furniture", () => {
  it.each(HANDS)("reserves every mark it draws (%s)", (hand) => {
    // Bug: a label placed under the cartouche, scale bar or compass because its box is smaller than its art.
    const { boxes, sink } = drawn(hand, { ...village, name: "Saint Aldhelm under the Long Hill", souls: 48210 });
    const loose = sink.layers.furniture.flatMap(extent).filter((mark) => !boxes.some((box) => inside(mark, box)));
    expect(sink.layers.furniture.length).toBeGreaterThan(10);
    expect(loose).toEqual([]);
  });

  it("writes the title as print in capitals and as a hand with a drop capital", () => {
    // Bug: the surveyor's caps flag ignored, or the quill's initial set in the title's own ink and size.
    expect(words(drawn("surveyor").sink.layers.furniture)).toContain("HARMEREVILLAGE·600SOULS");
    const quill = drawn("quill").sink.layers.furniture;
    expect(words(quill)).toContain("HarmereVillage of 600 souls");
    const initial = quill.find((op) => op.t === "glyph" && op.text === "H");
    expect(initial).toMatchObject({ font: FONTS.quill.initial, rgb: [138, 43, 34] });
  });

  it("leaves no empty date line", () => {
    // Bug: a town without a date drawing "undefined", or keeping the plate as tall as with one.
    const plain = drawn("quill", { name: "Harmere", band: "village", souls: 600 });
    expect(words(plain.sink.layers.furniture)).not.toContain("undefined");
    expect(plain.boxes[0].y1).toBeLessThan(drawn("quill").boxes[0].y1);
  });

  it("groups thousands by hand", () => {
    // Bug: a group dropped or zero-stripped once a city passes a thousand, or a million.
    expect([600, 1000, 48210, 1050007].map(grouped)).toEqual(["600", "1,000", "48,210", "1,050,007"]);
  });

  it("measures a round distance that fits at every scale", () => {
    // Bug: a bar of odd length, one that crosses the sheet at hamlet scale, or a stub at city scale.
    for (const k of [0.3, 0.78, 1.24, 2.5, 3.8]) {
      for (const units of ["feet", "metres"] as const) {
        const { value, length } = scaleFor(k, units);
        expect(String(value)).toMatch(/^(1|2|25|5)0+$/);
        expect(length).toBeCloseTo(value * (units === "feet" ? 0.3048 : 1) * k);
        expect(length).toBeLessThanOrEqual(400);
        expect(length).toBeGreaterThan(130);
      }
    }
  });

  it("returns boxes that hold the pin's marker and plate", () => {
    // Bug: the placer writing a street name across the DM's pin.
    const sink = createOpList();
    const pin = { id: "p", x: 0, y: 0, label: "The Drowned Rat", state: "free" as const };
    const boxes = proceduralFurniture.pin(sink, pin, 400, 300, FONTS.surveyor, fakeMeasurer);
    const loose = sink.layers.letters.flatMap(extent).filter(
      (mark) => !boxes.some((b) => inside(mark, { x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1 })),
    );
    expect(sink.layers.letters.length).toBeGreaterThan(3);
    expect(loose).toEqual([]);
  });

  it("keeps the inside of a wood to sparse ticks and draws its edge", () => {
    // Bug: a 50,000 city's woods emitting an outline and a wash for every tree.
    for (const style of ["disc", "cloud", "standing"] as const) {
      const pen = spyPen();
      const washes: WashStroke[] = [];
      const brush: Brush = { wash: (_shape, stroke) => void washes.push(stroke), flush: () => {} };
      for (let key = 0; key < 200; key++) proceduralFurniture.tree(pen, brush, 0, 0, 5, style, false, key);
      expect(washes).toEqual([]);
      expect(pen.calls.length).toBeGreaterThan(30);
      expect(pen.calls.length).toBeLessThan(110);
      proceduralFurniture.tree(pen, brush, 0, 0, 5, style, true, 1);
      expect(washes.map((w) => w.pigment)).toContain("green");
      // The outline and, on a crown this size or larger, the shaded side or nothing else.
      expect(pen.calls.filter((c) => c.kind === "line").length).toBeGreaterThanOrEqual(1);
    }
  });

  it("is the only way to the stand-in art", () => {
    // Bug: a drawing module reaching past the facade, so the hand-drawn glyphs replace only some of the art.
    const here = import.meta.dirname;
    const others = readdirSync(here).filter((f) => f.endsWith(".ts") && !f.startsWith("furniture"));
    expect(others).toContain("types.ts");
    expect(others.filter((f) => /furnitureStandins/.test(readFileSync(`${here}/${f}`, "utf8")))).toEqual([]);
  });
});
