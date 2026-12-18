import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { describe, expect, it } from "vitest";
import { fadeMask, granulationTile, groundOps, groundWash, paperOps } from "@/mapwright/lib/ink/groundWash";
import { HAND_SPECS, type HandSpec } from "@/mapwright/lib/ink/hands";
import { createOpList, subpathsOf } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { RasterImage, Sheet } from "@/mapwright/lib/ink/types";

const SIZE = { width: 1600, height: 1131 };
const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
const flat = PAINT_SPECS.flat;
const plain = (hand: HandSpec) => moodSpec(DEFAULT_MOOD, hand);

function wash(town = testTown(), t = 0.5, on: Sheet = sheet): RasterImage {
  const image = groundWash(town, t, on, flat, plain(HAND_SPECS.surveyor));
  if (!image) throw new Error("expected an image");
  return image;
}

/** The pixel over a spot given in metres. */
function at(image: RasterImage, mx: number, my: number): number[] {
  const c = Math.floor((sheet.x(mx) / SIZE.width) * image.cols);
  const r = Math.floor((sheet.y(my) / SIZE.height) * image.rows);
  const i = 4 * (r * image.cols + c);
  return Array.from(image.rgba.slice(i, i + 4));
}

function alphas(image: RasterImage, row: number): number[] {
  return Array.from({ length: image.cols }, (_, c) => image.rgba[4 * (row * image.cols + c) + 3]);
}

describe("groundWash", () => {
  it("paints nothing in ink only", () => {
    expect(groundWash(testTown(), 0.5, sheet, PAINT_SPECS.ink, plain(HAND_SPECS.surveyor))).toBeNull();
  });

  it("is the same number of cells for a city as for a hamlet", () => {
    const city = makeSheet({ cx: 0, cy: 0, width: 4200 }, SIZE, TEST_SEED);
    const a = wash();
    const b = wash(testTown(), 0.5, city);
    expect([b.cols, b.rows]).toEqual([a.cols, a.rows]);
    expect(a.cols).toBe(267);
  });

  it("paints the same image on a redraw", () => {
    const draw = () => groundWash(testTown(), 0.5, sheet, PAINT_SPECS.watercolour, plain(HAND_SPECS.surveyor))?.rgba;
    expect(draw()).toEqual(draw());
  });

  it("leaves no colour at the sheet's edge and keeps it in the middle", () => {
    const image = wash();
    expect(Math.max(...alphas(image, 0), ...alphas(image, image.rows - 1))).toBe(0);
    expect(at(image, 0, 0)[3]).toBeGreaterThan(100);
  });

  it("wears to earth only where the town has reached by t", () => {
    const before = wash(testTown(), 0);
    const after = wash(testTown(), 1);
    expect(at(after, 20, 20)).not.toEqual(at(before, 20, 20));
    // Never reached.
    expect(at(after, -185, 0)).toEqual(at(before, -185, 0));
  });

  it("greens the ground beside water", () => {
    const dry = testTown();
    dry.water = [];
    // Green over red.
    const greenness = ([r, g]: number[]) => g - r;
    expect(greenness(at(wash(testTown(), 0), 0, 95))).toBeGreaterThan(greenness(at(wash(dry, 0), 0, 95)));
  });

  it("lights ground that faces north west, not south east", () => {
    const sloped = (sign: number) => {
      const town = testTown();
      const { x0, y0, step, cols, values } = town.ground.height;
      town.ground.height.values = values.map((_, i) => sign * 0.1 * (x0 + (i % cols) * step + y0 + Math.floor(i / cols) * step));
      return at(wash(town, 0), 0, 0);
    };
    expect(sloped(1)[0]).toBeGreaterThan(sloped(-1)[0]);
  });
});

describe("fadeMask", () => {
  it("closes over the edge, clears the middle and frays in between rather than running straight", () => {
    const image = fadeMask(sheet, plain(HAND_SPECS.surveyor));
    expect(Math.min(...alphas(image, 0))).toBe(255);
    expect(alphas(image, Math.floor(image.rows / 2))[Math.floor(image.cols / 2)]).toBe(0);
    const nearTop = alphas(image, Math.floor(image.rows * 0.08)).slice(40, -40);
    expect(Math.max(...nearTop) - Math.min(...nearTop)).toBeGreaterThan(40);
  });

  it("browns the edge only for a hand that burns it", () => {
    expect(Array.from(fadeMask(sheet, plain(HAND_SPECS.surveyor)).rgba.slice(0, 3))).toEqual([...HAND_SPECS.surveyor.paperRgb]);
    expect(fadeMask(sheet, plain(HAND_SPECS.quill)).rgba[0]).toBeLessThan(HAND_SPECS.quill.paperRgb[0]);
  });
});

describe("granulationTile", () => {
  it("is mostly clear, so it speckles the wash and does not grey it", () => {
    const { rgba } = granulationTile(TEST_SEED, plain(HAND_SPECS.quill));
    const clear = rgba.filter((value, i) => i % 4 === 3 && value === 0).length;
    expect(clear / (rgba.length / 4)).toBeGreaterThan(0.5);
  });
});

describe("groundOps", () => {
  const ground = (paint: keyof typeof PAINT_SPECS, on: Sheet = sheet) => {
    const list = createOpList();
    groundOps(list, testTown(), on, plain(HAND_SPECS.quill), PAINT_SPECS[paint]);
    return list.layers.ground;
  };

  it("lays wash, blooms, granulation and river bleed only as far as the paint has them", () => {
    expect(ground("ink")).toEqual([]);
    expect(ground("flat").map((op) => op.t)).toEqual(["image"]);
    const wet = ground("watercolour");
    expect(wet.filter((op) => op.t === "image")).toHaveLength(2);
    expect(wet.filter((op) => op.t === "stroke" && !op.shape.closed)).toHaveLength(PAINT_SPECS.watercolour.bleed.length);
  });

  it("rims a bloom raggedly, never as a compass circle", () => {
    // Bug: blooms were discs with a dark rim, which read as rings left by a cup.
    const rims = ground("watercolour").flatMap((op) => (op.t === "stroke" && op.shape.closed ? subpathsOf(op.shape) : []));
    expect(rims.length).toBeGreaterThan(0);
    for (const rim of rims) {
      const xs = Array.from(rim.filter((_, i) => i % 2 === 0));
      const ys = Array.from(rim.filter((_, i) => i % 2 === 1));
      const cx = xs.reduce((sum, v) => sum + v, 0) / xs.length;
      const cy = ys.reduce((sum, v) => sum + v, 0) / ys.length;
      const radii = xs.map((x, i) => Math.hypot(x - cx, ys[i] - cy));
      expect(Math.max(...radii) / Math.min(...radii)).toBeGreaterThan(1.15);
    }
  });

  it("keeps the blooms few at any scale", () => {
    for (const width of [160, 420, 1900, 9000]) {
      const ops = ground("watercolour", makeSheet({ cx: 0, cy: 0, width }, SIZE, TEST_SEED));
      const count = ops.filter((op) => op.t === "radial").length;
      expect(count).toBeGreaterThan(5);
      expect(count).toBeLessThanOrEqual(PAINT_SPECS.watercolour.blooms);
    }
  });
});

describe("paperOps", () => {
  it("ages the quill's paper and leaves the surveyor's clean, with one fade either way", () => {
    const paper = (hand: keyof typeof HAND_SPECS) => {
      const list = createOpList();
      paperOps(list, sheet, plain(HAND_SPECS[hand]));
      return list.layers;
    };
    const clean = paper("surveyor");
    const aged = paper("quill");
    expect(clean.paper.map((op) => op.t)).toEqual(["fill"]);
    expect(clean.overlay.map((op) => op.t)).toEqual(["image"]);
    expect(aged.paper.filter((op) => op.t === "radial")).toHaveLength(16);
    expect(aged.overlay.map((op) => op.t)).toEqual(["image", "discs"]);
    expect(clean.fade).toHaveLength(1);
    expect(aged.fade).toHaveLength(1);
  });
});
