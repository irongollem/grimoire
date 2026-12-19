import { outOfLakes } from "@/mapwright/lib/ink/land/landLakes";
import { describe, expect, it } from "vitest";
import { scaleFor } from "@/mapwright/lib/ink/furniture";
import { BROOK_FULL_AT, BROOK_NONE_AT, riverOps, riverWidth, visibleRuns } from "@/mapwright/lib/ink/land/landLines";
import { buildLandScene } from "@/mapwright/lib/ink/land/landScene";
import { digest, landInput, landOptions, testLand } from "@/mapwright/lib/ink/land/landSceneKit";
import { createOpList, subpathsOf } from "@/mapwright/lib/ink/opList";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { createPen } from "@/mapwright/lib/ink/pen";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import { fontsFor } from "@/mapwright/lib/ink/fonts";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { nullBrush } from "@/mapwright/lib/ink/brush";
import { RIVER_FLOW } from "@/mapwright/lib/land/rivers";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import type { LandRiver } from "@/mapwright/public/land";

const model = testLand();
const brookCount = model.rivers.filter((river) => river.brook).length;

/** The ink the river fill lays at a view this wide, centred on the middle of the sheet. */
function riverInk(width: number, rivers: LandRiver[] = model.rivers): number {
  const view = { cx: 0, cy: 0, width };
  const sheet = makeSheet(view, { width: 1600, height: 1131 }, 7);
  const hand = HAND_SPECS.surveyor;
  const options = landOptions();
  const draw: LandDraw = {
    model: { ...model, rivers },
    grid: model.grid,
    coast: model.coast,
    shoals: model.shoals,
    growth: 1,
    view,
    sheet,
    hand,
    mood: moodSpec(DEFAULT_MOOD, hand),
    paint: PAINT_SPECS.watercolour,
    options,
    fonts: fontsFor("surveyor", "human"),
    measure: fakeMeasurer,
    pen: createPen(hand, sheet),
    brush: nullBrush,
  };
  const list = createOpList();
  riverOps(draw, list);
  // The area the fill covers, by the shoelace over each ribbon: what a reader would call the ink of the water.
  return list.layers.ink.reduce((sum, op) => {
    if (op.t !== "fill") return sum;
    return sum + subpathsOf(op.shape).reduce((area, path) => {
      let a = 0;
      for (let i = 0; i < path.length; i += 2) {
        const j = (i + 2) % path.length;
        a += path[i] * path[j + 1] - path[j] * path[i + 1];
      }
      return area + Math.abs(a) / 2;
    }, 0);
  }, 0);
}

describe("the land's rivers and brooks", () => {
  const onlyBrooks = model.rivers.filter((river) => river.brook);

  it("has brooks to test", () => {
    // Bug: a test that passes because the land has no brook at all.
    expect(brookCount).toBeGreaterThan(5);
  });

  it("draws no brook when the view is wide and brooks when it is narrow", () => {
    // Bug: brooks drawn at the whole-land view, which turns a continent into a net of threads.
    expect(riverInk(640_000, onlyBrooks)).toBe(0);
    expect(riverInk(BROOK_NONE_AT, onlyBrooks)).toBe(0);
    expect(riverInk(BROOK_FULL_AT / 2, onlyBrooks)).toBeGreaterThan(0);
  });

  it("brings brooks in with no pop: a brook's width only grows as the view narrows, in small steps", () => {
    // Bug: a threshold written as an if, so a brook appears at full width between two zoom steps.
    let last = 0;
    let biggestStep = 0;
    for (let width = BROOK_NONE_AT + 20_000; width >= BROOK_FULL_AT - 20_000; width -= 2_000) {
      const here = riverWidth(RIVER_FLOW, true, width);
      expect(here).toBeGreaterThanOrEqual(last);
      biggestStep = Math.max(biggestStep, here - last);
      last = here;
    }
    expect(last).toBeGreaterThan(0.8);
    expect(biggestStep).toBeLessThan(last * 0.08);
  });

  it("draws a river wider the more it carries, and the same river at no brook's discount", () => {
    // Bug: a flat river width, so the mouth is as thin as the spring.
    expect(riverWidth(RIVER_FLOW * 100, false, 640_000)).toBeGreaterThan(riverWidth(RIVER_FLOW, false, 640_000) * 2);
    expect(riverWidth(RIVER_FLOW, false, 640_000)).toBeGreaterThan(0);
    // Bug: a river that vanishes with its brooks when the view widens.
    expect(riverWidth(RIVER_FLOW, false, 900_000)).toBeGreaterThan(0.5);
    // A river swells a little as the view closes in, so it keeps its weight beside the nearer things.
    expect(riverWidth(RIVER_FLOW, false, 40_000)).toBeGreaterThan(riverWidth(RIVER_FLOW, false, 640_000));
  });
});

describe("visibleRuns", () => {
  const sheet = makeSheet({ cx: 0, cy: 0, width: 100_000 }, { width: 1600, height: 1131 }, 1);
  const line = (xs: number[]): [number, number][] => xs.map((x) => [x, 0]);

  it("keeps a line that stays in view whole", () => {
    // Bug: a cull that cuts or splits a line that is wholly visible.
    expect(visibleRuns(line([-10_000, 0, 10_000]), sheet)).toEqual([line([-10_000, 0, 10_000])]);
  });

  it("cuts a line to the runs in view, with a point of the rest either side", () => {
    // Bug: a line cut at the last visible vertex, which draws the stroke short of the sheet's edge.
    const runs = visibleRuns(line([-900_000, -800_000, -10_000, 0, 10_000, 800_000, 900_000]), sheet);
    expect(runs).toEqual([line([-800_000, -10_000, 0, 10_000, 800_000])]);
  });

  it("splits a line that leaves the view and comes back, and drops one that never shows", () => {
    // Bug: a line drawn straight across the sheet between two visible ends.
    expect(visibleRuns(line([0, 900_000, 1_800_000, 900_000, 0]), sheet)).toHaveLength(2);
    expect(visibleRuns(line([900_000, 1_000_000, 1_100_000]), sheet)).toEqual([]);
  });
});

describe("a land's scale bar", () => {
  it("picks a round length that fits a 640 km sheet", () => {
    // Bug: the town's table, which tops out at 25,000 feet and draws no bar, or a 10 km bar 25 units long.
    const k = 1600 / 640_000;
    expect(scaleFor(k, "kilometres")).toMatchObject({ value: 100 });
    expect(scaleFor(k, "miles")).toMatchObject({ value: 100 });
    const bar = scaleFor(k, "kilometres");
    expect(bar?.length).toBeGreaterThan(200);
    expect(bar?.length).toBeLessThan(430);
    // Zoomed to a 40 km window the bar follows.
    expect(scaleFor(1600 / 40_000, "kilometres")).toMatchObject({ value: 10 });
  });
});

describe("the coast on a finer window", () => {
  it("is the base land's, and the model is left alone", async () => {
    // Bug: a zoomed view that cuts a new coast from the window's own nodes (the shore moves under the rivers and
    // roads the base drew), or one that writes the window's lines back into the model.
    const { landGround } = await import("@/mapwright/lib/land/ground");
    const { groundOf } = await import("@/mapwright/lib/land/grid");
    const { rolledLand } = await import("@/mapwright/lib/land/landKit");
    const { landDrawOf } = await import("@/mapwright/lib/ink/land/landScene");
    const before = digest(model);
    // A window on a stretch of the coast.
    const longest = model.coast.reduce((best, line) => (line.length > best.length ? line : best), model.coast[0]);
    const [x, y] = longest[Math.floor(longest.length / 2)];
    const rect = { x0: x - 30_000, y0: y - 22_000, x1: x + 30_000, y1: y + 22_000 };
    const window = groundOf(landGround(rolledLand()), rect, 8);
    const view = { cx: x, cy: y, width: 60_000 };
    const fine = landDrawOf(landInput({ view, detail: { grid: window } }));
    expect(fine.grid).toBe(window);
    expect(fine.coast).toEqual(outOfLakes(model.coast, model.lakes));
    expect(fine.shoals).toEqual(model.shoals.map((lines) => outOfLakes(lines, model.lakes)));
    expect(digest(model)).toBe(before);
    // A window that does not hold the view is left unused.
    const small = groundOf(landGround(rolledLand()), { x0: x - 1000, y0: y - 1000, x1: x + 1000, y1: y + 1000 }, 8);
    const wide = buildLandScene(landInput({ view }));
    const ignored = buildLandScene(landInput({ view, detail: { grid: small } }));
    expect(digest(ignored.layers.ink)).toBe(digest(wide.layers.ink));
  });
});
