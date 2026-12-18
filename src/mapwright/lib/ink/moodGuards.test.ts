import { describe, expect, it } from "vitest";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { createOpList, fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { createPen } from "@/mapwright/lib/ink/pen";
import { createBrush } from "@/mapwright/lib/ink/brush";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { buildScene } from "@/mapwright/lib/ink/scene";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import { inkLights } from "@/mapwright/lib/ink/inkLights";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import type { InkScene, Op, Rgb } from "@/mapwright/lib/ink/types";
import { generateTown } from "@/mapwright/lib/town/generate";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { sheetFor } from "@/mapwright/lib/town/view";
import { groundWash } from "@/mapwright/lib/ink/groundWash";
import { subpathsOf } from "@/mapwright/lib/ink/opList";
import { DEFAULT_MOOD, HANDS, PAINTS, type Hand, type InkOptions, type Light, type Mood, type Paint, type Season, type WaterKind } from "@/mapwright/public/ink";
import type { TownModel } from "@/mapwright/public/town";

const SIZE = { width: 1600, height: 1131 };
const grown = generateTown({
  seed: 7, strokes: [], pins: [], population: 0, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5, locks: [],
});

const draw = (hand: Hand, paint: Paint, mood: Partial<Mood> = {}, model: TownModel = grown, souls = 600): InkScene => {
  const t = bornForPopulation(souls);
  const options: InkOptions = { hand, paint, mood: { ...DEFAULT_MOOD, ...mood }, culture: "human", decline: "none", units: "feet", labels: true, furniture: true, pins: [], title: {} };
  return buildScene({ model, t, view: sheetFor(model, t, SIZE.width / SIZE.height), size: SIZE, seed: 7, options, measure: fakeMeasurer });
};

const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Marks of one colour on a layer: discs count one each, a fill one for every closed path in it. */
function marksOf(ops: readonly Op[], rgb: Rgb): number {
  let n = 0;
  for (const op of ops) {
    if ((op.t !== "discs" && op.t !== "fill") || !same(op.rgb, rgb) || (op.t === "fill" && op.erase)) continue;
    n += op.t === "discs" ? op.xyr.length / 3 : op.shape.starts.length;
  }
  return n;
}

/** Lit marks only: a window or a lamp is a disc or a rectangle at near full alpha; its glow is faint and not counted. */
function lit(ops: readonly Op[], rgb: Rgb): number {
  return marksOf(ops.filter((op) => (op.t === "discs" || op.t === "fill") && op.alpha > 0.9), rgb);
}

const litOf = (light: Light) => moodSpec({ ...DEFAULT_MOOD, light }, HAND_SPECS.surveyor).lit;

/** The lights alone, drawn over a model as it is handed over. */
function lightsOf(model: TownModel, light: Light): Op[] {
  const spec = moodSpec({ ...DEFAULT_MOOD, light }, HAND_SPECS.surveyor);
  const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
  const list = createOpList();
  inkLights({ town: model, t: 1, sheet, hand: spec.hand, mood: spec, pen: createPen(spec.hand, sheet), brush: createBrush(PAINT_SPECS.flat, spec, sheet), furniture: proceduralFurniture, culture: "human", decline: "none" }, list);
  return list.layers.ink;
}

describe("the first lights are a share of the houses", () => {
  it.each(HANDS)("lights fewer windows at dusk than at night, and not every house, in %s", (hand) => {
    // Bug: the share roll gone, so every house is lit whatever the light: the Monk lit the whole town at dusk.
    const marks = (light: Light) => lit(draw(hand, "flat", { light }).layers.ink, litOf(light).window);
    const [dusk, night] = [marks("dusk"), marks("night")];
    expect(dusk).toBeGreaterThan(0);
    expect(dusk).toBeLessThan(night * 0.75);
    // The Monk stands its houses (`standing`); the plan hands draw the model's buildings.
    const { counts } = draw(hand, "flat", { light: "night" });
    expect(night).toBeLessThan(hand === "monk" ? counts.standing : counts.buildings);
  });
});

describe("lamps keep off bridges", () => {
  it("stands no lamp on a bridge, and does on the same road as a street", () => {
    // Bug: a bridge lit like a street, lamps standing in the air over the water.
    const road = testTown().roads.find((r) => r.id === "r-mill");
    if (!road) throw new Error("the fixture lost r-mill");
    const along = (kind: "street" | "bridge"): TownModel => ({
      ...testTown(),
      water: [],
      roads: [{ ...road, kind, since: road.since.map((row) => row.map(() => 0)) as typeof road.since }],
    });
    const lamps = (kind: "street" | "bridge") => lit(lightsOf(along(kind), "night"), litOf("night").lamp);
    expect(lamps("street")).toBeGreaterThan(0);
    expect(lamps("bridge")).toBe(0);
  });
});

const strokes = (ops: readonly Op[]) => ops.flatMap((op) => (op.t === "stroke" ? [op] : []));

describe("water kinds keep what is theirs", () => {
  it("draws one waterline under ice for three on water", () => {
    // Bug: the ice skip gone, so a frozen river keeps all three moving waterlines.
    const lines = (water: "water" | "ice") => {
      const ink = moodSpec({ ...DEFAULT_MOOD, water }, HAND_SPECS.surveyor).waterInk;
      return strokes(draw("surveyor", "flat", { water }, testTown(), 600).layers.ink).filter((op) => op.dash && same(op.rgb, ink)).length;
    };
    const open = lines("water");
    expect(open).toBeGreaterThanOrEqual(3);
    expect(lines("ice")).toBeGreaterThan(0);
    expect(lines("ice")).toBeLessThanOrEqual(Math.ceil(open / 3));
  });

  it("fills lava with its own colour on a sheet that lays no colour, and water with none", () => {
    // Bug: the ink-only knockout is only paper, so lava is a hole in the sheet with a glow round it.
    const lava = moodSpec({ ...DEFAULT_MOOD, water: "lava" }, HAND_SPECS.surveyor);
    const filled = (water: "water" | "lava") =>
      draw("surveyor", "ink", { water }, testTown(), 600).layers.wash.some((op) => op.t === "fill" && same(op.rgb, lava.pigment("water")) && op.shape.points.length > 8);
    expect(filled("lava")).toBe(true);
    expect(filled("water")).toBe(false);
  });
});

type Stroke = Extract<Op, { t: "stroke" }>;
type Point2 = [number, number];

describe("frozen banks", () => {
  const frostOf = (mood: Partial<Mood>) => moodSpec({ ...DEFAULT_MOOD, ...mood }, HAND_SPECS.surveyor).frost;
  const margins = (mood: Partial<Mood>, model: TownModel = testTown(), paint: Paint = "flat"): Stroke[] =>
    strokes(draw("surveyor", paint, mood, model, 600).layers.ink).filter((op) => op.clip && same(op.rgb, frostOf(mood)));
  const widest = (ops: readonly Stroke[]) => ops.reduce((most, op) => Math.max(most, op.width), 0);

  /** The fixture's river, or a lake, or a stream: the same place, so only the body differs. */
  const withWater = (body: "river" | "lake" | "stream"): TownModel => {
    const town = testTown();
    const river = town.water[0];
    const ring: Point2[] = [[-40, 25], [40, 25], [40, 70], [-40, 70], [-40, 25]];
    if (body === "lake") return { ...town, water: [{ ...river, id: "lake1", kind: "lake", course: null, banks: [ring], area: [ring] }] };
    if (body === "river" || !river.course) return town;
    const half = river.course.halfWidth.map(() => 1.5);
    const [a, b] = river.banks;
    const narrow = (line: typeof a, sign: number) => line.map(([x, y], i): Point2 => [x, river.course ? river.course.points[i][1] + sign * half[i] : y]);
    const lines = [narrow(a, -1), narrow(b, 1)];
    return { ...town, water: [{ ...river, course: { ...river.course, halfWidth: half }, banks: lines, area: [[...lines[0], ...lines[1].slice().reverse(), lines[0][0]]] }] };
  };

  it.each(PAINTS)("freezes the banks of a river in winter in %s, and not in the other seasons", (paint) => {
    // Bug: a winter that leaves the river's banks as open as in summer, or one paint that has no margin.
    expect(margins({ season: "winter" }, testTown(), paint).length).toBeGreaterThan(0);
    for (const season of ["spring", "summer", "autumn"] as Season[]) expect(margins({ season }, testTown(), paint)).toHaveLength(0);
  });

  it.each(["ice", "lava"] as WaterKind[])("lays no frozen margin on water that is already %s", (water) => {
    // Bug: a margin drawn on ice, or on lava, where it is a pale rim on a river of fire.
    expect(margins({ season: "winter", water }).length).toBe(0);
    expect(margins({ season: "winter", water: "water" }).length).toBeGreaterThan(0);
  });

  it("is wider on a lake than on a narrow river, and wider on a wide river than a narrow one", () => {
    // Bug: one margin for all, so a still lake freezes no more than a brook that runs.
    const winter = { season: "winter" } as const;
    const lake = widest(margins(winter, withWater("lake")));
    const stream = widest(margins(winter, withWater("stream")));
    const river = widest(margins(winter, withWater("river")));
    expect(stream).toBeGreaterThan(0);
    expect(lake).toBeGreaterThan(river);
    expect(river).toBeGreaterThanOrEqual(stream);
  });

  it("freezes a lake's bank too, and keeps the margin on the water side of its edge", () => {
    // Bug: a margin only along a river's course, or one that is clipped to nothing and spills onto the land.
    const ops = margins({ season: "winter" }, withWater("lake"));
    expect(ops.length).toBeGreaterThan(0);
    for (const op of ops) expect(subpathsOf(op.clip ?? op.shape).length).toBeGreaterThan(0);
  });

  it("is frost-white against the dark water of night, and a pale blue by day", () => {
    // Bug: a day-blue margin on a night sheet, dull against dark ice.
    const lum = (c: Rgb) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    expect(lum(frostOf({ season: "winter", light: "night" }))).toBeGreaterThan(lum(frostOf({ season: "winter", light: "day" })));
    expect(margins({ season: "winter", light: "night" }).length).toBeGreaterThan(0);
  });
});

describe("spring is fresher than summer", () => {
  const woodTown = (): TownModel => {
    const town = testTown();
    const trees: number[] = [];
    for (let gx = 0; gx < 8; gx++) for (let gy = 0; gy < 8; gy++) trees.push(100 + gx * 7, -60 + gy * 7, 4, 0, 1e9, 0);
    return { ...town, outskirts: { ...town.outskirts, trees } };
  };
  const blossomOf = (season: Season) => moodSpec({ ...DEFAULT_MOOD, season }, HAND_SPECS.quill).pigment("blossom");
  const fillsOf = (scene: InkScene) => scene.layers.wash.flatMap((op) => (op.t === "fill" ? [op] : []));
  const paths = (ops: readonly Op[], rgb: Rgb) => ops.reduce((sum, op) => sum + (op.t === "fill" && same(op.rgb, rgb) ? op.shape.starts.length : 0), 0);

  it("lays a meadow that is lighter and yellower-green than summer's, in the ground and in the field strips", () => {
    // Bug: spring as a faint tint of summer, so a spring sheet reads as a summer one.
    const lush = (season: Season) => moodSpec({ ...DEFAULT_MOOD, season }, HAND_SPECS.surveyor).ground.lush;
    const lum = (c: Rgb) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    expect(lum(lush("spring"))).toBeGreaterThan(lum(lush("summer")) + 8);
    expect(lush("spring")[1] - lush("spring")[2]).toBeGreaterThan(lush("summer")[1] - lush("summer")[2] + 12);
    const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
    const meadow = (season: Season) => {
      const image = groundWash(testTown(), 1, sheet, PAINT_SPECS.flat, moodSpec({ ...DEFAULT_MOOD, season }, HAND_SPECS.surveyor));
      if (!image) throw new Error("expected an image");
      let green = 0;
      for (let i = 0; i < image.rgba.length; i += 4) green += image.rgba[i + 1] - image.rgba[i + 2];
      return green / (image.rgba.length / 4);
    };
    expect(meadow("spring")).toBeGreaterThan(meadow("summer") + 6);
    // A field part sown: spring lays its strips green and stronger.
    const sown = testTown();
    const town: TownModel = { ...sown, outskirts: { ...sown.outskirts, fields: sown.outskirts.fields.map((f) => ({ ...f, shade: 0.55 })) } };
    const green = (season: Season) => {
      const rgb = moodSpec({ ...DEFAULT_MOOD, season }, HAND_SPECS.surveyor).pigment("green");
      return fillsOf(draw("surveyor", "flat", { season }, town, 600)).filter((op) => same(op.rgb, rgb) && Math.abs(op.alpha - 0.42) < 0.005).length;
    };
    expect(green("spring")).toBeGreaterThan(0);
    expect(green("summer")).toBe(0);
  });

  it("puts a good share of the woods' crowns in blossom, and none in summer", () => {
    // Bug: blossom on one crown in six, lost in the green; or blossom in summer.
    const share = (season: Season) => {
      const scene = draw("quill", "flat", { season }, woodTown());
      const crowns = scene.layers.wash.reduce((sum, op) => sum + (op.t === "fill" && op.alpha === 0.7 ? op.shape.starts.length : 0), 0);
      return paths(scene.layers.wash, blossomOf(season)) / crowns;
    };
    expect(share("spring")).toBeGreaterThan(0.28);
    expect(share("spring")).toBeLessThan(0.6);
    expect(share("summer")).toBe(0);
  });

  it("puts a good share of the standing trees in blossom too, and none in summer", () => {
    // Bug: the monk's and the lone trees left green in spring, so only the woods bloom.
    const crowns = (season: Season) => {
      const spec = moodSpec({ ...DEFAULT_MOOD, season }, HAND_SPECS.monk);
      const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
      const list = createOpList();
      const brush = createBrush(PAINT_SPECS.flat, spec, sheet);
      const pen = createPen(spec.hand, sheet);
      for (let key = 1; key <= 80; key++) proceduralFurniture.tree(pen, brush, 100, 100, 9, "standing", key * 7919, spec);
      brush.flush(list);
      // A standing crown is one wash of three lobes: count washes, not paths.
      const rgb = spec.pigment("blossom");
      return list.layers.wash.filter((op) => op.t === "fill" && same(op.rgb, rgb)).length / 80;
    };
    expect(crowns("spring")).toBeGreaterThan(0.25);
    expect(crowns("spring")).toBeLessThan(0.6);
    expect(crowns("summer")).toBe(0);
  });
});
