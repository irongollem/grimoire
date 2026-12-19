import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { FONTS } from "@/mapwright/lib/ink/fonts";
import { placePins } from "@/mapwright/lib/ink/furniturePins";
import { pinGeometry } from "@/mapwright/lib/ink/furnitureStandins";
import { grouped, proceduralFurniture, scaleFor } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { createOpList, fakeMeasurer, spyPen } from "@/mapwright/lib/ink/opList";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { LAYERS, type Box, type Op, type TitleBlock } from "@/mapwright/lib/ink/types";
import { HANDS, type Hand } from "@/mapwright/public/ink";

const sheet = makeSheet({ cx: 0, cy: 0, width: 640 }, { width: 1600, height: 1131 }, 7);
const SIZE = { width: 1600, height: 1131 };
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
  it("letters a window's own sentence in place of the host's kind and souls", () => {
    // Bug: a district shown as a window said "Town, 2,800 souls" of its host under its own name.
    const lettered = words(drawn("surveyor", { ...village, sentence: "District of Harmere" }).sink.layers.furniture).toLowerCase().replaceAll(" ", "");
    expect(lettered).toContain("districtofharmere");
    expect(lettered).not.toContain("souls");
  });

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

  it("says what stands: souls left when waning, ruins or abandoned otherwise", () => {
    // Bug: a ruined town's plate still counting 600 souls, or a waning one counting the souls it had.
    const said = (decline: TitleBlock["decline"], souls = 480) => words(drawn("quill", { ...village, souls, decline }).sink.layers.furniture);
    expect(said("waning")).toContain("HarmereVillage of about 480 souls");
    expect(said("ruined")).toContain("HarmereRuins of a village");
    expect(said("abandoned")).toContain("HarmereAbandoned village");
    expect(words(drawn("surveyor", { ...village, souls: 480, decline: "waning" }).sink.layers.furniture)).toContain("HARMEREVILLAGE·ABOUT480SOULS");
    expect(said("ruined")).not.toContain("souls");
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
        const { value, length } = scaleFor(k, units) ?? { value: 0, length: 0 };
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
    const boxes = proceduralFurniture.pins(sink, [{ pin, x: 400, y: 300 }], [], SIZE, FONTS.surveyor, fakeMeasurer);
    const loose = sink.layers.overlay.flatMap(extent).filter(
      (mark) => !boxes.some((b) => inside(mark, { x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1 })),
    );
    expect(sink.layers.overlay.length).toBeGreaterThan(3);
    expect(loose).toEqual([]);
  });

  it("draws pins above the furniture, so a pin under the title plate still shows", () => {
    // Bug (pins hidden): pins were drawn on "letters", below the "furniture" layer, so the title plate covered them.
    const sink = createOpList();
    const pin = { id: "p", x: 0, y: 0, label: "Gate", state: "linked" as const };
    proceduralFurniture.pins(sink, [{ pin, x: 100, y: 60 }], [], SIZE, FONTS.quill, fakeMeasurer);
    expect(sink.layers.letters).toEqual([]);
    expect(sink.layers.overlay.length).toBeGreaterThan(3);
    expect(LAYERS.indexOf("overlay")).toBeGreaterThan(LAYERS.indexOf("furniture"));
  });

  it("keeps a pin's plate on the sheet, off the other pins and off the furniture", () => {
    // Bug (pin plate): a plate at x=1810 on a 1600 wide sheet, two pins drawn on top of each other, a plate under the title.
    const fonts = FONTS.quill;
    const label = "The Drowned Rat";
    const at = (id: string, x: number, y: number) => ({ pin: { id, x: 0, y: 0, label, state: "free" as const }, x, y });
    const title = { x0: 28, y0: 28, x1: 400, y1: 150 };
    const placed = placePins([at("a", 1810, 500), at("b", 300, 100), at("c", 1000, 600), at("d", 1000, 600)], [title], SIZE, fonts.pin, fakeMeasurer);
    const plates = placed.map(({ pin, x, y, dx, dy }) => {
      const { plate } = pinGeometry(pin, x, y, fonts.pin, fakeMeasurer);
      return { x0: plate.x0 + dx, y0: plate.y0 + dy, x1: plate.x1 + dx, y1: plate.y1 + dy };
    });
    const hits = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    for (const plate of plates) {
      expect(plate.x0).toBeGreaterThanOrEqual(0);
      expect(plate.x1).toBeLessThanOrEqual(SIZE.width);
      expect(hits(plate, title)).toBe(false);
    }
    expect(hits(plates[2], plates[3])).toBe(false);
    expect(placed).toEqual(placePins([at("a", 1810, 500), at("b", 300, 100), at("c", 1000, 600), at("d", 1000, 600)], [title], SIZE, fonts.pin, fakeMeasurer));
  });

  it("holds the title plate to a width and shortens a long date instead of growing it", () => {
    // Bug (title plate): a long calendar date stretched the plate over the town and off the sheet.
    const long = "as it stood on the thirty-first day of the Month of the Long Shadows in the year of the Third Reckoning of the Seven Kings of the Sunless Coast";
    const { boxes, sink } = drawn("quill", { ...village, dateLine: long });
    expect(boxes[0].x1).toBeLessThanOrEqual(760);
    const date = sink.layers.furniture.filter((op) => op.t === "glyph" && op.font === FONTS.quill.date);
    expect(date.length).toBeGreaterThan(0);
    expect(words(date)).toContain("...");
    for (const op of date) if (op.t === "glyph") expect(op.scale).toBeGreaterThanOrEqual(0.6);
    // A date that merely runs long is shrunk, not cut.
    const mild = drawn("quill", { ...village, dateLine: "as it stood on the thirty-first day of the Long Shadows" }).sink.layers.furniture;
    expect(words(mild)).not.toContain("...");
  });

  it("never draws a scale bar over the longest, and none where nothing round fits", () => {
    // Bug (scale bar): a town under 57 m across fell back to a 20 m bar 560 units long.
    for (const k of [10, 28, 60, 120, 400]) {
      const bar = scaleFor(k, "metres");
      expect(bar === null || bar.length <= 430).toBe(true);
    }
    expect(scaleFor(28, "metres")).toMatchObject({ value: 10 });
    expect(scaleFor(1000, "metres")).toBeNull();
    const tiny = makeSheet({ cx: 0, cy: 0, width: 1.2 }, { width: 1600, height: 1131 }, 7);
    const { plan } = proceduralFurniture.layout(tiny, village, "metres", FONTS.quill, fakeMeasurer);
    const sink = createOpList();
    expect(() => proceduralFurniture.draw(sink, plan, HAND_SPECS.quill, spyPen())).not.toThrow();
  });

  it("is the only way to the stand-in art", () => {
    // Bug: a drawing module reaching past the facade, so the hand-drawn glyphs replace only some of the art.
    const here = import.meta.dirname;
    const others = readdirSync(here).filter((f) => f.endsWith(".ts") && !f.startsWith("furniture"));
    expect(others).toContain("types.ts");
    expect(others.filter((f) => /furnitureStandins/.test(readFileSync(`${here}/${f}`, "utf8")))).toEqual([]);
  });
});
