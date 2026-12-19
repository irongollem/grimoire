import { describe, expect, it } from "vitest";
import { FONTS } from "@/mapwright/lib/ink/fonts";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { clipPath, layGlyphs, letter, pathOf, readable } from "@/mapwright/lib/ink/textPath";

const font = FONTS.quill.street.street;
const word = letter("Mill Street", font, fakeMeasurer);

describe("text along a line", () => {
  it("turns a line drawn right to left so the name is not upside down", () => {
    // Bug: a street digitised westward is lettered upside down.
    const glyphs = layGlyphs(pathOf(readable([[300, 50], [100, 60]])), word, font.size, font.tracking) ?? [];
    expect(glyphs).toHaveLength(word.chars.length);
    expect(glyphs.every((g) => g.cos > 0)).toBe(true);
    expect(glyphs[0].x).toBeLessThan(glyphs[glyphs.length - 1].x);
  });

  it("refuses a corner and takes a gentle curve", () => {
    // Bug: letters fanned or overlapping round a sharp bend.
    const corner = pathOf([[0, 0], [40, 0], [40, 40]]);
    expect(layGlyphs(corner, word, font.size, font.tracking)).toBeNull();
    const curve = pathOf([[0, 0], [30, 2], [60, 6], [90, 12], [120, 20]]);
    expect(layGlyphs(curve, word, font.size, font.tracking)).toHaveLength(word.chars.length);
  });

  it("keeps the font's kerning in the letter advances", () => {
    // Bug: measuring letter by letter spreads a kerned pair apart.
    const kerned = { width: (text: string) => text.length * 10 - (text.includes("AV") ? 3 : 0) };
    expect(letter("AV", { ...font, tracking: 0 }, kerned).advances).toEqual([10, 7]);
  });

  it("keeps the two ends of a line that leaves the box apart", () => {
    // Bug: a name laid straight across the gap where the line ran off the sheet.
    const parts = clipPath([[10, 10], [50, 10], [150, 10], [150, 50], [50, 50]], { x0: 0, y0: 0, x1: 100, y1: 100 });
    expect(parts).toEqual([
      [[10, 10], [50, 10], [100, 10]],
      [[100, 50], [50, 50]],
    ]);
  });
});
