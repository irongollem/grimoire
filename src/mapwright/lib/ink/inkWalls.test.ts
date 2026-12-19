import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createBrush } from "@/mapwright/lib/ink/brush";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { haloOf, inkWalls, stoneWidths } from "@/mapwright/lib/ink/inkWalls";
import { createOpList, spyPen } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { DrawInput, Op } from "@/mapwright/lib/ink/types";
import { townAt } from "@/mapwright/lib/town/view";
import type { TownModel, Wall } from "@/mapwright/public/town";
import type { Hand } from "@/mapwright/public/ink";
import type { Point, View } from "@/mapwright/public/types";

const SIZE = { width: 1600, height: 1131 };

function draw(model: TownModel, hand: Hand = "surveyor", view: View = TEST_VIEW) {
  const spec = HAND_SPECS[hand];
  const sheet = makeSheet(view, SIZE, TEST_SEED);
  const pen = spyPen();
  const brush = createBrush(PAINT_SPECS.watercolour, moodSpec(DEFAULT_MOOD, spec), sheet);
  const input: DrawInput = { town: townAt(model, 1), t: 1, sheet, hand: spec, mood: moodSpec(DEFAULT_MOOD, spec), culture: "human", decline: "none", pen, brush, furniture: proceduralFurniture };
  const list = createOpList();
  inkWalls(input, list);
  return { ink: list.layers.ink, calls: pen.calls, sheet, spec };
}

/** The fixture's wall, scaled about the middle. */
function ringAt(ring: number, scale: number, kind: Wall["kind"] = "stone"): Wall {
  const base = testTown().walls[0];
  const grow = ([x, y]: Point): Point => [x * scale, y * scale];
  return {
    ...base,
    id: `wall${ring}`,
    ring,
    kind,
    runs: base.runs.map((run) => run.map(grow)),
    gates: base.gates.map((gate) => ({ ...gate, at: grow(gate.at) })),
    towers: base.towers.map(grow),
  };
}

function withWalls(...walls: Wall[]): TownModel {
  return { ...testTown(), walls };
}

const strokes = (ops: Op[]) => ops.flatMap((op) => (op.t === "stroke" ? [op] : []));

describe("stone walls", () => {
  it("draws any number of rings alike, inner first, each clearing its own way", () => {
    // Bug: a special case for a first or second ring, so the third and fourth are lost or merged.
    const rings = [0, 1, 2, 3].map((ring) => ringAt(ring, 0.4 + ring * 0.25));
    const { ink, sheet, spec } = draw(withWalls(...rings.slice().reverse()));
    const { outer } = stoneWidths(sheet, spec);
    const walls = strokes(ink).filter((op) => !op.erase && Math.abs(op.width - outer) < 1e-6);
    expect(walls).toHaveLength(4);
    const reach = walls.map((op) => Math.max(...op.shape.points.filter((_, i) => i % 2 === 0)));
    expect([...reach].sort((a, b) => a - b)).toEqual(reach);
    for (const wall of walls) {
      const at = ink.indexOf(wall);
      const [before, after] = [ink[at - 1], ink[at + 1]];
      expect(before.t === "stroke" && before.erase && before.width > wall.width).toBe(true);
      expect(after.t === "stroke" && after.erase && after.width < wall.width).toBe(true);
    }
  });

  it("draws a ring the same whatever its number is", () => {
    // Bug: anything keyed on `ring === 0` beyond the ids.
    const shape = (ring: number) => JSON.stringify(draw(withWalls(ringAt(ring, 1))).ink.map((op) => [op.t, "width" in op ? op.width : 0]));
    expect(shape(7)).toBe(shape(0));
  });

  it("stands every tower proud of the wall at a city's height", () => {
    // Bug: towers sized in metres alone vanish into the wall's own stroke on a city sheet.
    const view = { cx: 0, cy: 0, width: 3000 };
    const { ink, sheet, spec } = draw(withWalls(ringAt(0, 1)), "surveyor", view);
    const [tower] = ink.flatMap((op) => (op.t === "fill" && op.erase ? [op.shape] : [])).slice(-1);
    const end = tower.starts[1] ?? tower.points.length / 2;
    const xs = Array.from({ length: end }, (_, i) => tower.points[2 * i]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(stoneWidths(sheet, spec).outer * 1.3);
  });

  it("stands round towers and twin gate towers in plan, and leaves them to the standing hand in elevation", () => {
    // Bug: towers drawn twice for the monk, or a gate with no towers in plan.
    const plan = draw(withWalls(ringAt(0, 1)));
    const monk = draw(withWalls(ringAt(0, 1)), "monk");
    const towers = (calls: typeof plan.calls) => calls.filter((call) => /:(tower|gate):/.test(call.stroke.id)).length;
    expect(towers(plan.calls)).toBe(4 + 4 * 2);
    expect(towers(monk.calls)).toBe(0);
    expect(monk.ink.some((op) => op.t === "fill" && op.erase)).toBe(true);
  });
});

describe("palisades", () => {
  it("has stakes and a ditch, no towers and no pale core", () => {
    // Bug: a palisade given stone's towers or double line.
    const { ink, calls } = draw(withWalls(ringAt(0, 1, "palisade")));
    expect(calls.some((call) => /:(tower|gate):/.test(call.stroke.id))).toBe(false);
    expect(calls.some((call) => call.stroke.id.includes(":ditch:"))).toBe(true);
    expect(ink.some((op) => op.t === "discs")).toBe(true);
    // The only erase strokes are the corridor, one per wall: stone has a second, the core.
    expect(strokes(ink).filter((op) => op.erase)).toHaveLength(1);
  });

  it("weighs less than stone at every scale", () => {
    // Bug: at city scale the two walls end up the same heavy line.
    for (const width of [2857, 1280, 640, 420]) {
      const view = { cx: 0, cy: 0, width };
      const stone = draw(withWalls(ringAt(0, 1)), "surveyor", view);
      const timber = draw(withWalls(ringAt(0, 1, "palisade")), "surveyor", view);
      const line = timber.calls.find((call) => call.stroke.id.includes(":line:"));
      const stoneWidth = Math.max(...strokes(stone.ink).filter((op) => !op.erase).map((op) => op.width));
      expect(line?.stroke.weight).toBe(2);
      expect(timber.sheet.weight(2) * timber.spec.weightScale[2]).toBeLessThan(stoneWidth);
    }
  });

  it("is chosen nowhere in the ground ink but where the style is read and drawn", () => {
    // Bug: a second place that decides what a wall is, left behind when the model changes.
    const dir = import.meta.dirname;
    const sources = readdirSync(dir).filter((name) => /^ink(Ground|Roads|Water|Walls|Geometry)\.ts$/.test(name));
    expect(sources.length).toBe(5);
    for (const name of sources) {
      const code = readFileSync(`${dir}/${name}`, "utf8")
        .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")
        .replace(/export function inkWall\([\s\S]*?\n}\n/, "")
        .replace(/function inkGate\([\s\S]*?\n}\n/, "");
      expect(code, name).not.toMatch(/"palisade"/);
    }
  });
});

describe("walls at a city's height", () => {
  it("weighs a stone wall heavier and keeps a wider paper keyline at city scale than at town scale", () => {
    // Bug: the outer wall is a hairline at 20,000 souls and vanishes among the roofs.
    const town = draw(withWalls(ringAt(0, 1)), "quill", { cx: 0, cy: 0, width: 640 });
    const city = draw(withWalls(ringAt(0, 1)), "quill", { cx: 0, cy: 0, width: 2857 });
    expect(city.sheet.k).toBeLessThan(town.sheet.k);
    expect(stoneWidths(city.sheet, city.spec).outer).toBeGreaterThan(9);
    expect(haloOf(city.sheet)).toBeGreaterThan(haloOf(town.sheet) + 0.5);
  });
});
