import { describe, expect, it } from "vitest";
import { LAND_BRUSH, TOWN_BRUSH, TOWN_PAINT } from "@/mapwright/lib/brush/palettes";
import { fitPath } from "@/mapwright/lib/brush/strokeEdit";
import { LAND_SHEET } from "@/mapwright/public/land";
import { parseLandMapRecipe } from "@/mapwright/public/landRecipe";
import { LAND_STROKES, TOWN_SCARS, TOWN_STROKES, type Point } from "@/mapwright/public/types";

describe("LAND_BRUSH", () => {
  it("keeps a stroke's coordinates out to the corners of the sheet", () => {
    // Bug: the town's 20 km clamp folding a continent into the middle of the sheet.
    const corners: Point[] = [
      [LAND_SHEET.x0, LAND_SHEET.y0],
      [LAND_SHEET.x1, LAND_SHEET.y1],
    ];
    expect(fitPath(LAND_BRUSH, corners, "land", 16_000)).toEqual(corners);
  });

  it("makes nothing the land parser drops, at its farthest point and widest brush", () => {
    // Bug: a limit over the parser's, so a stroke painted on screen is gone after Keep.
    const strokes = LAND_BRUSH.kinds.map(({ value, size }) => ({
      id: value,
      kind: value,
      radius: size.max,
      paths: [fitPath(LAND_BRUSH, [[9e9, -9e9]], value, size.max)!],
    }));
    const kept = parseLandMapRecipe({ maker: "land", land: { seed: 1, strokes } })!.land.strokes;
    expect(kept).toEqual(strokes);
  });

  it.each([
    ["metres", "32 km"],
    ["feet", "20 mi"],
  ] as const)("says a width in %s as %s, twice the radius", (units, text) => {
    // Bug: a land brush reading "32000 m" or a figure in feet.
    expect(LAND_BRUSH.sizeText(units, "sea", 16_000)).toBe(text);
  });
});

describe("palettes", () => {
  it.each([
    [TOWN_BRUSH, TOWN_STROKES],
    [LAND_BRUSH, LAND_STROKES],
    [TOWN_PAINT, [...TOWN_STROKES, ...TOWN_SCARS]],
  ])("offer every kind of their recipe, each size reachable by its steps", (palette, all) => {
    // Bug: a kind that cannot be painted, or a slider whose end or start no step lands on.
    expect(palette.kinds.map((k) => k.value).sort()).toEqual([...all].sort());
    for (const { size } of palette.kinds) {
      expect((size.max - size.min) % size.step).toBe(0);
      expect((size.start - size.min) % size.step).toBe(0);
      expect(size.start).toBeLessThanOrEqual(size.max);
    }
  });
});
