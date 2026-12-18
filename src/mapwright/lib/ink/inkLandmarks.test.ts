import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { describe, expect, it } from "vitest";
import { createBrush } from "@/mapwright/lib/ink/brush";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { inkRoofs } from "@/mapwright/lib/ink/inkRoofs";
import { createOpList, spyPen, subpathsOf } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { PIGMENTS } from "@/mapwright/lib/ink/palette";
import { createPen } from "@/mapwright/lib/ink/pen";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, testTown } from "@/mapwright/lib/ink/testTown";
import type { Op } from "@/mapwright/lib/ink/types";
import { LANDMARK_RADIUS, landmarkStage } from "@/mapwright/lib/town/landmarkPlans";
import type { Landmark, LandmarkKind } from "@/mapwright/public/town";
import type { Hand } from "@/mapwright/public/ink";
import type { View } from "@/mapwright/public/types";

const SIZE = { width: 1600, height: 1131 };

function landmark(kind: LandmarkKind, form: string): Landmark {
  return {
    id: `${kind}-1`,
    kind,
    at: [0, 0],
    angle: 0,
    radius: LANDMARK_RADIUS[kind],
    pin: null,
    stages: [landmarkStage(kind, form, [0, 0], 0, 0.3)],
  };
}

function draw(lm: Landmark, over: { hand?: Hand; view?: View; real?: boolean } = {}) {
  const view = over.view ?? { cx: 0, cy: 0, width: 160 };
  const sheet = makeSheet(view, SIZE, TEST_SEED);
  const hand = HAND_SPECS[over.hand ?? "surveyor"];
  const spy = spyPen();
  const list = createOpList();
  const town = { ...testTown(), buildings: [], lots: [], landmarks: [lm], outskirts: { ...testTown().outskirts, trees: [] } };
  const real = over.real !== false;
  inkRoofs(
    {
      town,
      t: 1,
      sheet,
      hand,
      mood: moodSpec(DEFAULT_MOOD, hand), culture: "human", decline: "none",
      pen: real ? createPen(hand, sheet) : spy,
      brush: createBrush(PAINT_SPECS.watercolour, moodSpec(DEFAULT_MOOD, hand), sheet),
      furniture: proceduralFurniture,
    },
    list,
  );
  return { list, spy, sheet };
}

const fills = (ops: Op[]) => ops.flatMap((op) => (op.t === "fill" ? [op] : []));
const sameRgb = (a: readonly number[], b: readonly number[]) => a.every((v, i) => v === b[i]);
const pens = (lm: Landmark, id: string, over: Parameters<typeof draw>[1] = {}) =>
  draw(lm, { ...over, real: false }).spy.calls.filter((c) => c.stroke.id === id);

describe("a temple", () => {
  const temple = landmark("temple", "temple");

  it("draws nave, chancel, transept and tower each with the heavy outline no house has", () => {
    const outlines = pens(temple, "landmark");
    expect(outlines).toHaveLength(4);
    expect(outlines.every((c) => c.stroke.weight === 3)).toBe(true);
  });

  it("washes its parts in the rubric, the tower deeper than the nave", () => {
    const { list } = draw(temple);
    const red = fills(list.layers.wash).filter((op) => sameRgb(op.rgb, PIGMENTS.rubric));
    expect(red).toHaveLength(2);
    expect(red[0].alpha).not.toBeCloseTo(red[1].alpha, 2);
  });

  it("lifts each part's footprint from the ink just before drawing that part", () => {
    const { list } = draw(temple);
    const ink = list.layers.ink;
    const erases = ink.flatMap((op, i) => (op.t === "fill" && op.erase ? [i] : []));
    expect(erases).toHaveLength(4);
    expect(erases[0]).toBe(0);
    for (const [n, at] of erases.entries()) {
      const next = erases[n + 1] ?? ink.length;
      expect(ink.slice(at + 1, next).some((op) => op.t === "stroke")).toBe(true);
    }
    const first = ink[0];
    if (first.t !== "fill") throw new Error("not a fill");
    expect(subpathsOf(first.shape)).toHaveLength(1);
  });

  it("throws a longer shadow from a tower than from a nave of the same footprint", () => {
    const shadowReach = (role: string) => {
      const base = landmark("temple", "temple");
      const part = base.stages[0].parts[3];
      const only = { ...base, stages: [{ ...base.stages[0], parts: [{ ...part, role }] }] };
      const { list } = draw(only);
      const shadow = fills(list.layers.wash).find((op) => sameRgb(op.rgb, PIGMENTS.shadow));
      if (!shadow) throw new Error("no shadow");
      return Math.max(...Array.from(shadow.shape.points).filter((_, i) => i % 2 === 0));
    };
    expect(shadowReach("tower")).toBeGreaterThan(shadowReach("nave") + 1);
  });
});

describe("the small landmarks", () => {
  it("draws a well no smaller than a speck on a city sheet, and not as big as a house", () => {
    const well = landmark("well", "well");
    const { spy, sheet } = draw(well, { real: false, view: { cx: 0, cy: 0, width: 4000 } });
    const outline = spy.calls.find((c) => c.stroke.id === "landmark");
    if (!outline) throw new Error("no outline");
    const xs = outline.pts.filter((_, i) => i % 2 === 0);
    const width = Math.max(...xs) - Math.min(...xs);
    // 5.2 m across at 0.4 units a metre is 2 units, and it is drawn up to twice as big.
    expect(width).toBeGreaterThan(sheet.len(5.2) * 1.5);
    expect(width).toBeLessThanOrEqual(sheet.len(5.2) * 2.05);
  });

  it("puts four spokes in a mill wheel and a cross in a well", () => {
    expect(pens(landmark("mill", "mill"), "landmark-spoke")).toHaveLength(4);
    expect(pens(landmark("well", "well"), "landmark-spoke")).toHaveLength(2);
  });

  it("lays planks across the quay and the jetties", () => {
    expect(pens(landmark("docks", "docks"), "landmark-plank").length).toBeGreaterThan(15);
  });

  it("draws nothing for a landmark that is off the sheet", () => {
    const far = { ...landmark("temple", "temple"), at: [9000, 9000] as [number, number] };
    expect(draw(far, { real: false }).spy.calls).toHaveLength(0);
  });
});

describe("a keep", () => {
  const view = { cx: 0, cy: 0, width: 260 };

  it("is a motte of stakes and a ditch inside 52 hachures before it is a curtain wall", () => {
    const motte = landmark("keep", "motte");
    expect(pens(motte, "landmark-mound", { view })).toHaveLength(52);
    const ditch = pens(motte, "landmark:keep-1:ditch:0", { view });
    expect(ditch).toHaveLength(1);
    expect(pens(motte, "landmark:keep-1:tower", { view })).toHaveLength(0);
    const stakes = draw(motte, { view }).list.layers.ink.filter((op) => op.t === "discs");
    expect(stakes.length).toBeGreaterThan(0);
  });

  it("stands the curtain wall up as stone with a tower at every corner of its ring", () => {
    const keep = landmark("keep", "keep");
    const { list, spy } = draw(keep, { view, real: false });
    const towers = spy.calls.filter((c) => c.stroke.id.startsWith("landmark:keep-1:tower"));
    expect(towers).toHaveLength(7);
    expect(spy.calls.some((c) => c.stroke.id.includes(":ditch:"))).toBe(false);
    const heavy = list.layers.ink.filter((op) => op.t === "stroke" && !op.erase && op.width > 1.5);
    expect(heavy.length).toBeGreaterThan(0);
    // The donjon is crossed.
    expect(spy.calls.filter((c) => c.stroke.id === "landmark-cross")).toHaveLength(2);
  });
});

describe("hands", () => {
  it("draws the same parts for the quill as for the surveyor", () => {
    const parts = (hand: Hand) => pens(landmark("temple", "temple"), "landmark", { hand }).length;
    expect(parts("quill")).toBe(parts("surveyor"));
  });
});
