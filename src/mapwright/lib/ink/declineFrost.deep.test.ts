import { describe, expect, it } from "vitest";
import { roadFade, roadFadeAt, type DeclineCore } from "@/mapwright/lib/ink/decline";
import { houseState, houseWhere } from "@/mapwright/lib/ink/declineBuildings";
import { coreOf } from "@/mapwright/lib/ink/declineCore";
import { snowOf } from "@/mapwright/lib/ink/declineFrost";
import { bridgeBroken, breakWall, inkOvergrowth, lotFallen, tuftOps } from "@/mapwright/lib/ink/declineLand";
import { inputOf } from "@/mapwright/lib/ink/declineLandKit";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { inkGround } from "@/mapwright/lib/ink/inkGround";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { createOpList, fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { buildScene } from "@/mapwright/lib/ink/scene";
import { TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { Brush, DrawInput, InkScene, Op, WashStroke } from "@/mapwright/lib/ink/types";
import { generateTown } from "@/mapwright/lib/town/generate";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { sheetFor } from "@/mapwright/lib/town/view";
import { DEFAULT_MOOD, type Decline, type DeclineCause, type InkOptions, type Mood } from "@/mapwright/public/ink";
import type { Field, TownModel, Wall } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** A town's heart at the origin with its houses reaching 100 m out. */
const CORE: DeclineCore = { x: 0, y: 0, r: 100, mean: 0.5 };
const frostOn = (input: DrawInput): DrawInput => ({ ...input, cause: "frost", core: CORE });

describe("frost weights the land by how far out it lies", () => {
  const near = (i: number): Point => [(i % 5) - 2, Math.floor(i / 5) - 10];
  const far = (i: number): Point => [150 + (i % 5), -90 + 3 * Math.floor(i / 5)];
  const base = testTown().walls[0];
  const wallAt = (place: (i: number) => Point): Wall => ({ ...base, gates: [], towers: [], runs: Array.from({ length: 120 }, (_, i) => [place(i), [place(i)[0] + 12, place(i)[1]]]) });
  const standing = (input: DrawInput, place: (i: number) => Point) => breakWall(input, wallAt(place)).runs.length;

  it("breaks more wall in the outskirts than at the heart, and more than the plain decline breaks at the heart", () => {
    // Bug: wall pieces asked the unweighted `falls`, so frost felled the wall round the keep as readily as the outer ring.
    const { input } = inputOf("ruined");
    const frost = frostOn(input);
    expect(standing(frost, far)).toBeLessThan(standing(frost, near) - 25);
    expect(standing(frost, near)).toBeGreaterThan(standing(input, near));
  });

  it("breaks more bridges in the outskirts than at the heart", () => {
    // Bug: bridges asked the unweighted `falls`, so the bridge at the heart fell as often as the outlying ford.
    const { input } = inputOf("ruined");
    const frost = frostOn(input);
    const broken = (at: Point) => Array.from({ length: 200 }, (_, i) => i).filter((i) => bridgeBroken(frost, `b${i}`, at)).length;
    expect(broken([160, 0])).toBeGreaterThan(broken([0, 0]) + 40);
  });

  it("is the plain decline with no cause: a bridge or wall piece asks only its id", () => {
    // Bug: the position joining the hash even without a cause, so `none`-cause drawings moved.
    const { input } = inputOf("ruined");
    for (let i = 0; i < 100; i++) expect(bridgeBroken(input, `b${i}`, [0, 0])).toBe(bridgeBroken(input, `b${i}`, [500, 500]));
  });

  it("fades the outer end of a road more than its heart, and leaves the plain fade without a cause", () => {
    // Bug: frost fading a road by class alone, so a lane at the heart lay as deep in snow as one at the edge.
    const ctx = { cause: "frost" as const, core: CORE };
    for (const decline of ["waning", "ruined", "abandoned"] as const) {
      expect(roadFadeAt(decline, ctx, 1, 150, 0)).toBeGreaterThan(roadFadeAt(decline, ctx, 1, 0, 0));
      expect(roadFadeAt(decline, undefined, 1, 150, 0)).toBe(roadFade(decline, 1));
    }
    expect(roadFadeAt("none", ctx, 1, 150, 0)).toBe(0);
  });

  it("buries the fields of the outskirts, not the heart's, and lays snow where plain lays scrub", () => {
    // Bug: fallow fields asked the unweighted hash and wore the green scrub wash under frost.
    const town = testTown();
    const square = ([x, y]: Point): Field => ({ born: 0, gone: 1e9, shade: 0.4, ring: [[x, y], [x + 8, y], [x + 8, y + 8], [x, y + 8]], strips: [[[x + 4, y], [x + 4, y + 8]]] });
    const washesOf = (place: (i: number) => Point, frost: boolean) => {
      const fields = Array.from({ length: 60 }, (_, i) => square(place(i)));
      const model: TownModel = { ...town, outskirts: { ...town.outskirts, fields }, lots: [], walls: [], bridges: [], roads: [], water: [], buildings: [], landmarks: [] };
      const washes: WashStroke[] = [];
      const { input } = inputOf("ruined", "surveyor", model);
      const brush: Brush = { wash: (_shape, stroke) => void washes.push(stroke), flush: () => {} };
      inkGround(frost ? frostOn({ ...input, brush }) : { ...input, brush }, createOpList());
      return washes.filter((w) => w.id.startsWith("field:") || w.id.startsWith("scrub:"));
    };
    const snowed = (list: WashStroke[]) => list.filter((w) => w.pigment === "snow").length;
    expect(snowed(washesOf(far, true))).toBeGreaterThan(snowed(washesOf(near, true)) + 15);
    expect(washesOf(far, true).some((w) => w.pigment === "green")).toBe(false);
    expect(snowed(washesOf(far, false))).toBe(0);
  });
});

describe("frost draws snow where the plain decline draws green", () => {
  const inkOps = (draw: (input: DrawInput, sink: ReturnType<typeof createOpList>) => void, frost: boolean, decline: Decline = "abandoned") => {
    const { input } = inputOf(decline);
    const list = createOpList();
    draw(frost ? frostOn(input) : input, list);
    return { input, ops: list.layers.ink };
  };
  const discs = (ops: readonly Op[], rgb: readonly number[]) => ops.filter((op) => op.t === "discs" && op.rgb.join() === rgb.join());

  it("lays the free ground's scrub as drifts, thicker toward the outskirts", () => {
    // Bug: scrub kept its green pigment under frost, or was drawn unweighted so the heart grew over as fast as the edge.
    const { input, ops } = inkOps(inkOvergrowth, true);
    const snow = snowOf(input.mood);
    const drifts = discs(ops, snow);
    expect(drifts.length).toBeGreaterThan(0);
    expect(discs(ops, input.mood.greenInk)).toHaveLength(0);
    const centre = input.sheet.x(0);
    const heart = input.sheet.len(50);
    const count = (outward: boolean) =>
      drifts.reduce((sum, op) => {
        if (op.t !== "discs") return sum;
        let n = 0;
        for (let i = 0; i + 2 < op.xyr.length; i += 3) {
          const d = Math.sqrt((op.xyr[i] - centre) * (op.xyr[i] - centre) + (op.xyr[i + 1] - input.sheet.y(0)) * (op.xyr[i + 1] - input.sheet.y(0)));
          if (outward ? d > heart * 2 : d < heart) n++;
        }
        return sum + n;
      }, 0);
    // The heart's disc is a quarter of the plan's area at one fifth the weight; the outskirts' area is far larger: compare per area.
    const area = (r: number) => Math.PI * r * r;
    const inner = count(false) / area(heart);
    const outer = count(true) / (area(heart * 3.4) - area(heart * 2));
    expect(outer).toBeGreaterThan(inner);
    // And plain scrub is green, as it was.
    expect(discs(inkOps(inkOvergrowth, false).ops, input.mood.greenInk).length).toBeGreaterThan(0);
  });

  it("drifts a faded road over with snow tufts, never green ones", () => {
    // Bug: road tufts kept the hand's green ink under frost.
    const run = Float32Array.from([0, 0, 600, 0]);
    const green = (frost: boolean) => {
      const { input, ops } = inkOps((i, s) => tuftOps(i, s, run, "road:x", 1), frost);
      return { green: discs(ops, input.mood.greenInk).length, snow: discs(ops, snowOf(input.mood)).length };
    };
    expect(green(true)).toEqual({ green: 0, snow: expect.any(Number) });
    expect(green(true).snow).toBeGreaterThan(0);
    expect(green(false).green).toBeGreaterThan(0);
  });
});

/** The generated town every scene test draws: the one `declineCause.test.ts` uses. */
const recipe: Parameters<typeof generateTown>[0] = { seed: 7, strokes: [], pins: [], population: 800, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5, locks: [] };
const SIZE = { width: 1600, height: 1131 };
const model = generateTown({ ...recipe });
const born = bornForPopulation(800);
const view = sheetFor(model, born, SIZE.width / SIZE.height, [], { pins: [], rings: [] });
const sceneOf = (over: Partial<InkOptions>, town: TownModel = model): InkScene =>
  buildScene({
    model: town, t: born, view, size: SIZE, seed: 7, measure: fakeMeasurer,
    options: { hand: "surveyor", paint: "watercolour", mood: DEFAULT_MOOD, culture: "human", decline: "ruined", units: "feet", labels: true, furniture: true, pins: [], title: {}, ...over } as InkOptions,
  });
const WINTER: Mood = { light: "day", season: "winter", water: "water" };

/** The marks of a scene in the mood's snow (a disc is one mark), in the layers frost paints. */
function snowMarks(scene: InkScene, over: Partial<InkOptions>, layers: readonly ("ink" | "wash")[] = ["ink", "wash"]): number {
  const mood = moodSpec((over.mood ?? DEFAULT_MOOD) as Mood, HAND_SPECS[over.hand ?? "surveyor"]);
  const snow = snowOf(mood).join();
  const size = (op: Op) => (op.t === "discs" ? op.xyr.length / 3 : 1);
  return layers.reduce((sum, layer) => sum + scene.layers[layer].filter((op) => "rgb" in op && op.rgb.join() === snow).reduce((n, op) => n + size(op), 0), 0);
}

describe("frost and winter lie deeper than either", () => {
  const frost = (mood: Mood) => ({ mood, cause: "frost" as DeclineCause });
  it("puts more snow on a winter's frost than on the winter alone", () => {
    // Bug: frost drew nothing in winter (its pale lost against the winter's white), so the dying town looked like any snowy one.
    const plain = sceneOf({ mood: WINTER });
    const struck = sceneOf(frost(WINTER));
    expect(snowMarks(struck, frost(WINTER))).toBeGreaterThan(snowMarks(plain, { mood: WINTER }) + 20);
  });

  it("lies heavier in winter than a summer's frost does, in the marks drawn over the ground", () => {
    // Bug: the winter's depth ignored, so a frost in January looked like one in July.
    const summer = sceneOf(frost(DEFAULT_MOOD));
    const winter = sceneOf(frost(WINTER));
    expect(snowMarks(winter, frost(WINTER), ["ink"])).toBeGreaterThan(snowMarks(summer, frost(DEFAULT_MOOD), ["ink"]) * 1.25);
  });

  it.each(["surveyor", "quill", "monk"] as const)("buries more than the plain decline in %s, by day and by night", (hand) => {
    // Bug: one hand (or the night's blue-white) not reaching frost's snow, so its fallen houses stayed bare.
    for (const mood of [DEFAULT_MOOD, { ...DEFAULT_MOOD, light: "night" } as Mood]) {
      const over = { hand, mood };
      expect(snowMarks(sceneOf({ ...over, cause: "frost" }), { ...over, cause: "frost" })).toBeGreaterThan(snowMarks(sceneOf(over), over) + 10);
    }
  }, 60_000);
});

describe("no cause draws what was drawn before there were causes", () => {
  // The small test town: the whole-scene digests of the plain decline are pinned elsewhere; this holds the cause's own switch.
  const small = (over: Partial<InkOptions>) =>
    JSON.stringify(
      buildScene({
        model: testTown(), t: 1, view: TEST_VIEW, size: SIZE, seed: 7, measure: fakeMeasurer,
        options: { hand: "surveyor", paint: "watercolour", mood: DEFAULT_MOOD, culture: "human", decline: "abandoned", units: "feet", labels: true, furniture: true, pins: [], title: {}, ...over } as InkOptions,
      }).layers,
    );
  it.each(["surveyor", "quill", "monk"] as const)("draws a fallen town with no cause op for op as it did, in %s", (hand) => {
    // Bug: a frost branch reached by the plain decline (a changed hash or call order) moving every pinned drawing.
    const plain = small({ hand });
    expect(plain).toBe(small({ hand, cause: undefined }));
    expect(plain).not.toBe(small({ hand, cause: "frost" }));
    expect(small({ hand, decline: "none", cause: "frost" })).toBe(small({ hand, decline: "none" }));
  });
});

describe("every layer agrees which house has fallen under frost", () => {
  it("a garden is wild exactly when its house is a shell or a patched roof", () => {
    // Bug: gardens asked the unweighted hash while the roofs asked frost's, so a snowed-in house stood in a green garden.
    const { input } = inputOf("ruined");
    const ctx = { ...input, cause: "frost" as const, core: coreOf(model) };
    let wild = 0;
    for (const building of model.buildings) {
      const lot = model.lots.find((l) => l.id === building.lot);
      const expected = houseState(ctx.decline, building.id, houseWhere(ctx, building)) !== "whole";
      expect(lotFallen(ctx, building, building.lot, lot?.garden?.ring[0] ?? [0, 0])).toBe(expected);
      if (expected) wild++;
    }
    expect(wild).toBeGreaterThan(0);
    expect(wild).toBeLessThan(model.buildings.length);
  });
});

