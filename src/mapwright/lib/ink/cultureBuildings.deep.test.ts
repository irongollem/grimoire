import { describe, expect, it } from "vitest";
import {
  GENERATOR_CULTURE_HOOK,
  crownScale,
  chunkyRing,
  culturePart,
  frameAt,
  leafOf,
  leafVeins,
  ringFrame,
  roundedRing,
  slabOf,
  squaredRing,
} from "@/mapwright/lib/ink/cultureBuildings";
import { house, outlines, plan, rect, townWith, SIZE } from "@/mapwright/lib/ink/cultureTestKit";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { buildScene } from "@/mapwright/lib/ink/scene";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { Furniture, InkScene } from "@/mapwright/lib/ink/types";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { townAt } from "@/mapwright/lib/town/view";
import { CULTURES, DEFAULT_MOOD, HANDS, PAINTS, type Culture, type Hand, type InkOptions, type Paint } from "@/mapwright/public/ink";
import { NEVER } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";

const OTHERS = CULTURES.filter((culture) => culture !== "human");

/** FNV-1a over the ops of the layers that hold the roofs and the linework, glyphs left out (lettering is another pass). */
function digest(scene: InkScene): string {
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    h = Math.imul(h ^ (n & 0xffff), 0x01000193);
    h = Math.imul(h ^ ((n >>> 16) & 0xffff), 0x01000193);
  };
  const walk = (value: unknown): void => {
    if (typeof value === "number") mix(Math.round(value * 1000));
    else if (typeof value === "string") for (let i = 0; i < value.length; i++) mix(value.charCodeAt(i));
    else if (typeof value === "boolean") mix(value ? 1 : 2);
    else if (value instanceof Float32Array || value instanceof Uint32Array) for (let i = 0; i < value.length; i++) mix(Math.round(value[i] * 1000));
    else if (Array.isArray(value)) {
      mix(value.length);
      value.forEach(walk);
    } else if (value && typeof value === "object") {
      for (const key of Object.keys(value).sort()) {
        for (let i = 0; i < key.length; i++) mix(key.charCodeAt(i));
        walk((value as Record<string, unknown>)[key]);
      }
    }
  };
  for (const layer of ["ink", "wash"] as const) walk(scene.layers[layer].filter((op) => op.t !== "glyph"));
  return (h >>> 0).toString(16);
}

function sceneOf(hand: Hand, paint: Paint, culture: Culture, over: Partial<InkOptions> = {}, t = 1): InkScene {
  const options = { hand, paint, culture, decline: "none", mood: DEFAULT_MOOD, units: "feet", labels: true, furniture: true, pins: [], title: {}, ...over } as InkOptions;
  return buildScene({ model: testTown(), t, view: TEST_VIEW, size: SIZE, seed: TEST_SEED, options, measure: fakeMeasurer });
}

/** Recorded from the renderer before cultures existed (testTown at t 1): the human look is what a recipe without a culture draws. */
const BEFORE_CULTURES: Record<string, string> = {
  "surveyor/watercolour": "d0cbc809",
  "surveyor/flat": "b85f9699",
  "surveyor/ink": "c299f845",
  "quill/watercolour": "2a0b683f",
  "quill/flat": "130ff0fb",
  "quill/ink": "1a30e653",
  "monk/watercolour": "e1e3352f",
  "monk/flat": "a23fa647",
  "monk/ink": "bfacb307",
};

/** Degrees turned at each vertex of a closed polygon given as x,y pairs. */
function turns(pts: readonly number[]): number[] {
  const n = pts.length / 2;
  return Array.from({ length: n }, (_, i) => {
    const [px, py] = [pts[2 * ((i + n - 1) % n)], pts[2 * ((i + n - 1) % n) + 1]];
    const [qx, qy] = [pts[2 * i], pts[2 * i + 1]];
    const [rx, ry] = [pts[2 * ((i + 1) % n)], pts[2 * ((i + 1) % n) + 1]];
    const a = Math.atan2(qy - py, qx - px);
    const b = Math.atan2(ry - qy, rx - qx);
    let d = Math.abs(b - a);
    if (d > Math.PI) d = 2 * Math.PI - d;
    return (d * 180) / Math.PI;
  });
}

const rotated = (ring: Point[], angle: number, about: Point = [0, 0]): Point[] =>
  ring.map(([x, y]): Point => [about[0] + (x - about[0]) * Math.cos(angle) - (y - about[1]) * Math.sin(angle), about[1] + (x - about[0]) * Math.sin(angle) + (y - about[1]) * Math.cos(angle)]);

describe("the human culture", () => {
  it.each(HANDS.flatMap((hand) => PAINTS.map((paint) => [hand, paint] as const)))("draws %s in %s as the renderer did before cultures existed", (hand, paint) => {
    // Bug: a culture's shape, colour or yard leaking into the default one: every old map redrawn.
    expect(digest(sceneOf(hand, paint, "human"))).toBe(BEFORE_CULTURES[`${hand}/${paint}`]);
  });

  it.each(OTHERS.flatMap((culture) => HANDS.flatMap((hand) => PAINTS.map((paint) => [culture, hand, paint] as const))))(
    "draws %s differently from the human one in %s, %s",
    (culture, hand, paint) => {
      // Bug: the culture dropped on the way to the roofs, so every people builds alike, in one hand or one paint.
      expect(digest(sceneOf(hand, paint, culture))).not.toBe(BEFORE_CULTURES[`${hand}/${paint}`]);
    },
  );

  it("names where the generator reads the culture later", () => {
    // Bug: the hook lost, so round 2 has nowhere to start.
    expect(GENERATOR_CULTURE_HOOK).toBe("lib/town/generate.ts");
  });
});

describe("a dwarven footprint", () => {
  it("is squared: every corner of a skewed footprint turns a right angle, along the building's own angle", () => {
    // Bug: the footprint's own wobbly quadrilateral drawn as it stands, so a dwarven hall has crooked corners.
    const skew: Point[] = [[0, 0], [20, 1.5], [19.2, 9], [-0.4, 8.2]];
    const turned = rotated(skew, 0.5);
    const squared = squaredRing(turned);
    expect(squared).toHaveLength(4);
    const flatPts = squared.flat();
    for (const angle of turns(flatPts)) expect(angle).toBeCloseTo(90, 3);
    const g = ringFrame(turned);
    for (let i = 0; i < 4; i++) {
      const [a, b] = [squared[i], squared[(i + 1) % 4]];
      const along = Math.abs((b[0] - a[0]) * g.ux + (b[1] - a[1]) * g.uy);
      const across = Math.abs((b[1] - a[1]) * g.ux - (b[0] - a[0]) * g.uy);
      expect(Math.min(along, across)).toBeLessThan(1e-6);
    }
  });

  it("leaves a rectangle's own corners and an L's unsquared outline alone", () => {
    // Bug: a rectangle moved by a float, which shifts its party-wall edges off the neighbour's; or a hollow L filled in.
    const own = rect(3, 4, 17, 12);
    expect(squaredRing(own)).toEqual(own);
    const ell: Point[] = [[0, 0], [20, 0], [20, 6], [8, 6], [8, 20], [0, 20]];
    expect(squaredRing(ell)).toEqual(ell);
  });

  it.each(["surveyor", "quill", "monk"] as const)("draws the hand's wobbly %s outline as a ruled rectangle: crisp, every corner a right angle", (hand) => {
    // Bug: the hand's wobble and corner jitter put on stone, so a dwarven wall is as shaky as a thatched one.
    const skew = rotated([[0, 0], [24, 1], [23.5, 10], [0.4, 9]], 0.3, [0, 0]);
    const town = townWith(house("b1", skew));
    const { spy } = plan("dwarven", { hand: hand === "monk" ? "quill" : hand, town });
    const [outline] = outlines(spy);
    expect(outline).toBeDefined();
    expect(outline).toHaveLength(8);
    for (const angle of turns(outline)) expect(angle).toBeCloseTo(90, 2);
    // The human outline of the same house is not.
    const human = outlines(plan("human", { hand: hand === "monk" ? "quill" : hand, town }).spy)[0];
    expect(turns(human).some((angle) => Math.abs(angle - 90) > 1)).toBe(true);
  });

  it("roofs in a flat slab: a parapet and a step on a large house, coursed stone on its rim, and no ridge", () => {
    // Bug: a gabled roof kept under a stone name.
    const big = townWith(house("b1", rect(0, 0, 24, 12)));
    const { spy } = plan("dwarven", { town: big });
    const roof = spy.calls.filter((c) => c.stroke.id === "building-roof");
    expect(roof.filter((c) => c.kind === "edges" && c.closed)).toHaveLength(2);
    expect(roof.filter((c) => c.kind === "tick").length).toBeGreaterThan(6);
    const small = townWith(house("b1", rect(0, 0, 2.6, 2)));
    expect(spy.calls.length).toBeGreaterThan(0);
    const smallRoof = plan("dwarven", { town: small }).spy.calls.filter((c) => c.stroke.id === "building-roof" && c.kind === "edges");
    expect(smallRoof).toHaveLength(1);
  });

  it("keeps the slab's parapet and step inside the footprint, and the courses on its rim", () => {
    // Bug: a parapet drawn past the wall, over the street.
    const ring = rotated(rect(0, 0, 24, 12), 0.7);
    const slab = slabOf(ring, 3.8, 5, false);
    for (const p of [...slab.parapet, ...slab.step]) expect(pointInRing(ring, p[0], p[1])).toBe(true);
    expect(slab.courses.length).toBeGreaterThan(4);
    for (const [outer, inner] of slab.courses) {
      expect(pointInRing(ring, inner[0], inner[1])).toBe(true);
      expect(Math.hypot(outer[0] - inner[0], outer[1] - inner[1])).toBeGreaterThan(0.1);
    }
  });
});

describe("an elven footprint", () => {
  it("is a gable drawn in to a point at both ends: straight eaves along the length, a sharp tip at each end", () => {
    // Bug: the roof a falling leaf, two arcs bulging the whole length, so the house reads as a leaf and not a house.
    const ring = rect(0, 0, 24, 8);
    const { ring: leaf, ridge } = leafOf(ring, 6);
    expect(leaf).toHaveLength(10);
    const angles = turns(leaf.flat());
    const tipAt = ridge.map((p) => leaf.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9));
    for (const i of tipAt) {
      expect(angles[i]).toBeGreaterThan(50);
    }
    expect(Math.min(...tipAt.map((i) => angles[i]))).toBeGreaterThanOrEqual(Math.max(...angles.filter((_, j) => !tipAt.includes(j))) - 1e-9);
    // Four corners of the eaves lie on the footprint's long sides, and a tip on each end.
    expect(leaf.filter(([, y]) => Math.abs(y) < 1e-9 || Math.abs(y - 8) < 1e-9)).toHaveLength(4);
    expect(ridge.map((p) => [Math.round(p[0]), Math.round(p[1])])).toEqual([[0, 4], [24, 4]]);
    for (const p of ridge) expect(leaf.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9)).toBe(true);
  });

  it("stays inside the footprint it was cut from, long or squat, at any angle", () => {
    // Bug: a leaf that bulges past its lot, onto the road or into the next house.
    for (const [w, d, angle] of [[24, 8, 0], [12, 10, 0.4], [10, 10, 1.1], [6, 6, 2.2], [18, 5, 0.9]] as const) {
      const ring = rotated(rect(0, 0, w, d), angle);
      for (const steps of [2, 4, 6]) {
        const { ring: leaf } = leafOf(ring, steps);
        for (const [x, y] of leaf) {
          const g = ringFrame(ring);
          const inside = pointInRing(ring, x, y) || nearestOnSegment(ring[0], ring[1], x, y).distance < 1e-6 || ring.some((p, i) => nearestOnSegment(p, ring[(i + 1) % 4], x, y).distance < 1e-6);
          expect(inside).toBe(true);
          expect(Math.abs(g.hl)).toBeGreaterThan(0);
        }
      }
    }
  });

  it("runs a squat footprint's roof along its length as well, and keeps its corners as walls", () => {
    // Bug: a squat footprint's leaf turned to a diagonal, tips at corners: the roof reads as a tree crown with no wall.
    const square = rect(0, 0, 10, 9);
    const roof = leafOf(square, 6);
    expect(roof.ridge.map((p) => [Math.round(p[0]), Math.round(p[1] * 10) / 10])).toEqual([[0, 4.5], [10, 4.5]]);
    for (const corner of square) expect(roof.ring.some((p) => Math.hypot(p[0] - corner[0], p[1] - corner[1]) < 1e-9)).toBe(false);
  });

  it("draws the leaf's outline in the plan, with the ridge along its axis, and the hand's shade on one side", () => {
    // Bug: the leaf computed and never drawn, or drawn over the old rectangle.
    const town = townWith(house("b1", rect(0, 0, 24, 8)));
    const { spy } = plan("elven", { town });
    const [outline] = outlines(spy);
    expect(outline.length / 2).toBe(10);
    expect(spy.calls.some((c) => c.kind === "tick" && c.stroke.id === "building-roof")).toBe(true);
  });

  it("puts veins inside the leaf, on a long house and a squat one, at any angle", () => {
    // Bug: a vein ending in the air past the roof's pointed end, where the leaf narrows faster than a parabola.
    for (const [w, d, angle] of [[24, 8, 0], [10, 9, 0.7], [6, 6, 2.2], [18, 5, 0.9]] as const) {
      const { ring: leaf, ridge } = leafOf(rotated(rect(0, 0, w, d), angle), 6);
      const veins = leafVeins(leaf, ridge[1][0] - ridge[0][0], ridge[1][1] - ridge[0][1]);
      expect(veins).toHaveLength(8);
      for (const [a, b] of veins) for (const [x, y] of [a, b]) expect(pointInRing(leaf, x, y) || leaf.some((p) => Math.hypot(p[0] - x, p[1] - y) < 1e-6)).toBe(true);
    }
  });

  it("is not drawn as a leaf under a specks's size: a hut a few units across keeps its ring", () => {
    // Bug: a twelve-point leaf on a house two units long, which is a blot.
    const tiny = rect(0, 0, 4, 3);
    expect(culturePart("elven", { ring: tiny, ridge: [[0, 1.5], [4, 1.5]] }, 2).ring).toEqual(tiny);
    expect(culturePart("elven", { ring: tiny, ridge: [[0, 1.5], [4, 1.5]] }, 6).ring.length).toBeGreaterThan(4);
  });
});

describe("a halfling footprint", () => {
  it("has rounded corners: no corner turns more than a few tens of degrees", () => {
    // Bug: a rounded roof asked for and the sharp rectangle drawn.
    const round = roundedRing(rect(0, 0, 20, 12), false);
    expect(round.length).toBeGreaterThan(16);
    for (const angle of turns(round.flat())) expect(angle).toBeLessThan(40);
    const coarse = roundedRing(rect(0, 0, 8, 6), true);
    for (const angle of turns(coarse.flat())) expect(angle).toBeLessThan(50);
  });

  it("stays inside its rectangle", () => {
    // Bug: a rounding that overshoots the footprint's side by the radius.
    const ring = rotated(rect(0, 0, 20, 12), 0.6);
    for (const [x, y] of roundedRing(ring, false)) {
      const near = ring.some((p, i) => nearestOnSegment(p, ring[(i + 1) % 4], x, y).distance < 1e-6);
      expect(near || pointInRing(ring, x, y)).toBe(true);
    }
  });

  it("is drawn with its rounded outline in the plan, with no sharp corner on any house", () => {
    // Bug: the rounding applied to the wash and not the outline, so the ink keeps square corners.
    const { spy } = plan("halfling");
    const all = outlines(spy);
    expect(all.length).toBeGreaterThan(5);
    for (const outline of all) for (const angle of turns(outline)) expect(angle).toBeLessThan(60);
  });
});

describe("every culture in plan", () => {
  it.each(OTHERS)("draws as many houses as the human plan does: %s changes how, never which", (culture) => {
    // Bug: a house dropped or doubled by a shape that failed to build.
    const count = (c: Culture) => outlines(plan(c).spy).length;
    expect(count(culture)).toBe(count("human"));
    expect(count("human")).toBeGreaterThan(8);
  });

  it.each(OTHERS)("draws no %s house that is not born yet, however the model was cut", (culture) => {
    // Bug: a house drawn before its day because the shape pass walked every building.
    const early = plan(culture, { town: townAt(testTown(), 0.3), t: 0.3 });
    const fixture = testTown();
    const bornByNow = fixture.buildings.reduce((n, b) => n + (b.born <= 0.3 ? 1 : 0), 0);
    const wings = fixture.buildings.flatMap((b) => b.parts).filter((p) => p.born <= 0.3).length;
    expect(outlines(early.spy).length).toBe(wings);
    expect(bornByNow).toBeLessThan(fixture.buildings.length);
  });

  it.each(CULTURES)("draws %s twice the same", (culture) => {
    // Bug: a counter keyed by draw order, so the second drawing of a grown town differs.
    expect(sceneOf("quill", "watercolour", culture)).toEqual(sceneOf("quill", "watercolour", culture));
  });
});

describe("the trees of an elven town", () => {
  it("draws a share of the crowns larger, from their place, and only for elves", () => {
    // Bug: the great crowns drawn for every people, or for none.
    const sizes = (culture: Culture) => Array.from({ length: 600 }, (_, i) => crownScale(culture, 11, i * 7.3, (i * 13) % 211));
    const elven = sizes("elven");
    const share = elven.filter((s) => s > 1).length / elven.length;
    expect(share).toBeGreaterThan(0.35);
    expect(share).toBeLessThan(0.55);
    for (const culture of ["human", "dwarven", "halfling"] as const) expect(sizes(culture).every((s) => s === 1)).toBe(true);
    expect(crownScale("elven", 11, 40.1, 7.7)).toBe(crownScale("elven", 11, 40.1, 7.7));
  });

  it("makes the crowns of the town's own trees larger in the plan", () => {
    // Bug: crownScale written and not used by the tree pass.
    const crowns = (culture: Culture) => {
      const radii: number[] = [];
      const furniture: Furniture = { ...proceduralFurniture, tree: (_pen, _brush, _x, _y, r) => radii.push(r) };
      const town = testTown();
      town.outskirts.trees = Array.from({ length: 40 }, (_, i) => [-150 + 7 * i, -120 + ((i * 37) % 60), 4, 0, NEVER, 1]).flat();
      town.buildings = [];
      plan(culture, { town, furniture });
      return radii;
    };
    const human = crowns("human");
    const elven = crowns("elven");
    expect(elven).toHaveLength(human.length);
    expect(human.length).toBeGreaterThan(20);
    expect(elven.reduce((s, r) => s + r, 0)).toBeGreaterThan(human.reduce((s, r) => s + r, 0) * 1.1);
    expect(crowns("dwarven")).toEqual(human);
  });
});

describe("a leaf roof under a night's lit windows", () => {
  it("lights windows only on the leaf of the house they belong to", () => {
    // Bug: a window lit on the old rectangle's corner, in the air beside the leaf that replaced it.
    const night = { ...DEFAULT_MOOD, light: "night" as const };
    const scene = sceneOf("quill", "watercolour", "elven", { mood: night, labels: false, furniture: false });
    const model = testTown();
    const lit = moodSpec(night, HAND_SPECS.quill).lit.window;
    const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
    const windows = scene.layers.ink.flatMap((op) => (op.t === "discs" && !op.outline && op.rgb[0] === lit[0] && op.rgb[1] === lit[1] && op.alpha > 0.9 ? Array.from({ length: op.xyr.length / 3 }, (_, i): Point => [op.xyr[3 * i], op.xyr[3 * i + 1]]) : []));
    expect(windows.length).toBeGreaterThan(2);
    const leaves = model.buildings.map((b) => {
      const long = Math.max(...b.parts[0].ring.map((p, i) => Math.hypot(b.parts[0].ring[(i + 1) % 4][0] - p[0], b.parts[0].ring[(i + 1) % 4][1] - p[1]))) * sheet.k;
      return culturePart("elven", b.parts[0], long).ring.map(([x, y]): Point => [sheet.x(x), sheet.y(y)]);
    });
    for (const [x, y] of windows) expect(leaves.some((ring) => pointInRing(ring, x, y) || ring.some((p) => Math.hypot(p[0] - x, p[1] - y) < 2))).toBe(true);
    void frameAt;
  });
});

/** Area of a closed polygon given as x,y pairs. */
const areaOfFlat = (pts: readonly number[]): number => {
  let sum = 0;
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) sum += pts[2 * i] * pts[2 * ((i + 1) % n) + 1] - pts[2 * ((i + 1) % n)] * pts[2 * i + 1];
  return Math.abs(sum) / 2;
};

describe("a dwarven house is blocky", () => {
  it("is drawn wider and squarer than the model's footprint, never smaller, and no more than a bound larger", () => {
    // Bug: the dwarven footprint only squared, so a long thin hall still reads as a human cottage on a phone.
    const town = townWith(house("b1", rect(0, 0, 24, 7)));
    const human = areaOfFlat(outlines(plan("human", { town }).spy)[0]);
    const dwarven = areaOfFlat(outlines(plan("dwarven", { town }).spy)[0]);
    expect(dwarven / human).toBeGreaterThan(1.2);
    expect(dwarven / human).toBeLessThan(1.8);
    const g = ringFrame(chunkyRing(rect(0, 0, 24, 7)));
    expect(g.hs / g.hl).toBeGreaterThan(7 / 24 + 0.05);
  });

  it("keeps a speck's footprint as the model has it, and a skewed L alone", () => {
    // Bug: a hut two units long grown into a blot, or a hollow L filled in.
    const hut = rect(0, 0, 2, 1);
    const part = { ring: hut, ridge: [hut[0], hut[1]] as [Point, Point] };
    expect(culturePart("dwarven", part, 2.4).ring).toEqual(hut);
    expect(areaOfFlat(culturePart("dwarven", { ...part, ring: rect(0, 0, 20, 7) }, 40).ring.flat())).toBeGreaterThan(20 * 7 * 1.2);
    const ell: Point[] = [[0, 0], [20, 0], [20, 6], [8, 6], [8, 20], [0, 20]];
    expect(chunkyRing(ell)).toEqual(ell);
  });

  it("draws a heavier outline than the human house, from the smallest hall", () => {
    // Bug: the thick stone line applied to the large halls only, so the town reads thin from afar.
    const weight = (culture: Culture, ring: Point[]) => {
      const { spy } = plan(culture, { town: townWith(house("b1", ring)) });
      return spy.calls.filter((c) => c.kind === "edges" && c.closed && c.stroke.id === "building")[0].stroke.weight as number;
    };
    expect(weight("dwarven", rect(0, 0, 1.8, 1.2))).toBeGreaterThan(weight("human", rect(0, 0, 1.8, 1.2)));
    expect(weight("dwarven", rect(0, 0, 24, 7))).toBeGreaterThanOrEqual(weight("human", rect(0, 0, 24, 7)));
  });

  it("darkens the slab's rim: one path round the wall and back round the parapet, so the middle is left clear", () => {
    // Bug: the parapet ruled and nothing under it, so the flat roof has no dark rim.
    const slab = slabOf(rect(0, 0, 24, 12), 3.8, 5, false);
    for (const [x, y] of slab.rim) expect(x >= -1e-9 && x <= 24 + 1e-9 && y >= -1e-9 && y <= 12 + 1e-9).toBe(true);
    // The wall goes round one way and the parapet the other: the rim's signed area is the band's, not the whole.
    const signed = (ring: Point[]) => ring.reduce((sum, [x, y], i) => sum + (x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * y), 0) / 2;
    const band = Math.abs(signed(rect(0, 0, 24, 12))) - Math.abs(signed(slab.parapet));
    expect(Math.abs(signed(slab.rim))).toBeCloseTo(band, 6);
    expect(slab.joints.length).toBeGreaterThan(6);
    for (const [a, b] of slab.joints) for (const [x, y] of [a, b]) expect(pointInRing(slab.parapet, x, y) || Math.abs(x - 0) < 24).toBe(true);
    expect(slabOf(rect(0, 0, 24, 12), 3.8, 5, true).joints).toHaveLength(0);
  });
});

describe("an elven house has a body under its leaf", () => {
  it("draws the walls' outline beside the leaf's, enclosing it, for every house the leaf roofs", () => {
    // Bug: the leaf drawn alone, so the house is a scattered leaf with no walls under it.
    const town = townWith(house("b1", rect(0, 0, 24, 8)), house("b2", rect(40, 0, 52, 12)));
    const bodies = (culture: Culture) => plan(culture, { town }).spy.calls.filter((c) => c.kind === "edges" && c.closed && c.stroke.id === "building-body");
    expect(bodies("human")).toHaveLength(0);
    expect(bodies("dwarven")).toHaveLength(0);
    expect(bodies("halfling")).toHaveLength(0);
    const body = bodies("elven");
    expect(body).toHaveLength(2);
    const leaf = outlines(plan("elven", { town }).spy);
    expect(areaOfFlat(body[0].pts)).toBeGreaterThan(areaOfFlat(leaf[0]) * 1.15);
  });

  it("leaves a speck without a body, as it has no leaf", () => {
    // Bug: a walled outline round a hut two units long.
    const town = townWith(house("b1", rect(0, 0, 0.6, 0.5)));
    expect(plan("elven", { town }).spy.calls.filter((c) => c.stroke.id === "building-body")).toHaveLength(0);
  });
});
