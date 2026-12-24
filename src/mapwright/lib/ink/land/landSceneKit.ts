/*
 * A test helper: a land scene's input with the defaults, a land with two realms laid on it (until the generator's own
 * realms are wired in), and a digest of a scene. Not imported by anything that ships.
 */
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import type { LandSceneInput } from "@/mapwright/lib/ink/land/landTypes";
import type { InkScene } from "@/mapwright/lib/ink/types";
import { chamfer } from "@/mapwright/lib/land/grid";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { DEFAULT_MOOD, type LandInkOptions } from "@/mapwright/public/ink";
import { LAND_SHEET, type LandModel } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

export const LAND_SIZE = { width: 1600, height: 1131 };
export const WHOLE_LAND = { cx: 0, cy: 0, width: LAND_SHEET.x1 - LAND_SHEET.x0 };

export const landOptions = (over: Partial<LandInkOptions> = {}): LandInkOptions => ({
  hand: "surveyor",
  paint: "watercolour",
  mood: DEFAULT_MOOD,
  culture: "human",
  zoning: "edges",
  decline: "none",
  units: "feet",
  labels: true,
  furniture: true,
  pins: [],
  title: {},
  ...over,
});

/** The land of the default recipe, made once per test file. */
export function testLand(): LandModel {
  return landOf(rolledLand());
}

export const landInput = (over: Partial<LandSceneInput> = {}): LandSceneInput => ({
  model: testLand(),
  growth: 1,
  view: WHOLE_LAND,
  size: LAND_SIZE,
  seed: 7,
  options: landOptions(),
  measure: fakeMeasurer,
  ...over,
});

/**
 * A copy of `model` whose land west of the middle belongs to realm 0 (founded at .2) and east of it to realm 1 (at
 * .5), with the border between them (at .5), and `edge` counting cells to the nearest shore or border as the
 * generator's own will.
 */
export function withRealms(model: LandModel): LandModel {
  const { grid } = model;
  const realm = new Int8Array(grid.cols * grid.rows).fill(-1);
  const side = (c: number): number => ((grid.ix0 + c) * grid.step < 0 ? 0 : 1);
  const sources = new Float32Array(grid.cols * grid.rows).fill(1e6);
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const i = r * grid.cols + c;
      if (grid.height[i] <= 0) {
        sources[i] = 0;
        continue;
      }
      realm[i] = side(c);
      if (c + 1 < grid.cols && side(c + 1) !== side(c)) sources[i] = 0;
      if (c > 0 && side(c - 1) !== side(c)) sources[i] = 0;
    }
  }
  const edge = chamfer(sources, grid.cols, grid.rows);
  const border: Point[] = [];
  for (let r = 0; r < grid.rows; r++) {
    const c = Math.round(-grid.ix0) - 1;
    if (grid.height[r * grid.cols + c] > 0) border.push([(grid.ix0 + c) * grid.step + grid.step / 2, (grid.iy0 + r) * grid.step]);
  }
  return {
    ...model,
    grid: { ...grid, realm, edge },
    borders: [{ id: "border-0", points: border, born: 0.5, between: [0, 1] }],
    realms: [
      { id: 0, name: "West", seat: "none", born: 0.2, label: [-100_000, 0] },
      { id: 1, name: "East", seat: "none", born: 0.5, label: [100_000, 0] },
    ],
  };
}

/** One number for any value made of numbers, strings, typed arrays, arrays and plain objects: a change anywhere shows. */
export function digest(value: unknown): number {
  let h = 0x811c9dc5;
  const take = (n: number) => {
    h = Math.imul(h ^ Math.round(n * 1000), 0x01000193);
  };
  const walk = (v: unknown): void => {
    if (typeof v === "number") take(v);
    else if (typeof v === "string") for (let i = 0; i < v.length; i++) take(v.charCodeAt(i));
    else if (typeof v === "boolean") take(v ? 1 : 0);
    else if (ArrayBuffer.isView(v)) {
      const numbers = v as unknown as ArrayLike<number>;
      for (let i = 0; i < numbers.length; i++) take(numbers[i]);
    }
    else if (Array.isArray(v)) for (const item of v) walk(item);
    else if (v && typeof v === "object") {
      for (const key of Object.keys(v).sort()) {
        take(key.length);
        walk((v as Record<string, unknown>)[key]);
      }
    }
  };
  walk(value);
  return h >>> 0;
}

/** Everything a scene draws: ops, images, labels, counts. The paper's colour and a label's step are only told to the lettering plate, not drawn. */
export const sceneDigest = ({ paper: _paper, placed, ...drawn }: InkScene): number =>
  digest({ ...drawn, placed: placed.map(({ patched: _patched, small: _small, ...label }) => label) });
