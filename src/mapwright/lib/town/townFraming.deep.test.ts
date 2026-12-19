/*
 * The sheet a town is framed on (#1456): it is filled by the built and walled area, holds every landmark and the
 * DM's paint, and only widens while the population slider is dragged.
 */

import { describe, expect, it, vi } from "vitest";
import { townFor, townOnFor } from "@/mapwright/lib/town/townMemo";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { SLIDER_STEPS, soulsAtSlider } from "@/mapwright/lib/town/populationScale";
import { testGround } from "@/mapwright/lib/town/testGround";
import { PAINT_REACH, sheetFor } from "@/mapwright/lib/town/view";
import { type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const recipe = (over: Partial<TownRecipe> = {}): TownRecipe => ({
  seed: 1,
  strokes: [],
  pins: [],
  population: 50000,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
  ...over,
});

/** Every population the slider can stop at. */
const SLIDER_SOULS = [...new Set(Array.from({ length: SLIDER_STEPS + 1 }, (_, i) => soulsAtSlider(i)))];

const flat = testGround();

const onFlat = (over: Partial<TownRecipe> = {}) => townOnFor(recipe(over), flat);

/**
 * The non-farm lots born by `t` and the outermost wall standing, as one box. A house more than 80 m farther from
 * the centre than any point of the outer ring is a suburb of its own, and not part of what the sheet must hold.
 */
function built(model: TownModel, t: number) {
  const farms = new Set(model.buildings.filter((b) => b.use === "farm").map((b) => b.lot));
  const walls = model.walls.filter((w) => w.born <= t);
  const outer = Math.max(...walls.map((w) => w.ring), -1);
  const [cx, cy] = model.centre;
  const away = (p: Point) => Math.hypot(p[0] - cx, p[1] - cy);
  const outerPoints = model.walls.filter((w) => w.ring === 2).flatMap((w) => w.runs.flat());
  const most = outerPoints.length > 0 ? Math.max(...outerPoints.map(away)) + 80 : Infinity;
  const points: Point[] = [
    ...model.lots.filter((l) => l.born <= t && !farms.has(l.id) && away(l.frontage[0]) <= most).flatMap((l) => l.frontage),
    ...walls.filter((w) => w.ring === outer).flatMap((w) => w.runs.flat()),
  ];
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

describe("the sheet of a town and a city", { timeout: 60_000 }, () => {
  const cases = [
    [1, 20000],
    [5, 2200],
  ] as const;
  it.each(cases)("seed %i at %i souls is filled by what is built, and holds all of it", (seed, souls) => {
    // Bug: the sheet frames the whole outskirts, so the built city is about half the width; or it is cut so
    // tight that a wall or a street leaves the frame. A round town in a 1:1 sheet has the box at about 89% of it.
    const model = onFlat({ seed, population: souls });
    const t = bornForPopulation(souls);
    const box = built(model, t);
    for (const aspect of [1, 1.5]) {
      const view = sheetFor(model, t, aspect);
      const height = view.width / aspect;
      expect(box.x0).toBeGreaterThanOrEqual(view.cx - view.width / 2);
      expect(box.x1).toBeLessThanOrEqual(view.cx + view.width / 2);
      expect(box.y0).toBeGreaterThanOrEqual(view.cy - height / 2);
      expect(box.y1).toBeLessThanOrEqual(view.cy + height / 2);
      const share = Math.max((box.x1 - box.x0) / view.width, (box.y1 - box.y0) / height);
      expect(share).toBeGreaterThanOrEqual(0.8);
      if (aspect === 1) expect((box.x1 - box.x0) / view.width).toBeGreaterThanOrEqual(0.55);
    }
  });

  it("frames a village on its houses as before, but for easing into a house built far out", () => {
    // Bug: the tight frame reaching below 1,000 souls, or easing that widens a village for no jump to come.
    // A village on its own is 2.4 * reach + 160 wide; a later, wider stop is approached by 4% a step.
    const model = onFlat({ seed: 1, population: 600 });
    const farms = new Set(model.buildings.filter((b) => b.use === "farm").map((b) => b.lot));
    const stops = SLIDER_SOULS.filter((souls) => souls >= 150 && souls < 1000);
    const alone = stops.map((souls) => {
      let reach = 0;
      for (const lot of model.lots) {
        if (lot.born > bornForPopulation(souls) || farms.has(lot.id)) continue;
        for (const [x, y] of lot.frontage) reach = Math.max(reach, Math.hypot(x - model.centre[0], y - model.centre[1]));
      }
      return Math.max(420, 2.4 * reach + 160);
    });
    let unchanged = 0;
    stops.forEach((souls, i) => {
      if (souls > 800) return;
      const eased = Math.max(...alone.slice(i).map((width, k) => width / 1.04 ** k));
      expect(sheetFor(model, bornForPopulation(souls), 1.5).width, `${souls} souls`).toBeCloseTo(eased, 6);
      if (eased === alone[i]) unchanged++;
    });
    expect(unchanged).toBeGreaterThan(40);
  });
});

describe("the sheet while the population slider is dragged", { timeout: 60_000 }, () => {
  const towns = [
    ["flat", 5],
    ["real", 3],
  ] as const;
  it.each(towns)("%s ground, seed %i: it only widens, a few percent a stop, and never slides away", (ground, seed) => {
    // Bug: the map lurching while dragging: a ring widening the sheet by a quarter in one stop, the frame closing
    // in between 1,000 and 2,000 souls, or the centre moving further than the widening uncovers.
    const model = ground === "flat" ? onFlat({ seed }) : townFor(recipe({ seed }));
    for (const aspect of [0.6, 1, 1.5]) {
      const { x0, y0, x1, y1 } = model.bounds;
      const widest = Math.min(x1 - x0, (y1 - y0) * aspect);
      const bad: string[] = [];
      let last = sheetFor(model, bornForPopulation(SLIDER_SOULS[0]), aspect);
      for (const souls of SLIDER_SOULS) {
        const t = bornForPopulation(souls);
        const view = sheetFor(model, t, aspect);
        const wider = view.width - last.width;
        if (wider < -1e-6) bad.push(`${souls}: narrows ${-wider}`);
        if (view.width > last.width * 1.04 + 1e-6) bad.push(`${souls}: widens ${view.width / last.width}`);
        // Each edge moves outwards or stays, so the earlier sheet lies inside the later one.
        if (Math.abs(view.cx - last.cx) > wider / 2 + 1e-6) bad.push(`${souls}: slides in x`);
        if (Math.abs(view.cy - last.cy) > wider / 2 / aspect + 1e-6) bad.push(`${souls}: slides in y`);
        last = view;
        if (souls < 2000) continue;
        const box = built(model, t);
        const height = view.width / aspect;
        // A town wider than the ground it was made on cannot be held by any sheet.
        const fits = view.width < widest - 1e-6;
        const out = Math.max(
          view.cx - view.width / 2 - box.x0,
          box.x1 - view.cx - view.width / 2,
          view.cy - height / 2 - box.y0,
          box.y1 - view.cy - height / 2,
        );
        if (fits && out > 1e-6) bad.push(`${souls}: built area ${out} m off the sheet`);
        // Below the 0.8 of a finished town: a sheet easing out to a ring a third wider shows that much country.
        const share = Math.max((box.x1 - box.x0) / view.width, (box.y1 - box.y0) / height);
        if (share < 0.6) bad.push(`${souls}: built area only ${share}`);
      }
      expect(bad.slice(0, 5), `aspect ${aspect}`).toEqual([]);
    }
  });
});

describe("every landmark stands wholly on the sheet", { timeout: 60_000 }, () => {
  // A wheel, a roof's overhang and a keep's enclosure are drawn a little outside the footprint.
  const DRAWN_MARGIN = 10;
  const SEEDS = [5, 1456];
  const cases = SEEDS.flatMap((seed) => [90, 300, 600, 2800].map((souls) => [seed, souls] as const));
  it.each(cases)("seed %i at %i souls: the footprint and enclosure of each landmark stand inside the sheet", (seed, souls) => {
    // Bug: a sheet framed on the houses alone: at 90 souls the mill by the river, 150 to 210 m from the crossing,
    // stood half off a 420 m sheet (seed 5), and a keep 380 m out was cut off at 600 souls.
    const model = townFor(recipe({ seed, population: souls }));
    const t = bornForPopulation(souls);
    const off: string[] = [];
    for (const aspect of [1, 1.5]) {
      const view = sheetFor(model, t, aspect);
      const half = view.width / 2 - DRAWN_MARGIN;
      const halfHeight = view.width / aspect / 2 - DRAWN_MARGIN;
      for (const mark of model.landmarks) {
        const stages = mark.stages.filter((stage) => stage.born <= t);
        const points = stages.flatMap((stage) => [...stage.parts.flatMap((part) => part.ring), ...(stage.enclosure?.ring ?? [])]);
        for (const [x, y] of points) {
          if (Math.abs(x - view.cx) > half || Math.abs(y - view.cy) > halfHeight) {
            off.push(`${mark.kind} at ${mark.at.map(Math.round).join(",")} (aspect ${aspect}) is off the sheet`);
            break;
          }
        }
      }
    }
    expect(off).toEqual([]);
  });
});

describe("the sheet and the DM's paint", { timeout: 60_000 }, () => {
  const stroke = (id: string, kind: TownStrokeKind, radius: number, model: TownModel, ...offsets: Point[]): Stroke<TownStrokeKind> => ({
    id,
    kind,
    radius,
    paths: [offsets.map(([dx, dy]) => [model.centre[0] + dx, model.centre[1] + dy] as Point)],
  });
  /** Whether the points all lie on the sheet. */
  const holds = (view: { cx: number; cy: number; width: number }, aspect: number, points: Point[]) =>
    points.every(
      ([x, y]) =>
        Math.abs(x - view.cx) <= view.width / 2 && Math.abs(y - view.cy) <= view.width / 2 / aspect,
    );

  it.each([[5, 600]])("seed %i at %i souls keeps a lake, a forest and a cliff painted a few hundred metres out on the sheet", (seed, souls) => {
    // Bug: the sheet frames only houses, walls and landmarks, so paint beside a re-sited village is cut off at
    // the sheet's edge, and the DM's work is out of view.
    const model = onFlat({ seed, population: souls });
    const t = bornForPopulation(souls);
    const marks = [
      stroke("l", "water", 30, model, [330, 20], [345, 40]),
      stroke("f", "forest", 40, model, [-320, -40], [-300, 60]),
      stroke("c", "cliff", 25, model, [20, 340], [-60, 345]),
    ];
    const points = marks.flatMap((m) => m.paths.flat());
    for (const aspect of [1, 1.5]) {
      const bare = sheetFor(model, t, aspect);
      const view = sheetFor(model, t, aspect, marks);
      expect(holds(bare, aspect, points), "the bare sheet already holds it: the case proves nothing").toBe(false);
      expect(holds(view, aspect, points)).toBe(true);
    }
  });

  it.each([[5, 600]])("seed %i at %i souls keeps a pin and a lock ring a few hundred metres out on the sheet", (seed, souls) => {
    // Bug: sheetFor framed strokes only, so after a Reroll a pin beside the re-sited town fell off the sheet and
    // was clamped to its edge on Keep, and a lock's ring ran off it.
    const model = onFlat({ seed, population: souls });
    const t = bornForPopulation(souls);
    const [cx, cy] = model.centre;
    const pins = [{ id: "p", kind: "place" as const, x: cx + 320, y: cy + 30 }];
    const ring: Point[] = [[cx - 340, cy - 60], [cx - 300, cy - 60], [cx - 300, cy - 20], [cx - 340, cy - 20]];
    const points: Point[] = [[pins[0].x, pins[0].y], ...ring];
    for (const aspect of [1, 1.5]) {
      const bare = sheetFor(model, t, aspect);
      const view = sheetFor(model, t, aspect, [], { pins, rings: [ring] });
      expect(holds(bare, aspect, points), "the bare sheet already holds it: the case proves nothing").toBe(false);
      expect(holds(view, aspect, points)).toBe(true);
    }
  });

  it("does not let a pin far in the country widen the sheet, and only widens a few percent a stop", () => {
    // Bug: framing every pin whole, so one pin a kilometre out turns a village into a speck; or a pin that joins
    // the frame at one stop lurching the sheet.
    const model = onFlat({ seed: 5 });
    const [cx, cy] = model.centre;
    const far = [{ id: "f", kind: "place" as const, x: cx + 1400, y: cy }];
    for (const souls of [400, 3000]) {
      const t = bornForPopulation(souls);
      expect(sheetFor(model, t, 1.5, [], { pins: far })).toEqual(sheetFor(model, t, 1.5));
    }
    const near = [{ id: "n", kind: "place" as const, x: cx + 330, y: cy }];
    let last = sheetFor(model, bornForPopulation(SLIDER_SOULS[0]), 1.5, [], { pins: near });
    for (const souls of SLIDER_SOULS) {
      const view = sheetFor(model, bornForPopulation(souls), 1.5, [], { pins: near });
      expect(view.width, `${souls}`).toBeGreaterThanOrEqual(last.width - 1e-6);
      expect(view.width, `${souls}`).toBeLessThanOrEqual(last.width * 1.04 + 1e-6);
      last = view;
    }
  });

  it("does not let a stroke far in the country widen the sheet", () => {
    // Bug: framing every stroke whole, so one forest a kilometre out turns a village into a speck on a huge sheet.
    // Paint beyond PAINT_REACH of the built ground moves nothing, and a long river is framed only by the part near.
    for (const [seed, souls] of [[1, 400], [5, 600]] as const) {
      const model = onFlat({ seed, population: souls });
      const t = bornForPopulation(souls);
      const far = stroke("f", "forest", 80, model, [900, 0], [950, 40]);
      expect(sheetFor(model, t, 1.5, [far])).toEqual(sheetFor(model, t, 1.5));
      const river = stroke("r", "river", 20, model, [-900, 10], [900, 10]);
      const view = sheetFor(model, t, 1.5, [river]);
      expect(view.width).toBeLessThan(sheetFor(model, t, 1.5).width + 2 * PAINT_REACH + 2 * 60 + 400);
      expect(view.width).toBeLessThan(1500);
    }
  });

  it("is unchanged when there is no paint, however it is asked for", () => {
    // Bug: the paint step leaving a trace (a box of nothing, a widened margin) on towns that have no strokes.
    for (const [seed, souls] of [[1, 150], [5, 12000]] as const) {
      const model = onFlat({ seed, population: souls });
      const t = bornForPopulation(souls);
      expect(sheetFor(model, t, 1, [])).toEqual(sheetFor(model, t, 1));
    }
  });

  it("still only widens, a few percent a stop, with paint on it", () => {
    // Bug: paint that joins the frame at one stop lurching the sheet by hundreds of metres in one drag step.
    const model = onFlat({ seed: 5 });
    const marks = [stroke("f", "forest", 40, model, [330, 20], [345, 80]), stroke("c", "cliff", 25, model, [-340, -50], [-330, 70])];
    for (const aspect of [1, 1.5]) {
      let last = sheetFor(model, bornForPopulation(SLIDER_SOULS[0]), aspect, marks);
      for (const souls of SLIDER_SOULS) {
        const view = sheetFor(model, bornForPopulation(souls), aspect, marks);
        expect(view.width, `${souls}`).toBeGreaterThanOrEqual(last.width - 1e-6);
        expect(view.width, `${souls}`).toBeLessThanOrEqual(last.width * 1.04 + 1e-6);
        last = view;
      }
    }
  });
});
