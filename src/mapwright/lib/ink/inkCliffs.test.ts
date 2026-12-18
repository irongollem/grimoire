import { moodSpec } from "@/mapwright/lib/ink/moods";
import { describe, expect, it } from "vitest";
import { createBrush } from "@/mapwright/lib/ink/brush";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { inkCliffStairs, inkCliffs } from "@/mapwright/lib/ink/inkCliffs";
import { inkGround } from "@/mapwright/lib/ink/inkGround";
import { createOpList, spyPen, subpathsOf } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { DrawInput } from "@/mapwright/lib/ink/types";
import { cliffEdges } from "@/mapwright/lib/strokes";
import { townAt } from "@/mapwright/lib/town/view";
import { HANDS, type Hand, DEFAULT_MOOD } from "@/mapwright/public/ink";
import type { TownModel } from "@/mapwright/public/town";
import type { Point, View } from "@/mapwright/public/types";

const SIZE = { width: 1600, height: 1131 };

/** A cliff along these points; high ground on the left of travel, so west to east drops to the south. */
const cliff = (...path: Point[]) => cliffEdges([{ id: "c", kind: "cliff", radius: 60, paths: [path] }]);
const EAST = cliff([-90, 40], [90, 40]);

/** The test town with its ground under water wherever `wet` says. */
function flooded(wet: (x: number, y: number) => boolean): TownModel {
  const town = testTown();
  const { x0, y0, step, cols, rows } = town.ground.height;
  town.ground.height.values = Array.from({ length: cols * rows }, (_, i) =>
    wet(x0 + (i % cols) * step, y0 + Math.floor(i / cols) * step) ? -5 : 5,
  );
  return town;
}

interface Options {
  hand?: Hand;
  cliffs?: DrawInput["cliffs"];
  model?: TownModel;
  view?: View;
  t?: number;
}

function inputFor({ hand = "surveyor", cliffs = EAST, model = testTown(), view = TEST_VIEW, t = 1 }: Options = {}) {
  const spec = HAND_SPECS[hand];
  const sheet = makeSheet(view, SIZE, TEST_SEED);
  const pen = spyPen();
  const brush = createBrush(PAINT_SPECS.flat, moodSpec(DEFAULT_MOOD, spec), sheet);
  const input: DrawInput = { town: townAt(model, t), t, sheet, hand: spec, mood: moodSpec(DEFAULT_MOOD, spec), culture: "human", decline: "none", pen, brush, furniture: proceduralFurniture, cliffs };
  return { input, pen, sheet, brush };
}

function drawn(options: Options = {}) {
  const made = inputFor(options);
  const list = createOpList();
  inkCliffs(made.input, list);
  made.brush.flush(list);
  const lines = made.pen.calls.filter((c) => c.stroke.id.includes(":crest:") || c.stroke.id.includes(":foot:"));
  const ticks = made.pen.calls.filter((c) => c.stroke.id.includes(":tick:"));
  const washes = list.layers.wash.flatMap((op) => (op.t === "fill" ? subpathsOf(op.shape) : []));
  return { ...made, list, lines, ticks, washes };
}

function stairs(options: Options = {}) {
  const made = inputFor(options);
  inkCliffStairs(made.input, createOpList());
  return { ...made, treads: made.pen.calls };
}

const length = ([x0, y0, x1, y1]: number[]) => Math.hypot(x1 - x0, y1 - y0);
const xsOf = (points: ArrayLike<number>) => Array.from(points).filter((_, i) => i % 2 === 0);

describe("inkCliffs", () => {
  it.each(HANDS)("%s: draws a crest, and hachures that run down the low side only", (hand) => {
    const { lines, ticks, washes, sheet } = drawn({ hand });
    const crest = sheet.y(40);
    expect(lines.some((c) => c.stroke.id.includes(":crest:"))).toBe(true);
    expect(ticks.length).toBeGreaterThan(20);
    for (const { pts } of ticks) {
      expect(Math.abs(pts[1] - crest)).toBeLessThan(0.1);
      expect(pts[3]).toBeGreaterThan(pts[1] + 1);
    }
    for (const path of washes) for (let i = 1; i < path.length; i += 2) expect(path[i]).toBeGreaterThan(crest - 0.1);
    expect(washes.length).toBeGreaterThan(0);
  });

  it("turns the hachures over when the cliff is drawn the other way", () => {
    const { ticks } = drawn({ cliffs: cliff([90, 40], [-90, 40]) });
    for (const { pts } of ticks) expect(pts[3]).toBeLessThan(pts[1] - 1);
  });

  it("alternates long and short hachures, and lets them die away at the cliff's ends", () => {
    const { ticks } = drawn();
    const middle = Math.floor(ticks.length / 4) * 2;
    expect(length(ticks[middle + 1].pts)).toBeLessThan(0.7 * length(ticks[middle].pts));
    expect(length(ticks[0].pts)).toBeLessThan(0.6 * length(ticks[middle].pts));
  });

  it("thins the hachures to every second one from far off", () => {
    const at = (width: number) => {
      const { ticks } = drawn({ view: { cx: 0, cy: 0, width } });
      return ticks[1].pts[0] - ticks[0].pts[0];
    };
    // 1600 units: k is 1 at 1600 m and 0.5 at 3200 m.
    expect(at(1600)).toBeCloseTo(5, 1);
    expect(at(3200)).toBeCloseTo(10, 1);
  });

  it("draws no crest, hachure or face over water", () => {
    // Zero height falls between the samples at -40 and 0.
    const { lines, ticks, washes, sheet } = drawn({ hand: "monk", model: flooded((x) => x < 0) });
    const shore = sheet.x(-40);
    expect(ticks.length).toBeGreaterThan(5);
    for (const { pts } of [...lines, ...ticks]) expect(Math.min(...xsOf(pts))).toBeGreaterThan(shore);
    for (const path of washes) expect(Math.min(...xsOf(path))).toBeGreaterThan(shore);
  });

  it("draws a crest on a shore without hachures or face running into the water", () => {
    // Dry at y = 20, wet from y = 60: the shore is at 40, and this crest stands just above it.
    const { lines, ticks, washes, sheet } = drawn({ cliffs: cliff([-90, 36], [90, 36]), model: flooded((_, y) => y >= 60), hand: "monk" });
    expect(lines.filter((c) => c.stroke.id.includes(":crest:")).length).toBeGreaterThan(0);
    const shore = sheet.y(40) + 0.1;
    for (const points of [...lines.map((c) => c.pts), ...ticks.map((c) => c.pts), ...washes.map((path) => Array.from(path))]) {
      for (let i = 1; i < points.length; i += 2) expect(points[i]).toBeLessThanOrEqual(shore);
    }
  });

  it("draws nothing for a crest that stands in the water, though the ground below it is dry", () => {
    // Zero height at y = 40; the crest is in the water and its face would reach the land.
    const { lines, ticks, washes } = drawn({ cliffs: cliff([-90, 36], [90, 36]), model: flooded((_, y) => y <= 20), hand: "monk" });
    expect({ lines, ticks, washes }).toEqual({ lines: [], ticks: [], washes: [] });
  });

  it("draws nothing on the river as drawn, where the height grid reads dry", () => {
    // The test town's river runs west to east about y = 95, 14 m wide; this cliff crosses it southward.
    const { lines, ticks, washes, sheet } = drawn({ cliffs: cliff([50, 40], [50, 150]), hand: "monk" });
    expect(ticks.length).toBeGreaterThan(5);
    const [north, south] = [sheet.y(94), sheet.y(105)];
    for (const points of [...lines.map((c) => c.pts), ...ticks.map((c) => c.pts), ...washes.map((path) => Array.from(path))]) {
      for (let i = 1; i < points.length; i += 2) expect(points[i] > north && points[i] < south).toBe(false);
    }
  });

  it("leaves the map's ops as they were when no cliff is in view", () => {
    const whole = (cliffs: DrawInput["cliffs"]) => {
      const made = inputFor();
      const input = { ...made.input, cliffs };
      const list = createOpList();
      inkGround(input, list);
      return { list: list.layers, calls: made.pen.calls, flushes: made.pen.flushes.length };
    };
    const without = whole(undefined);
    expect(whole(cliff([4000, 4000], [4200, 4000]))).toMatchObject({ list: without.list, calls: without.calls });
    expect(whole([])).toEqual(without);
  });

  it("takes the model's slope hachures off a cliff's face, and leaves those elsewhere", () => {
    const model = testTown();
    // Two hundred marks on the face and two hundred north of the crest; a share of each is drawn.
    model.outskirts.relief = Array.from({ length: 200 }, (_, i) => -80 + i * 0.8).flatMap((x) => [x, 48, x, 60, x, 20, x, 8]);
    const heads = (cliffs: DrawInput["cliffs"]) => {
      const { input, pen, sheet } = inputFor({ model, cliffs, t: 0.1 });
      inkGround(input, createOpList());
      const marks = pen.calls.filter((c) => c.stroke.id.startsWith("relief:"));
      const near = (y: number) => marks.filter((c) => Math.abs(c.pts[1] - sheet.y(y)) < 2).length;
      return { face: near(48), above: near(20) };
    };
    const bare = heads([]);
    expect(bare.face).toBeGreaterThan(20);
    const cut = heads(EAST);
    expect(cut.above).toBe(bare.above);
    // Only the marks past the cliff's two ends could stay, and there are none.
    expect(cut.face).toBe(0);
  });
});

describe("inkCliffStairs", () => {
  // Mill Lane runs north to south along x = 0: a trail from the start, a lane from t = 0.2.
  it.each(HANDS)("%s: lays four to six treads across a road that meets the crest, down the low side", (hand) => {
    const { treads, sheet } = stairs({ hand });
    expect(treads.length).toBeGreaterThanOrEqual(4);
    expect(treads.length).toBeLessThanOrEqual(6);
    for (const { pts } of treads) {
      expect(pts[1]).toBeCloseTo(pts[3], 1);
      expect(pts[1]).toBeGreaterThan(sheet.y(40));
      expect(Math.min(pts[0], pts[2])).toBeLessThan(sheet.x(0));
      expect(Math.max(pts[0], pts[2])).toBeGreaterThan(sheet.x(0));
    }
  });

  it("runs the flight the other way when the high ground is to the south", () => {
    const { treads, sheet } = stairs({ cliffs: cliff([90, 40], [-90, 40]) });
    for (const { pts } of treads) expect(pts[1]).toBeLessThan(sheet.y(40));
  });

  it("lays none before the road stands, and none where no road crosses", () => {
    const model = testTown();
    for (const born of model.roads[1].since) born.fill(0.5);
    expect(stairs({ model, t: 0.3 }).treads).toEqual([]);
    expect(stairs({ model, t: 0.6 }).treads.length).toBeGreaterThan(0);
    expect(stairs({ cliffs: cliff([20, 40], [90, 40]) }).treads).toEqual([]);
  });

  it("lays none under water", () => {
    expect(stairs({ model: flooded(() => true) }).treads).toEqual([]);
  });

  it("is drawn by the ground after the roads, so the erased road does not take the treads away", () => {
    const { input, pen } = inputFor();
    inkGround(input, createOpList());
    const stair = pen.calls.findIndex((c) => c.stroke.id.startsWith("stair:"));
    const trailFlush = pen.flushes.find((f) => f.after > stair);
    expect(stair).toBeGreaterThan(pen.calls.findIndex((c) => c.stroke.id.startsWith("trail:")));
    expect(stair).toBeGreaterThan(pen.calls.findIndex((c) => c.stroke.id.startsWith("retouch:")));
    expect(trailFlush?.layer).toBe("ink");
  });
});
