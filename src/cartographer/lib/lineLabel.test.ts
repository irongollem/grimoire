import { describe, it, expect } from "vitest";
import { layoutLineLabel, paintLineLabels } from "./lineLabel";
import { makeCtx } from "./testCanvas";
import type { LineLabel } from "@/types/dungeonMap.types";

// Every letter as wide as the letter size is high, so widths can be worked out by hand.
const measure = (text: string, px: number): number => text.length * px;

describe("layoutLineLabel", () => {
  it("centres the text on the length of its line", () => {
    // "abcd" at 10 is 40 wide on a line of 100: it starts at 30, so the letter middles are 35, 45, 55, 65.
    const layout = layoutLineLabel(measure, "abcd", [[0, 0], [100, 0]], 10);
    expect(layout?.glyphs.map((g) => [g.char, g.x, g.y, g.angle])).toEqual([["a", 35, 0, 0], ["b", 45, 0, 0], ["c", 55, 0, 0], ["d", 65, 0, 0]]);
  });

  it.each([
    ["drawn right to left", [[100, 0], [0, 0]] as [number, number][], [[45, 0], [55, 0]], 0],
    // Straight down is turned round so it reads upwards.
    ["drawn top to bottom", [[0, 0], [0, 100]] as [number, number][], [[0, 55], [0, 45]], -Math.PI / 2],
  ])("is never upside down on a line %s", (_, path, middles, angle) => {
    const glyphs = layoutLineLabel(measure, "ab", path, 10)?.glyphs ?? [];
    expect(glyphs.map((g) => [g.x, g.y])).toEqual(middles);
    for (const g of glyphs) expect(g.angle).toBeCloseTo(angle);
  });

  it("turns each letter to the line where it stands", () => {
    const glyphs = layoutLineLabel(measure, "abcdefgh", [[0, 0], [50, 0], [50, 50]], 10)?.glyphs ?? [];
    expect(glyphs[0].angle).toBeCloseTo(0);
    expect(glyphs[7].angle).toBeCloseTo(Math.PI / 2);
  });

  it("shrinks to fit down to 70% of the size, and gives up below that", () => {
    // Ten letters at 10 are 100 wide.
    expect(layoutLineLabel(measure, "abcdefghij", [[0, 0], [100, 0]], 10)?.size).toBe(10);
    expect(layoutLineLabel(measure, "abcdefghij", [[0, 0], [70, 0]], 10)?.size).toBe(7);
    expect(layoutLineLabel(measure, "abcdefghij", [[0, 0], [69, 0]], 10)).toBeNull();
  });
});

describe("paintLineLabels", () => {
  function paint(label: LineLabel, audience: "editor" | "players") {
    const { ctx, rec } = makeCtx();
    ctx.measureText = (text) => ({ width: text.length * 10 }) as TextMetrics;
    paintLineLabels(ctx, { a: label }, (p) => p, 100, audience);
    return rec;
  }
  const label: LineLabel = { text: "Quay", path: [[0, 0], [100, 0]], size: 0.4, players: true };

  it.each([[false], [undefined], ["true"], [1]])("gives the players nothing when `players` is %j", (players) => {
    // What a hand-edited or imported row can hold, which the type cannot say.
    const stored = { ...label, players } as unknown as LineLabel;
    expect(paint(stored, "players").texts).toEqual([]);
    expect(paint(stored, "editor").texts.join("")).toBe("QuayQuay");
  });

  it("letters a name too long for its line rather than refusing it", () => {
    expect(paint({ ...label, path: [[0, 0], [1, 0]] }, "players").texts.join("")).toBe("QuayQuay");
  });
});

describe("a name that would be cut off by the picture", () => {
  // Every letter as wide as the type is high, so a run's ends are plain sums.
  const measure = (text: string, size: number) => Array.from(text).length * size;
  const frame = { x0: 0, y0: 0, x1: 100, y1: 100 };
  const xs = (layout: ReturnType<typeof layoutLineLabel>) => layout!.glyphs.map((g) => g.x);

  it("slides along its own line until it is inside (bug: the first letters off the map)", () => {
    const layout = layoutLineLabel(measure, "Mill", [[-60, 50], [80, 50]], 10, frame);
    expect(layout!.size).toBe(10);
    expect(Math.min(...xs(layout)) - 5).toBeGreaterThanOrEqual(0);
    expect(layout!.glyphs.every((g) => g.y === 50)).toBe(true);
    // Without a frame it sits in the middle of its line.
    expect(xs(layoutLineLabel(measure, "Mill", [[-60, 50], [80, 50]], 10))).toEqual([-5, 5, 15, 25]);
  });

  it("is left out when no place on the line holds it (bug: half a name along the top edge)", () => {
    expect(layoutLineLabel(measure, "Mill", [[10, 2], [90, 2]], 10, frame)).toBeNull();
    expect(layoutLineLabel(measure, "Mill", [[80, 50], [130, 50]], 10, frame)).toBeNull();
  });
});
