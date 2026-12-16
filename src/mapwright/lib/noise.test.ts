import { describe, expect, it } from "vitest";

import { rand01, stage } from "@/mapwright/lib/hash";
import { stepOf } from "@/mapwright/lib/lattice";
import { fbm, fbmResidual, gnoise, type FbmSpec } from "@/mapwright/lib/noise";

const ST = stage("noise-test");
const SPEC: FbmSpec = { top: 8, bottom: 0, gain: 0.5 };

/** Scattered points, none on a node of any octave used here. */
const offNode = Array.from({ length: 500 }, (_, i): [number, number] => [
  (rand01(1, ST, i, 0) - 0.5) * 4000,
  (rand01(1, ST, i, 1) - 0.5) * 4000,
]);

describe("gnoise", () => {
  it.each([-3, 0, 5])("is zero on its own nodes at j=%i, so a lattice offset or warp cannot creep in", (j) => {
    const w = stepOf(j);
    for (let ix = -4; ix <= 4; ix++) {
      for (let iy = -4; iy <= 4; iy++) {
        // + 0 turns -0 into 0, which toBe tells apart.
        expect(gnoise(7, ST, ix * w, iy * w, j) + 0).toBe(0);
      }
    }
  });

  it("is not flat between nodes and follows the seed", () => {
    const a = offNode.slice(0, 50).map(([x, y]) => gnoise(1, ST, x, y, 4));
    const b = offNode.slice(0, 50).map(([x, y]) => gnoise(2, ST, x, y, 4));
    expect(a.some((v) => Math.abs(v) > 0.1)).toBe(true);
    expect(a).not.toEqual(b);
  });

  it.each([-48, -16, 0, 16, 48])("has no seam at the cell border %i (truncating instead of flooring)", (border) => {
    for (let i = 0; i < 20; i++) {
      const other = -37.3 + i * 3.7;
      const acrossX = gnoise(3, ST, border - 5e-7, other, 4) - gnoise(3, ST, border + 5e-7, other, 4);
      const acrossY = gnoise(3, ST, other, border - 5e-7, 4) - gnoise(3, ST, other, border + 5e-7, 4);
      expect(Math.abs(acrossX)).toBeLessThan(1e-4);
      expect(Math.abs(acrossY)).toBeLessThan(1e-4);
    }
  });
});

describe("fbm", () => {
  it.each([1, 3, 6])("keeps the value at a level-%i node when finer detail is added", (k) => {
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
    const full = SPEC.bottom - 1;
    for (const lod of [0, 2, 4, 7]) {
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
    expect(fbm(5, ST, x, y, SPEC, -20)).toBe(fbm(5, ST, x, y, SPEC, SPEC.bottom - 1));
  });

  it("weights each finer octave by gain, without normalising", () => {
    const spec: FbmSpec = { top: 5, bottom: 3, gain: 0.25 };
    const [x, y] = offNode[1];
    const expected = gnoise(9, ST, x, y, 5) + 0.25 * gnoise(9, ST, x, y, 4) + 0.0625 * gnoise(9, ST, x, y, 3);
    expect(fbm(9, ST, x, y, spec, 0)).toBeCloseTo(expected, 12);
  });
});

describe("fbmResidual", () => {
  // Octaves j = 5, 4, 3 weigh 1, 0.5, 0.25; only those at or below the lod are missing.
  it.each([
    [2, 0],
    [3, 0.25],
    [4, 0.75],
    [8, 1.75],
  ])("at lod %i counts the omitted octaves only (%f of amplitude)", (lod, amplitude) => {
    expect(fbmResidual({ top: 5, bottom: 3, gain: 0.5 }, lod)).toBeCloseTo(0.7072 * amplitude, 12);
  });
});
