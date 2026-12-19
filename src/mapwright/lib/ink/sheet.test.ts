import { describe, expect, it } from "vitest";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import type { Sheet, Weight } from "@/mapwright/lib/ink/types";
import type { Point } from "@/mapwright/public/types";

const SIZE = { width: 1600, height: 1131 };
const at = (k: number, cx = 0, cy = 0): Sheet => makeSheet({ cx, cy, width: SIZE.width / k }, SIZE, 7);

describe("makeSheet", () => {
  it("keeps the four line weights apart at every scale", () => {
    // Bug: weights worked out in metres collapse into one at city scale.
    for (const k of [0.56, 0.78, 1.24, 2.5, 3.8]) {
      const sheet = at(k);
      for (const w of [1, 2, 3] as const) {
        expect(sheet.weight(w) / sheet.weight((w - 1) as Weight)).toBeGreaterThanOrEqual(1.45);
      }
    }
    expect(at(3.8).weight(3)).toBeGreaterThan(at(0.78).weight(3));
  });

  it("wobbles a spot the same way under any view", () => {
    // Bug: jitter keyed by sheet position or by order, so houses swim as the town grows and the view widens.
    const points: Point[] = [
      [12.5, -30],
      [40, 8],
    ];
    const strays = (sheet: Sheet, pts: Point[]) => {
      const ring = sheet.ring(pts, 1);
      return pts.map(([x, y], i) => [ring[2 * i] - sheet.x(x), ring[2 * i + 1] - sheet.y(y)]);
    };
    const near = strays(at(3), points);
    const far = strays(at(0.8, 55, -20), [points[1], points[0]]).reverse();
    near.forEach(([dx, dy], i) => {
      expect(far[i][0]).toBeCloseTo(dx, 3);
      expect(far[i][1]).toBeCloseTo(dy, 3);
    });
    expect(Math.abs(near[0][0] - near[1][0])).toBeGreaterThan(0.01);
  });

  it("puts the view's centre mid-sheet and culls by the sheet's own shape", () => {
    // Bug: the view taken as square, so things off the top or bottom are kept or things on screen dropped.
    const sheet = at(2, 100, 50);
    expect([sheet.x(100), sheet.y(50)]).toEqual([800, 565.5]);
    expect(sheet.visible(100 + 400, 50, 0)).toBe(true);
    expect(sheet.visible(100, 50 + 290, 0)).toBe(false);
    expect(sheet.visible(100, 50 + 290, 10)).toBe(true);
    expect(sheet.visible(100 - 411, 50, 10)).toBe(false);
  });
});
