import { describe, expect, it } from "vitest";
import { countOf, laid, optionsOf, spied, viewAt } from "@/mapwright/lib/ink/land/landDrawKit";
import { testLand } from "@/mapwright/lib/ink/land/landSceneKit";
import { drawSettlements, placeSettlements, settlementBoxes, villageHouse } from "@/mapwright/lib/ink/land/landSettlements";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";

const model = testLand();
const draw = (over: Parameters<typeof spied>[0] = {}) => spied(over);
const run = (d: ReturnType<typeof spied>) => laid((sink) => drawSettlements(d.draw, sink));

describe("the places of a land at a year", () => {
  it("are those founded by the year, and none later", () => {
    // Bug: every settlement of the fullest land drawn at every year.
    const growth = 0.35;
    const placed = placeSettlements(draw({ growth }).draw);
    expect(placed.length).toBeGreaterThan(5);
    for (const p of placed) expect(p.s.born).toBeLessThanOrEqual(growth);
    const later = model.settlements.filter((s) => s.born > growth);
    expect(later.length).toBeGreaterThan(5);
    const ids = new Set(placed.map((p) => p.s.id));
    for (const s of later) expect(ids.has(s.id)).toBe(false);
  });

  it("begin as a village and grow a tier each fifth of a year, never back", () => {
    // Bug: a tier read from the final land, so the year slider grows nothing; or one that falls again.
    const byYear = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((growth) => new Map(placeSettlements(draw({ growth }).draw).map((p) => [p.s.id, p.tier])));
    let grew = 0;
    for (const s of model.settlements) {
      let last = -1;
      for (const tiers of byYear) {
        const tier = tiers.get(s.id);
        if (tier === undefined) continue;
        expect(tier).toBeGreaterThanOrEqual(last);
        expect(tier).toBeLessThanOrEqual(s.tier);
        if (tier > last && last >= 0) grew++;
        last = tier;
      }
    }
    expect(grew).toBeGreaterThan(10);
    const founded = model.settlements.find((s) => s.tier >= 2 && s.born > 0.1 && s.born < 0.5);
    expect(founded).toBeDefined();
    expect(placeSettlements(draw({ growth: founded?.born ?? 0 }).draw).find((p) => p.s.id === founded?.id)?.tier).toBe(0);
  });

  it("are drawn with a mark no smaller than three units, even at the whole land", () => {
    // Bug: a village that vanishes at the whole-land view.
    const d = draw({ options: optionsOf({ hand: "surveyor" }) });
    const rings = run(d).ink.filter((op) => op.t === "discs" && op.outline);
    expect(rings.length).toBeGreaterThan(0);
    for (const op of rings) if (op.t === "discs") for (let i = 2; i < op.xyr.length; i += 3) expect(op.xyr[i]).toBeGreaterThanOrEqual(3);
  });

  it("are little houses, not bare dots, in ink", () => {
    // Bug: a village drawn as a plain white disc that reads as a pin, not a place.
    const d = draw({ options: optionsOf({ hand: "monk" }) });
    const ops = run(d).ink;
    const houses = ops.filter((op) => op.t === "stroke" && op.width === 1.1);
    expect(houses.length).toBeGreaterThan(0);
    const roof = villageHouse(0, 0, 4);
    expect(Math.min(...roof.filter((_, i) => i % 2 === 1))).toBeLessThan(-3);
    expect(Math.max(...roof.filter((_, i) => i % 2 === 1))).toBeGreaterThan(2);
  });

  it("are marks for the surveyor and standing houses for the quill and the monk", () => {
    // Bug: one drawing for every hand, or houses on a surveyor's plan.
    const plan = draw({ options: optionsOf({ hand: "surveyor" }) });
    run(plan);
    expect(countOf(plan.pen, "house")).toBe(0);
    for (const hand of ["quill", "monk"] as const) {
      const d = draw({ options: optionsOf({ hand }) });
      run(d);
      expect(countOf(d.pen, "house")).toBeGreaterThan(10);
    }
  });

  it("are built the culture's way", () => {
    // Bug: a culture that changes no place on the map.
    const built = (culture: "human" | "halfling" | "dwarven", id: string) => {
      const d = draw({ options: optionsOf({ hand: "quill", culture }) });
      run(d);
      return countOf(d.pen, id);
    };
    expect(built("halfling", "burrow")).toBeGreaterThan(5);
    expect(built("halfling", "house")).toBe(0);
    expect(built("dwarven", "hall")).toBeGreaterThan(5);
    expect(built("human", "burrow") + built("human", "hall")).toBe(0);
  });

  it("show lit windows at night and none by day", () => {
    // Bug: a night sheet with every house dark, or a day sheet with lamps lit.
    const lights = (light: "day" | "night") => {
      const d = draw({ options: optionsOf({ hand: "quill", mood: { ...DEFAULT_MOOD, light } }) });
      const { window } = moodSpec({ ...DEFAULT_MOOD, light }, HAND_SPECS.quill).lit;
      return run(d).ink.filter((op) => op.t === "discs" && op.rgb[0] === window[0] && op.rgb[1] === window[1] && op.rgb[2] === window[2]).length;
    };
    expect(lights("night")).toBeGreaterThan(5);
    expect(lights("day")).toBe(0);
  });

  it("keep a box in sheet units round every symbol, pass and ruin", () => {
    // Bug: boxes in metres, or a symbol with none, so lettering lands on it.
    const d = draw({ model: { ...model, ruins: [{ x: 10_000, y: 10_000 }] } });
    const boxes = settlementBoxes(d.draw);
    for (const p of placeSettlements(d.draw)) expect(boxes.some((b) => b.x0 <= p.x && b.x1 >= p.x && b.y0 <= p.y && b.y1 >= p.y)).toBe(true);
    const ruin = { x: d.draw.sheet.x(10_000), y: d.draw.sheet.y(10_000) };
    expect(boxes.some((b) => b.x0 <= ruin.x && b.x1 >= ruin.x && b.y0 <= ruin.y && b.y1 >= ruin.y)).toBe(true);
    expect(boxes.length).toBeGreaterThan(placeSettlements(d.draw).length);
  });
});

describe("the passes and ruins of a land", () => {
  it("are drawn from the model, in every hand, and not when it names none", () => {
    // Bug: passes and ruins left to the generator's data and never drawn, or ruins invented on a land with none.
    const bare = { ...model, passes: [], ruins: [] };
    for (const hand of ["surveyor", "quill", "monk"] as const) {
      const options = optionsOf({ hand });
      const none = draw({ model: bare, options });
      run(none);
      expect(countOf(none.pen, "pass") + countOf(none.pen, "ruin")).toBe(0);
      const named = draw({ model: { ...bare, passes: [{ x: 0, y: 0 }, { x: 5_000, y: 0 }], ruins: [{ x: 20_000, y: 0 }] }, options });
      run(named);
      expect(countOf(named.pen, "pass")).toBe(2);
      expect(countOf(named.pen, "ruin")).toBe(1);
    }
  });

  it("leave out those the view does not show", () => {
    // Bug: marks drawn for a pass a thousand kilometres off the sheet.
    const far = draw({ model: { ...model, passes: [{ x: 300_000, y: 200_000 }], ruins: [] }, view: viewAt(-250_000, -150_000, 100_000) });
    run(far);
    expect(countOf(far.pen, "pass")).toBe(0);
  });
});
