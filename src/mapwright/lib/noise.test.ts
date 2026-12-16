import { describe, expect, it } from "vitest";

import { rand01, stage } from "@/mapwright/lib/hash";
import { stepOf } from "@/mapwright/lib/lattice";
import { fbm, fbmResidual, octave, type FbmSpec } from "@/mapwright/lib/noise";

const ST = stage("noise-test");
const SPEC: FbmSpec = { top: 8, bottom: 0, gain: 0.5 };

/** Scattered points, none on a node of any octave used here. */
const offNode = Array.from({ length: 500 }, (_, i): [number, number] => [
  (rand01(1, ST, i, 0) - 0.5) * 4000,
  (rand01(1, ST, i, 1) - 0.5) * 4000,
]);

describe("octave", () => {
  it.each([-3, 0, 5])("adds exactly nothing on the coarser level's nodes at j=%i, so refining moves nothing", (j) => {
    const coarser = stepOf(j + 1);
    for (let ix = -4; ix <= 4; ix++) {
      for (let iy = -4; iy <= 4; iy++) {
        // + 0 turns -0 into 0, which toBe tells apart.
        expect(octave(7, ST, ix * coarser, iy * coarser, j) + 0).toBe(0);
      }
    }
  });

  it("gives the nodes new at its level a value of their own, by seed", () => {
    // Bug: an octave that is zero on its own lattice, so a level's nodes only repeat the coarser ones.
    const at = (seed: number) => Array.from({ length: 20 }, (_, i) => octave(seed, ST, (2 * i + 1) * 16, i * 16, 4));
    expect(at(1).every((v) => v !== 0)).toBe(true);
    expect(at(1)).not.toEqual(at(2));
  });

  it.each([-48, -16, 0, 16, 48])("has no seam at the cell border %i (truncating instead of flooring)", (border) => {
    for (let i = 0; i < 20; i++) {
      const other = -37.3 + i * 3.7;
      const acrossX = octave(3, ST, border - 5e-7, other, 4) - octave(3, ST, border + 5e-7, other, 4);
      const acrossY = octave(3, ST, other, border - 5e-7, 4) - octave(3, ST, other, border + 5e-7, 4);
      expect(Math.abs(acrossX)).toBeLessThan(1e-4);
      expect(Math.abs(acrossY)).toBeLessThan(1e-4);
    }
  });
});

describe("fbm", () => {
  it("is not the same on the top lattice for every seed and node (a flat grid across the whole sheet)", () => {
    // The sheet centre and every 2^top metres from it: all zero before, so the height there was the bias.
    const nodes = (seed: number) =>
      [
        [0, 0],
        [256, 0],
        [0, -256],
        [-256, 256],
        [512, 512],
      ].map(([x, y]) => fbm(seed, ST, x, y, SPEC, SPEC.top));
    expect(new Set(nodes(1)).size).toBe(5);
    expect(nodes(1)).not.toEqual(nodes(2));
    expect(nodes(999)[0]).not.toBe(0);
  });

  it.each([1, 3, 6, 8, 10])("keeps the value at a level-%i node when finer detail is added", (k) => {
    const step = stepOf(k);
    for (const [ix, iy] of [
      [1, 1],
      [-3, 5],
      [7, -9],
      [-11, -13],
    ]) {
      const at = (lod: number) => fbm(11, ST, ix * step, iy * step, SPEC, lod);
      const coarse = at(k);
      expect(at(k - 1)).toBe(coarse);
      expect(at(SPEC.bottom - 1)).toBe(coarse);
    }
  });

  it("stays within fbmResidual of the full detail, which finer lods do add", () => {
    const full = SPEC.bottom;
    for (const lod of [1, 2, 4, 7]) {
      const bound = fbmResidual(SPEC, lod);
      let largest = 0;
      for (const [x, y] of offNode) {
        const gap = Math.abs(fbm(5, ST, x, y, SPEC, lod) - fbm(5, ST, x, y, SPEC, full));
        largest = Math.max(largest, gap);
        expect(gap).toBeLessThanOrEqual(bound);
      }
      expect(largest).toBeGreaterThan(0);
    }
  });

  it("stops at the spec's bottom octave however fine the lod", () => {
    const [x, y] = offNode[0];
    expect(fbm(5, ST, x, y, SPEC, -20)).toBe(fbm(5, ST, x, y, SPEC, SPEC.bottom));
  });

  it("weights each finer octave by gain, without normalising", () => {
    const spec: FbmSpec = { top: 5, bottom: 3, gain: 0.25 };
    const [x, y] = offNode[1];
    const expected = octave(9, ST, x, y, 5, true) + 0.25 * octave(9, ST, x, y, 4) + 0.0625 * octave(9, ST, x, y, 3);
    expect(fbm(9, ST, x, y, spec, 0)).toBeCloseTo(expected, 12);
  });
});

describe("fbmResidual", () => {
  // Octaves j = 5, 4, 3 weigh 1, 0.5, 0.25; only those finer than the lod are missing, and never the top one.
  it.each([
    [3, 0],
    [4, 0.25],
    [5, 0.75],
    [8, 0.75],
  ])("at lod %i counts the omitted octaves only (%f of amplitude)", (lod, amplitude) => {
    expect(fbmResidual({ top: 5, bottom: 3, gain: 0.5 }, lod)).toBeCloseTo(1.2072 * amplitude, 12);
  });
});
