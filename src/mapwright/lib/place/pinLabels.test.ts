import { describe, expect, it } from "vitest";
import { labelSize, layoutPinLabels, type PinLabel, type PinMark } from "@/mapwright/lib/place/pinLabels";

const VIEW = { cx: 0, cy: 0, width: 1600 };
const SIZE = 16;
const pin = (id: string, x: number, y: number, name = "The Banked Hearth"): PinMark => ({ id, name, at: [x, y], radius: 10 });

const overlap = (a: PinLabel, b: PinLabel) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const covers = (box: PinLabel, { at: [x, y], radius }: PinMark) =>
  Math.hypot(x - Math.max(box.x, Math.min(x, box.x + box.width)), y - Math.max(box.y, Math.min(y, box.y + box.height))) < radius;

function expectClear(pins: PinMark[]) {
  const labels = [...layoutPinLabels(pins, SIZE, VIEW).values()];
  expect(labels).toHaveLength(pins.length);
  labels.forEach((label, i) => {
    for (const other of labels.slice(i + 1)) expect(overlap(label, other)).toBe(false);
    for (const dot of pins) expect(covers(label, dot)).toBe(false);
  });
}

describe("pin names", () => {
  it("sits a lone name just above its dot", () => {
    const label = layoutPinLabels([pin("a", 0, 0)], SIZE, VIEW).get("a")!;
    expect([label.x + label.width / 2, label.led]).toEqual([0, false]);
    expect(label.y + label.height).toBeLessThan(-10);
  });

  it("keeps two close pins' names off each other and off both dots", () => {
    // Bug: the second name lying over the first pin's dot, and over its name.
    expectClear([pin("a", 0, 0), pin("b", 0, 30, "The Bee-Yard")]);
  });

  it("stacks a crowd of pins on one spot", () => {
    expectClear(Array.from({ length: 9 }, (_, i) => pin(`p${i}`, i * 3, i * 2)));
  });

  it("keeps a name on the sheet where the dot is at its edge", () => {
    // Bug: the name of a pin by the top edge lettered off the map.
    const label = layoutPinLabels([pin("a", 0, -560)], SIZE, VIEW).get("a")!;
    expect(label.y).toBeGreaterThanOrEqual(-565.5);
  });

  it("is lettered at the sheet's size, and never too small to read", () => {
    // Bug: names fixed in screen pixels, dwarfing the town on a small picture.
    expect(labelSize(VIEW, 1.6)).toBe(16);
    expect(labelSize(VIEW, 4)).toBe(36);
  });
});
