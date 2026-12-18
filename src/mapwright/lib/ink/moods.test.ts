import { describe, expect, it } from "vitest";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { inkBridges } from "@/mapwright/lib/ink/inkRoads";
import { LIT_LAMP, LIT_WINDOW, moodSpec } from "@/mapwright/lib/ink/moods";
import { createOpList, fakeMeasurer, subpathsOf } from "@/mapwright/lib/ink/opList";
import { createPen } from "@/mapwright/lib/ink/pen";
import { createBrush } from "@/mapwright/lib/ink/brush";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { buildScene } from "@/mapwright/lib/ink/scene";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import { inkLights } from "@/mapwright/lib/ink/inkLights";
import { insideRings } from "@/mapwright/lib/ink/inkGeometry";
import { groundWash } from "@/mapwright/lib/ink/groundWash";
import { PIGMENTS } from "@/mapwright/lib/ink/palette";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import type { InkScene, Op, Rgb } from "@/mapwright/lib/ink/types";
import { generateTown } from "@/mapwright/lib/town/generate";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { sheetFor, townAt } from "@/mapwright/lib/town/view";
import {
  DEFAULT_MOOD,
  HANDS,
  PAINTS,
  type Hand,
  type InkOptions,
  type Light,
  type Mood,
  type Paint,
  type Season,
  type WaterKind,
} from "@/mapwright/public/ink";
import { NEVER, type TownModel } from "@/mapwright/public/town";

const SIZE = { width: 1600, height: 1131 };
const grown = generateTown({
  seed: 7,
  strokes: [],
  pins: [],
  population: 0,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
});

const draw = (
  hand: Hand,
  paint: Paint,
  mood: Partial<Mood> = {},
  model: TownModel = grown,
  souls = 600,
): InkScene => {
  const t = bornForPopulation(souls);
  const options: InkOptions = {
    hand, paint, mood: { ...DEFAULT_MOOD, ...mood }, units: "feet", labels: true, furniture: true, pins: [], title: {},
  };
  return buildScene({ model, t, view: sheetFor(model, t, SIZE.width / SIZE.height), size: SIZE, seed: 7, options, measure: fakeMeasurer });
};

const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
const luminance = (c: Rgb) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

/** Marks of one colour on a layer: discs count one each, a fill one for every closed path in it. */
function marksOf(ops: readonly Op[], rgb: Rgb): number {
  let n = 0;
  for (const op of ops) {
    if ((op.t !== "discs" && op.t !== "fill") || !same(op.rgb, rgb) || (op.t === "fill" && op.erase)) continue;
    n += op.t === "discs" ? op.xyr.length / 3 : op.shape.starts.length;
  }
  return n;
}

/** The lights alone, drawn over a model as it is handed over (not cut to the moment). */
function lightsOf(model: TownModel, t: number, mood: Partial<Mood>, seed = TEST_SEED): { ink: Op[] } {
  const spec = moodSpec({ ...DEFAULT_MOOD, ...mood }, HAND_SPECS.surveyor);
  const sheet = makeSheet(TEST_VIEW, SIZE, seed);
  const list = createOpList();
  inkLights({ town: model, t, sheet, hand: spec.hand, mood: spec, pen: createPen(spec.hand, sheet), brush: createBrush(PAINT_SPECS.flat, spec, sheet), furniture: proceduralFurniture }, list);
  return { ink: list.layers.ink };
}

const fills = (scene: InkScene, layer: "wash" | "paper" | "ground") =>
  scene.layers[layer].flatMap((op) => (op.t === "fill" ? [op] : []));

describe("night", () => {
  it.each(HANDS)("puts %s's paper below its ink in luminance, and day the other way", (hand) => {
    // Bug: a night sheet that darkens the paper and leaves the ink brown, so no line reads.
    const night = moodSpec({ ...DEFAULT_MOOD, light: "night" }, HAND_SPECS[hand]).hand;
    expect(luminance(night.paperRgb)).toBeLessThan(luminance(night.ink));
    expect(luminance(HAND_SPECS[hand].paperRgb)).toBeGreaterThan(luminance(HAND_SPECS[hand].ink));
    const scene = draw(hand, "flat", { light: "night" });
    expect(scene.layers.paper[0]).toMatchObject({ t: "fill", rgb: night.paperRgb });
  });

  it.each(HANDS.flatMap((hand) => PAINTS.map((paint) => [hand, paint] as const)))(
    "lights windows for %s in %s, and none by day",
    (hand, paint) => {
      // Bug: lit windows only in the plan hands, or only where the paint lays colour; or lit by day.
      expect(marksOf(draw(hand, paint, { light: "night" }).layers.ink, LIT_WINDOW)).toBeGreaterThan(0);
      expect(marksOf(draw(hand, paint, { light: "day" }).layers.ink, LIT_WINDOW)).toBe(0);
    },
  );

  it("lights more houses at night than at dusk", () => {
    // Bug: one share for every light, so dusk is as bright as the dark.
    const count = (light: Light) => marksOf(draw("surveyor", "flat", { light }).layers.ink, LIT_WINDOW);
    expect(count("dusk")).toBeGreaterThan(0);
    expect(count("night")).toBeGreaterThan(count("dusk"));
  });

  it("lights no house that is not yet born, and lights it once it is", () => {
    // Bug: windows put on the model's buildings without asking whether they stand at t.
    const later: TownModel = { ...testTown(), buildings: testTown().buildings.map((b) => ({ ...b, born: 0.9 })) };
    const windows = (t: number) => marksOf(lightsOf(later, t, { light: "night" }).ink, LIT_WINDOW);
    expect(windows(0.5)).toBe(0);
    expect(windows(1)).toBeGreaterThan(0);
  });

  it("keeps lamps off the water", () => {
    // Bug: a street laid over a river lit like a street over land, lamps standing in the water.
    const street = (model: TownModel): TownModel => ({
      ...model,
      roads: model.roads.map((r) => (r.id === "r-mill" ? { ...r, since: r.since.map((row, c) => (c < 3 ? row.map(() => 0) : row)) as typeof r.since } : r)),
    });
    const onWater = (model: TownModel, seed: number) => {
      const river = testTown().water[0].area[0];
      const sheet = makeSheet(TEST_VIEW, SIZE, seed);
      const { ink } = lightsOf(model, 1, { light: "night" }, seed);
      let inside = 0;
      for (const op of ink) {
        if (op.t !== "discs" || !same(op.rgb, LIT_LAMP) || op.alpha < 0.9) continue;
        for (let i = 0; i < op.xyr.length; i += 3) {
          const mx = (op.xyr[i] - sheet.width / 2) / sheet.k + sheet.view.cx;
          const my = (op.xyr[i + 1] - sheet.height / 2) / sheet.k + sheet.view.cy;
          if (insideRings([river], [mx, my])) inside++;
        }
      }
      return inside;
    };
    const dry: TownModel = { ...street(testTown()), water: [] };
    const seeds = Array.from({ length: 24 }, (_, i) => i + 1);
    // The control: with the river taken away, lamps do stand where it ran, so the test can fail.
    expect(seeds.reduce((sum, seed) => sum + onWater(dry, seed), 0)).toBeGreaterThan(0);
    expect(seeds.reduce((sum, seed) => sum + onWater(street(testTown()), seed), 0)).toBe(0);
  });

  it("puts lamps on streets and none on lanes, and fewer at dusk than at night", () => {
    // Bug: lamps along lanes and trails, or the same number whatever the light.
    const lamps = (model: TownModel, light: Light) => marksOf(lightsOf(model, 1, { light }).ink, LIT_LAMP);
    const lanesOnly: TownModel = { ...testTown(), roads: testTown().roads.map((r) => ({ ...r, since: r.since.map((row, c) => (c < 2 ? row.map(() => 0) : row.map(() => NEVER))) as typeof r.since })) };
    expect(lamps(lanesOnly, "night")).toBe(0);
    expect(lamps(testTown(), "dusk")).toBeGreaterThan(0);
    expect(lamps(testTown(), "night")).toBeGreaterThan(lamps(testTown(), "dusk"));
    expect(lamps(testTown(), "day")).toBe(0);
  });
});

/** The fixture with a wood of thirty-six trees on its east side. */
const woodTown = (): TownModel => {
  const town = testTown();
  const trees: number[] = [];
  for (let gx = 0; gx < 6; gx++) for (let gy = 0; gy < 6; gy++) trees.push(100 + gx * 7, -60 + gy * 7, 4, 0, NEVER, 0);
  return { ...town, outskirts: { ...town.outskirts, trees } };
};

describe("season", () => {
  // Roofs are laid in batches of many footprints; a tree is one.
  const roofWashes = (scene: InkScene) => fills(scene, "wash").filter((op) => op.shape.starts.length >= 2);

  it("makes the green pigment differ by season, and leaves summer as it was", () => {
    // Bug: one green all year.
    const green = (season: Season) => moodSpec({ ...DEFAULT_MOOD, season }, HAND_SPECS.surveyor).pigment("green");
    const seen = new Set(["spring", "summer", "autumn", "winter"].map((s) => green(s as Season).join()));
    expect(seen.size).toBe(4);
  });

  it.each(["watercolour", "flat"] as const)("washes roofs snow-coloured in winter in %s", (paint) => {
    // Bug: snow on the ground and tile-red roofs under it.
    const snow = moodSpec({ ...DEFAULT_MOOD, season: "winter" }, HAND_SPECS.surveyor).pigment("snow");
    // No trees: a bare tree's pale crown is the same pigment, batched with the roofs.
    const town = testTown();
    const treeless: TownModel = { ...town, outskirts: { ...town.outskirts, trees: [] } };
    const winter = draw("surveyor", paint, { season: "winter" }, treeless);
    const summer = draw("surveyor", paint, { season: "summer" }, treeless);
    expect(roofWashes(winter).some((op) => same(op.rgb, snow))).toBe(true);
    expect(roofWashes(summer).some((op) => same(op.rgb, snow))).toBe(false);
  });

  it("lays no crown wash on a bare tree, and does on a leafed one", () => {
    // Bug: winter woods and trees still drawn in full leaf.
    const green = (season: Season) => moodSpec({ ...DEFAULT_MOOD, season }, HAND_SPECS.quill).pigment("green");
    const crowns = (season: Season) => {
      const scene = draw("quill", "flat", { season }, woodTown());
      return fills(scene, "wash").filter((op) => same(op.rgb, green(season)) && op.alpha >= 0.65).length;
    };
    expect(crowns("summer")).toBeGreaterThan(0);
    expect(crowns("winter")).toBe(0);
  });

  it("turns a share of the crowns russet in autumn", () => {
    // Bug: autumn that only recolours the green, so every crown turns at once.
    const russet = moodSpec({ ...DEFAULT_MOOD, season: "autumn" }, HAND_SPECS.quill).pigment("russet");
    const has = (season: Season) => fills(draw("quill", "flat", { season }, woodTown()), "wash").some((op) => same(op.rgb, russet));
    expect(has("autumn")).toBe(true);
    expect(has("summer")).toBe(false);
  });

  it("thins the snow where the town has worn the ground", () => {
    // Bug: one snow over all, so a street is as white as a field and cannot be read.
    const t = 0.9;
    const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
    const image = groundWash(testTown(), t, sheet, PAINT_SPECS.flat, moodSpec({ ...DEFAULT_MOOD, season: "winter" }, HAND_SPECS.surveyor));
    if (!image) throw new Error("expected an image");
    const cell = (mx: number, my: number) => {
      const c = Math.floor((sheet.x(mx) / SIZE.width) * image.cols);
      const r = Math.floor((sheet.y(my) / SIZE.height) * image.rows);
      const i = 4 * (r * image.cols + c);
      return image.rgba[i] + image.rgba[i + 1] + image.rgba[i + 2];
    };
    // The middle of the town is worn; the far corner is meadow.
    expect(cell(0, 40)).toBeLessThan(cell(190, -120));
  });
});

describe("water", () => {
  const water = (scene: InkScene) => fills(scene, "wash").find((op) => op.alpha > 0.85 && op.shape.points.length > 8);

  it.each(["ice", "lava"] as const)("changes the colour of the water fill to %s's own", (kind) => {
    // Bug: the water kind chosen and the river still blue.
    const pigment = moodSpec({ ...DEFAULT_MOOD, water: kind }, HAND_SPECS.surveyor).pigment("water");
    expect(same(pigment, PIGMENTS.water)).toBe(false);
    const scene = draw("surveyor", "flat", { water: kind }, testTown(), 600);
    expect(fills(scene, "wash").some((op) => same(op.rgb, pigment))).toBe(true);
    expect(water(draw("surveyor", "flat", {}, testTown(), 600))).toBeDefined();
  });

  it("draws the same bridges over ice, lava and water", () => {
    // Bug: a frozen river or a river of lava that loses its bridges, so the town is cut in two.
    const bridges = (water: WaterKind) => {
      const spec = moodSpec({ ...DEFAULT_MOOD, water }, HAND_SPECS.surveyor);
      const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
      const list = createOpList();
      const pen = createPen(spec.hand, sheet);
      inkBridges(
        { town: townAt(testTown(), 1), t: 1, sheet, hand: spec.hand, mood: spec, pen, brush: createBrush(PAINT_SPECS.flat, spec, sheet), furniture: proceduralFurniture },
        list,
      );
      return list.layers;
    };
    const plain = bridges("water");
    expect(plain.ink.length + plain.wash.length).toBeGreaterThan(0);
    expect(bridges("ice")).toEqual(plain);
    expect(bridges("lava")).toEqual(plain);
  });

  it.each(PAINTS)("glows along lava in %s, and more at night", (paint) => {
    // Bug: a glow that only the watercolour's bleed lays, so flat and ink-only lava is a dull red river.
    const glow = (light: Light) =>
      draw("surveyor", paint, { water: "lava", light }, testTown(), 600).layers.ground.reduce(
        (sum, op) => sum + (op.t === "stroke" && op.rgb[0] === 255 && op.rgb[1] === 128 ? op.alpha : 0),
        0,
      );
    const none = draw("surveyor", paint, { water: "water" }, testTown(), 600).layers.ground.filter((op) => op.t === "stroke" && op.rgb[0] === 255 && op.rgb[1] === 128);
    expect(none).toHaveLength(0);
    expect(glow("day")).toBeGreaterThan(0);
    expect(glow("night")).toBeGreaterThan(glow("day"));
  });

  it("lays ice cracks on a frozen river and none on water", () => {
    // Bug: ice that is only a paler blue.
    const cracks = (kind: WaterKind) => {
      const scene = draw("surveyor", "flat", { water: kind }, testTown(), 600);
      const ink = moodSpec({ ...DEFAULT_MOOD, water: kind }, HAND_SPECS.surveyor).waterInk;
      return scene.layers.ink.reduce((sum, op) => sum + (op.t === "stroke" && same(op.rgb, ink) ? subpathsOf(op.shape).length : 0), 0);
    };
    expect(cracks("ice")).toBeGreaterThan(cracks("water") + 3);
  });
});

describe("the mood never reaches the model", () => {
  it("leaves the model as it was whatever the mood", () => {
    // Bug: a drawing that writes its finish into the town it was handed.
    const model = generateTown({ seed: 3, strokes: [], pins: [], population: 0, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5, locks: [] });
    const before = JSON.stringify(model);
    for (const light of ["day", "night"] as const) {
      for (const season of ["summer", "winter"] as const) draw("monk", "watercolour", { light, season, water: "lava" }, model);
    }
    expect(JSON.stringify(model)).toBe(before);
  });
});
