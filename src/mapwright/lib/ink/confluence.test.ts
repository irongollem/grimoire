import { describe, expect, it } from "vitest";
import { coveredBy, uncovered } from "@/mapwright/lib/ink/confluence";
import { resample } from "@/mapwright/lib/polyline";
import { washWater } from "@/mapwright/lib/ink/inkWater";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import type { DrawInput, WashStroke } from "@/mapwright/lib/ink/types";
import type { WaterBody } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const river = (id: string, points: Point[], half: number): WaterBody => ({
  id, kind: "river", source: "site", banks: [], area: [], course: { points, halfWidth: points.map(() => half) },
});
// A river running east, and one coming down from the north that ends on its middle line.
const main = river("main", [[-500, 0], [500, 0]], 40);
const tributary = river("trib", [[0, -500], [0, 0]], 40);
const water = [main, tributary];

describe("where one river runs into another", () => {
  it("leaves off the tributary's shore inside the river, round end and all", () => {
    // Bug: the tributary's banks and round end drawn across the river it joins.
    const covered = coveredBy(water, tributary);
    expect(covered([40, -20])).toBe(true);
    // The very tip of the round end, on the far bank.
    expect(covered([0, 40.2])).toBe(true);
    expect(covered([40, -100])).toBe(false);
  });

  it("opens the river's near bank at the mouth and keeps its far bank", () => {
    // Bug: a bank ruled across the mouth, or the far bank broken where the tributary's end only touches it.
    const covered = coveredBy(water, main);
    expect(covered([0, -40])).toBe(true);
    expect(covered([0, 40])).toBe(false);
    expect(covered([200, -40])).toBe(false);
  });

  it("runs the receiving river's waterlines on through the mouth", () => {
    // Bug: a gap in the river's own dashed lines where the tributary's end reaches into it.
    expect(coveredBy(water, main, "marks")([0, -20])).toBe(false);
    expect(coveredBy(water, tributary, "marks")([0, -20])).toBe(true);
  });

  it("pools no pigment along a shore that lies in the other river", () => {
    // Bug: the wash's darker rim drawing the round end inside the river, though no bank line does.
    const banked = (body: WaterBody, x0: number, y0: number, x1: number, y1: number): WaterBody => ({
      ...body,
      // A real shore has a point every few metres.
      area: [resample([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]], 10)],
    });
    const town = { water: [banked(main, -500, -40, 500, 40), banked(tributary, -40, -500, 40, 40)], bounds: { x0: -500, y0: -500, x1: 500, y1: 500 } };
    const strokes: WashStroke[] = [];
    const sheet = makeSheet({ cx: 0, cy: 0, width: 1200 }, { width: 1200, height: 1200 }, 1);
    washWater({ town, sheet, brush: { wash: (_: unknown, stroke: WashStroke) => strokes.push(stroke) } } as unknown as DrawInput);
    const rim = strokes.find((stroke) => stroke.id === "water:trib")!.rimAlong!;
    // The tributary's two corners past the river's near bank are its end: no rim there.
    const inRiver = Array.from({ length: rim.points.length / 2 }, (_, i) => rim.points[2 * i + 1]).filter((y) => y > sheet.y(-39));
    expect(rim.points.length).toBeGreaterThan(0);
    expect(inRiver).toEqual([]);
  });

  it("keeps a closed shore whole across the point its ring starts at", () => {
    // Bug: a shore broken where the ring happens to begin, leaving a pen's flick on a plain stretch of bank.
    const ring: Point[] = [[0, 0], [1, 0], [2, 0], [2, 1], [0, 1], [0, 0]];
    expect(uncovered([ring], ([x, y]) => x === 2 && y === 0)).toEqual([[[2, 1], [0, 1], [0, 0], [1, 0]]]);
  });

  it("cuts a line into the stretches nothing covers, dropping single points", () => {
    // Bug: the two sides of a mouth joined by a stroke straight across it.
    const line: Point[] = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0]];
    expect(uncovered([line], ([x]) => x === 2 || x === 5)).toEqual([[[0, 0], [1, 0]], [[3, 0], [4, 0]]]);
  });
});
