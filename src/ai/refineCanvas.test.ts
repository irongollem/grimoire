import { describe, expect, it } from "vitest";
// prepareRefine and cropToPicture paint on a canvas, which the test DOM does not have, so only the pure part is
// tested here; their geometry is refineLayout's, tested in aiPicture.test.ts. The output was checked in a real
// browser (8 Dec 2026).
import { hasPaintedArea } from "./refineCanvas";

function layer(alphas: number[]) {
  const data = new Uint8ClampedArray(alphas.length * 4);
  alphas.forEach((a, i) => (data[i * 4 + 3] = a));
  return { brush: { data, width: alphas.length, height: 1 } };
}

describe("hasPaintedArea", () => {
  it("is false for a selection whose pixels are all unpainted, so no mask is sent and the whole picture may change", () => {
    expect(hasPaintedArea(layer([0, 0, 0]))).toBe(false);
  });
  it("is true when one pixel has alpha, read from the alpha channel and not from colour", () => {
    expect(hasPaintedArea(layer([0, 0, 9]))).toBe(true);
    const colourOnly = layer([0, 0]);
    colourOnly.brush.data[0] = 255;
    expect(hasPaintedArea(colourOnly)).toBe(false);
  });
  it("is false when there is no selection at all", () => {
    expect(hasPaintedArea(null)).toBe(false);
  });
});
