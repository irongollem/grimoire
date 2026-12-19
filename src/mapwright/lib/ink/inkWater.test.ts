import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { describe, expect, it } from "vitest";
import { createBrush } from "@/mapwright/lib/ink/brush";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { inkWater, washWater, waterArea } from "@/mapwright/lib/ink/inkWater";
import { createOpList, spyPen, subpathsOf, type PenCall } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { DrawInput } from "@/mapwright/lib/ink/types";
import { townAt } from "@/mapwright/lib/town/view";
import type { TownModel, WaterBody } from "@/mapwright/public/town";
import type { Hand } from "@/mapwright/public/ink";
import type { Point } from "@/mapwright/public/types";

const SIZE = { width: 1600, height: 1131 };

function square(x0: number, y0: number, x1: number, y1: number): Point[] {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ];
}

function withWater(body: Partial<WaterBody>): TownModel {
  const model = testTown();
  model.water = [{ id: "w", kind: "lake", source: "seed", course: null, banks: [], area: [], ...body }];
  return model;
}

function draw(model: TownModel, hand: Hand = "surveyor", draft = false) {
  const spec = HAND_SPECS[hand];
  const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
  const pen = spyPen();
  const brush = createBrush(PAINT_SPECS.flat, moodSpec(DEFAULT_MOOD, spec), sheet);
  const base: DrawInput = { town: townAt(model, 1), t: 1, sheet, hand: spec, mood: moodSpec(DEFAULT_MOOD, spec), culture: "human", decline: "none", pen, brush, furniture: proceduralFurniture };
  const input = draft ? Object.assign({}, base, { quality: "draft" }) : base;
  const list = createOpList();
  washWater(input);
  inkWater(input, list);
  brush.flush(list);
  return { calls: pen.calls, wash: list.layers.wash, sheet };
}

const banks = (calls: PenCall[]) => calls.filter((call) => call.stroke.id.startsWith("bank:"));
/** The weight of each stretch of bank whose middle passes `where`, given in metres. */
function weightsWhere(calls: PenCall[], sheet: ReturnType<typeof makeSheet>, where: (x: number, y: number) => boolean) {
  return banks(calls).flatMap((call) => {
    const out: number[] = [];
    for (let i = 0; i + 3 < call.pts.length; i += 2) {
      const x = ((call.pts[i] + call.pts[i + 2]) / 2 - sheet.width / 2) / sheet.k;
      const y = ((call.pts[i + 1] + call.pts[i + 3]) / 2 - sheet.height / 2) / sheet.k;
      if (where(x, y)) out.push(call.stroke.weight);
    }
    return out;
  });
}

describe("shores", () => {
  it("draws the shore that faces south or east heavy and the one that faces the light fine", () => {
    // Bug: both banks one weight, the flat ribbon of the reference; or the light on the wrong side.
    const { calls, sheet } = draw(testTown());
    const north = weightsWhere(calls, sheet, (x, y) => y < 92 && Math.abs(x) < 180);
    const south = weightsWhere(calls, sheet, (x, y) => y > 98 && Math.abs(x) < 180);
    expect(Math.max(...south)).toBe(3);
    expect(Math.max(...north)).toBe(1);
  });

  it("judges an island's shore by where its land is, the reverse of the lake round it", () => {
    // Bug: island rings graded as if the water were inside them, so their light and shadow sides swap.
    const area = [square(-100, -100, 100, 60), square(-40, -60, 40, 0)];
    const banksOf = [area[0], area[1]];
    const { calls, sheet } = draw(withWater({ area, banks: banksOf }));
    const islandSouth = weightsWhere(calls, sheet, (x, y) => Math.abs(y) < 3 && Math.abs(x) < 30);
    const lakeSouth = weightsWhere(calls, sheet, (x, y) => Math.abs(y - 60) < 3 && Math.abs(x) < 80);
    expect(islandSouth.length).toBeGreaterThan(0);
    expect(Math.min(...lakeSouth)).toBe(3);
    expect(Math.max(...islandSouth)).toBe(1);
  });
});

describe("water wash", () => {
  it("fills the lake from its area and leaves the island out", () => {
    // Bug: filling from the banks (open for a shore the sheet cuts), or the island filled with the lake.
    const area = [square(-100, -100, 100, 60), square(-40, -60, 40, 0)];
    const { wash } = draw(withWater({ area }));
    const fill = wash.find((op) => op.t === "fill");
    if (!fill || fill.t !== "fill") throw new Error("expected the water");
    const [outer, island] = subpathsOf(fill.shape);
    const turn = (p: Float32Array) => {
      let sum = 0;
      for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length;
        sum += p[i] * p[j + 1] - p[j] * p[i + 1];
      }
      return Math.sign(sum);
    };
    expect(turn(outer)).not.toBe(turn(island));
  });

  it("draws no shore along the line where the sheet clipped a river", () => {
    // Bug: a bank stroked across the mouth of the river at the edge of the model.
    const model = testTown();
    model.bounds = { x0: -100, y0: -180, x1: 100, y1: 180 };
    model.water[0].area = [square(-100, 80, 100, 110)];
    const { calls, sheet } = draw(model);
    expect(banks(calls).length).toBeGreaterThan(0);
    const ends = weightsWhere(calls, sheet, (x) => Math.abs(Math.abs(x) - 100) < 1);
    expect(ends).toEqual([]);
  });

  it("opens an area ring without its closing repeat", () => {
    // Bug: a doubled corner, which smoothing and the winding test both read as a zero-length edge.
    expect(waterArea(withWater({ area: [square(0, 0, 10, 10)] }).water[0])[0]).toHaveLength(4);
  });
});

describe("marks on the water", () => {
  const count = (calls: PenCall[], prefix: string) => calls.filter((call) => call.stroke.id.startsWith(prefix)).length;

  it("gives the ruled hand three dashed waterlines and the quill ripples, denser by the banks", () => {
    // Bug: one hand's water on both, or ripples spread evenly so the river reads as noise.
    const ruled = draw(testTown(), "surveyor");
    const quill = draw(testTown(), "quill");
    expect(count(ruled.calls, "waterline:")).toBe(3);
    expect(ruled.calls.filter((c) => c.stroke.id.startsWith("waterline:")).every((c) => Array.isArray(c.stroke.dash))).toBe(true);
    expect(count(ruled.calls, "ripple:")).toBe(0);
    expect(count(quill.calls, "waterline:")).toBe(0);
    expect(count(quill.calls, "ripple:edge")).toBeGreaterThan(count(quill.calls, "ripple:mid") * 1.5);
  });

  it("skips ripples in draft", () => {
    // Bug: a slider drag paying for hundreds of strokes.
    expect(count(draw(testTown(), "quill", true).calls, "ripple:")).toBe(0);
  });
});

describe("water wash key", () => {
  it("keys a body's wash by the body, not by where its first ring happens to start", () => {
    // Bug: the key came from rings[0][0], which is a point the sheet's clip moves, so a pan re-tinted the lake.
    const spec = HAND_SPECS.surveyor;
    const keyFor = (area: Point[][]) => {
      const keys: number[] = [];
      const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
      const brush = { wash: (_shape: unknown, stroke: { key: number }) => void keys.push(stroke.key), flush: () => {} };
      washWater({ town: townAt(withWater({ area }), 1), t: 1, sheet, hand: spec, mood: moodSpec(DEFAULT_MOOD, spec), culture: "human", decline: "none", pen: spyPen(), brush, furniture: proceduralFurniture });
      return keys;
    };
    const ring = square(-100, -100, 100, 60);
    const before = keyFor([ring]);
    expect(before).toHaveLength(1);
    expect(keyFor([[ring[2], ring[3], ring[0], ring[1], ring[2]]])).toEqual(before);
  });
});

describe("reeds", () => {
  const area = [square(-150, -80, 150, 80)];
  const reedsOn = (body: Partial<WaterBody>, landmarks: TownModel["landmarks"] = []) => {
    const model = withWater({ area, banks: area, source: "site", ...body });
    model.landmarks = landmarks;
    return draw(model).calls.filter((call) => call.stroke.id.startsWith("reed:"));
  };

  it("grow on the lake the land hands a town and on no other water", () => {
    // Bug: a lake drawn like the sea; or reeds along every mere and every coast.
    expect(reedsOn({}).length).toBeGreaterThan(20);
    expect(reedsOn({ kind: "sea" })).toEqual([]);
    expect(reedsOn({ source: "seed" })).toEqual([]);
  });

  it("are cleared where the town has built on the shore", () => {
    // Bug: reeds standing through the quay.
    const docks = { id: "d", kind: "docks" as const, at: [0, 80] as Point, angle: 0, radius: 34, pin: null, stages: [{ born: 0, form: "quay", parts: [] }] };
    expect(reedsOn({}, [docks]).length).toBeLessThan(reedsOn({}).length);
  });
});
