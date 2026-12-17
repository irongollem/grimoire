import { describe, expect, it } from "vitest";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { axisOf, inkRoofs, partyWalls, roofTone, shadedHalf } from "@/mapwright/lib/ink/inkRoofs";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { createBrush, nullBrush } from "@/mapwright/lib/ink/brush";
import { createPen } from "@/mapwright/lib/ink/pen";
import { createOpList, spyPen, subpathsOf } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { PIGMENTS, PAPER } from "@/mapwright/lib/ink/palette";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { Furniture, Op } from "@/mapwright/lib/ink/types";
import { townAt } from "@/mapwright/lib/town/view";
import type { Building, TownModel } from "@/mapwright/public/town";
import { NEVER } from "@/mapwright/public/town";
import type { Hand, Paint } from "@/mapwright/public/ink";
import type { Point, View } from "@/mapwright/public/types";

const SIZE = { width: 1600, height: 1131 };

interface Run {
  hand: Hand;
  paint: Paint;
  t: number;
  view: View;
  town: TownModel;
  quality: "draft" | "final";
  furniture: Furniture;
  real: boolean;
}

function run(over: Partial<Run> = {}) {
  const o: Run = {
    hand: "surveyor",
    paint: "watercolour",
    t: 1,
    view: TEST_VIEW,
    town: fixture(),
    quality: "final",
    furniture: proceduralFurniture,
    real: true,
    ...over,
  };
  const sheet = makeSheet(o.view, SIZE, TEST_SEED);
  const hand = HAND_SPECS[o.hand];
  const spy = spyPen();
  const pen = o.real ? createPen(hand, sheet) : spy;
  const brush = o.real ? createBrush(PAINT_SPECS[o.paint], hand, sheet) : nullBrush;
  const list = createOpList();
  inkRoofs({ town: townAt(o.town, o.t), t: o.t, sheet, hand, pen, brush, furniture: o.furniture, quality: o.quality }, list);
  return { list, spy, sheet };
}

const fills = (ops: Op[]) => ops.flatMap((op) => (op.t === "fill" ? [op] : []));
const sameRgb = (a: readonly number[], b: readonly number[]) => a.every((v, i) => v === b[i]);

function house(id: string, x0: number, y0: number, x1: number, y1: number, zone: Building["zone"] = "core"): Building {
  const mid = (y0 + y1) / 2;
  return {
    id,
    born: 0,
    lot: `lot-${id}`,
    use: "house",
    zone,
    shade: 0.5,
    parts: [
      {
        born: 0,
        role: "house",
        ring: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
        ridge: [[x0, mid], [x1, mid]],
      },
    ],
  };
}

/** The shared town with a small wood and a lone tree of its own, so shadows from trees are on the sheet. */
function fixture(): TownModel {
  const town = testTown();
  const trees = [150, -110, 4, 0, NEVER, 0, 157, -108, 4, 0, NEVER, 0, -60, 130, 3, 0, NEVER, 1];
  return { ...town, outskirts: { ...town.outskirts, trees } };
}

function bare(buildings: Building[], trees: number[] = []): TownModel {
  const town = testTown();
  return {
    ...town,
    buildings,
    landmarks: [],
    lots: [],
    outskirts: { ...town.outskirts, trees },
  };
}

describe("party walls", () => {
  it("skips the wall two abutting houses share and keeps every wall of a detached one", () => {
    const { spy } = run({ real: false });
    const edges = spy.calls.filter((c) => c.kind === "edges" && c.stroke.id === "building");
    const [first, second, third] = edges;
    // Houses 1 and 2 share x = -42: edge 1 (east) of the first, edge 3 (west) of the second.
    expect(first.skip?.[1]).toBe(true);
    expect(second.skip?.[3]).toBe(true);
    expect(third.skip?.every((s) => !s)).toBe(true);
    expect(first.skip?.filter(Boolean)).toHaveLength(1);
  });

  it("reads a gap of 0.3 m as a party wall and a gap of 5 m as two houses", () => {
    const ring = (x0: number, x1: number): Point[] => [[x0, 0], [x1, 0], [x1, 10], [x0, 10]];
    const tight = partyWalls([{ ring: ring(0, 10) }, { ring: ring(10.3, 20) }]);
    const loose = partyWalls([{ ring: ring(0, 10) }, { ring: ring(15, 25) }]);
    expect(tight[0][1]).toBe(true);
    expect(loose[0].some(Boolean)).toBe(false);
  });
});

describe("roof shading", () => {
  const rotated: Point[] = [[-1, -6], [3, -6], [3, 6], [-1, 6]].map(([x, y]) => [x * 0.866 - y * 0.5, x * 0.5 + y * 0.866]);

  const mean = (ring: Point[]) => [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];

  it("puts the shade of a turned rectangle on the far side of its ridge", () => {
    const along: [Point, Point] = [
      [(rotated[0][0] + rotated[3][0]) / 2, (rotated[0][1] + rotated[3][1]) / 2],
      [(rotated[1][0] + rotated[2][0]) / 2, (rotated[1][1] + rotated[2][1]) / 2],
    ];
    const shade = shadedHalf(rotated, axisOf(rotated, along));
    const [mx, my] = mean(shade);
    const mid = [(along[0][0] + along[1][0]) / 2, (along[0][1] + along[1][1]) / 2];
    // Light is toward (-0.62, -0.78): the shaded half lies on the other side of the ridge.
    expect((mx - mid[0]) * -0.62 + (my - mid[1]) * -0.78).toBeLessThan(0);
    expect(shade.length).toBeGreaterThanOrEqual(4);
  });

  it("shades the south half of an apse whose ridge runs along its base", () => {
    const apse: Point[] = [[56, -43], [62, -41], [65, -36], [62, -31], [56, -29]];
    const axis = axisOf(apse, [[56, -43], [56, -29]]);
    expect(axis.boundary).toBe(true);
    const shade = shadedHalf(apse, axis);
    expect(shade.length).toBeGreaterThanOrEqual(3);
    expect(shade.every(([, y]) => y >= -36 - 1e-6)).toBe(true);
    expect(shade.some(([, y]) => y > -31 - 1e-6)).toBe(true);
  });

  it("draws one translucent shade fill in ink for the surveyor and hatching only for the quill", () => {
    const surveyor = run({ real: true });
    const shade = fills(surveyor.list.layers.ink).filter((op) => !op.erase);
    // One for every house together, then one for each shaded part of the temple, drawn one after another.
    expect(shade).toHaveLength(3);
    expect(shade[0].shape.starts.length).toBeGreaterThanOrEqual(8);
    expect(shade.every((op) => op.alpha < 0.5)).toBe(true);

    const hatchOf = (hand: Hand) =>
      run({ hand, real: false }).spy.calls.filter((c) => c.kind === "tick" && c.stroke.id === "building-roof" && c.stroke.weight === 0);
    expect(hatchOf("surveyor").length).toBe(0);
    expect(hatchOf("quill").length).toBeGreaterThan(10);
  });
});

describe("how much of a roof is drawn", () => {
  const town = bare([house("a", 0, 0, 12, 8), house("b", 40, 0, 52, 8)]);
  const roofTicks = (width: number, hand: Hand = "quill") =>
    run({ hand, real: false, town, view: { cx: 26, cy: 4, width } }).spy.calls.filter((c) => c.stroke.id === "building-roof");

  it("gives a footprint of 5 units or more its hips, hatching and ridge", () => {
    expect(roofTicks(420).length).toBeGreaterThan(8);
  });

  it("gives one under 5 units a hair ridge alone: no hatch, no hips", () => {
    // 12 m at 0.4 u per metre is 4.8 u.
    const ticks = roofTicks(4000);
    expect(ticks).toHaveLength(2);
    expect(ticks.every((c) => c.stroke.weight === 0)).toBe(true);
  });

  it("gives one under 2.5 units a wash and an outline and no roof lines at all", () => {
    expect(roofTicks(10000)).toHaveLength(0);
  });
});

describe("batching", () => {
  it("lays 8,000 houses in a few ops and not a few thousand", () => {
    const rows = Array.from({ length: 8000 }, (_, i) =>
      house(`h${i}`, (i % 100) * 14, Math.floor(i / 100) * 14, (i % 100) * 14 + 10, Math.floor(i / 100) * 14 + 9, i % 3 ? "mid" : "core"),
    );
    const { list } = run({ town: bare(rows), view: { cx: 700, cy: 560, width: 1500 } });
    expect(list.layers.wash.length).toBeLessThan(40);
    expect(list.layers.ink.length).toBeLessThan(60);
  });

  it("lays every surveyor shadow in one fill so overlaps do not darken twice", () => {
    const { list } = run({});
    const shadows = fills(list.layers.wash).filter((op) => sameRgb(op.rgb, PIGMENTS.shadow));
    expect(shadows).toHaveLength(1);
  });
});

describe("what goes into the ink", () => {
  it("lifts the footprints before any line of a building is drawn", () => {
    const { list } = run({});
    const ink = list.layers.ink;
    const erase = ink.findIndex((op) => op.t === "fill" && op.erase);
    const firstLine = ink.findIndex((op) => op.t === "stroke");
    expect(erase).toBe(0);
    expect(erase).toBeLessThan(firstLine);
    const erased = ink[erase];
    if (erased.t !== "fill") throw new Error("not a fill");
    expect(subpathsOf(erased.shape).length).toBeGreaterThanOrEqual(8);
  });

  it("leaves the linework the same under every paint", () => {
    const watercolour = run({ paint: "watercolour" }).list.layers.ink;
    expect(run({ paint: "flat" }).list.layers.ink).toEqual(watercolour);
    expect(run({ paint: "ink" }).list.layers.ink).toEqual(watercolour);
  });

  it("lays nothing but paper in the wash of an ink-only sheet", () => {
    const { list } = run({ paint: "ink" });
    const wash = list.layers.wash;
    expect(wash.length).toBeGreaterThan(0);
    expect(wash.every((op) => op.t === "fill" && sameRgb(op.rgb, PAPER.surveyor))).toBe(true);
  });

  it("draws a building outside the sheet not at all", () => {
    const town = bare([house("near", 0, 0, 12, 8), house("far", 5000, 5000, 5012, 5008)]);
    const edges = run({ real: false, town }).spy.calls.filter((c) => c.kind === "edges" && c.stroke.id === "building");
    expect(edges).toHaveLength(1);
  });

  it("leaves hatching out of a draft and nothing that a final lacks", () => {
    const ticks = (quality: "draft" | "final") =>
      run({ hand: "quill", real: false, quality }).spy.calls.map((c) => `${c.stroke.id}:${c.stroke.weight}`);
    const draft = ticks("draft");
    const final = ticks("final");
    expect(draft.length).toBeLessThan(final.length);
    expect(draft.every((id) => final.includes(id))).toBe(true);
  });
});

describe("roof colour", () => {
  it("runs deeper in the core than in the outer ring, house by house", () => {
    const mean = (zone: string) =>
      Array.from({ length: 200 }, (_, i) => roofTone(7, i * 3.1, i * 1.7, zone, (i % 10) / 10).strength).reduce((a, b) => a + b) / 200;
    expect(mean("core")).toBeGreaterThan(mean("outer") + 0.15);
  });

  it("uses more than one roof pigment in a zone, so a street is not one brown", () => {
    const seen = new Set(Array.from({ length: 100 }, (_, i) => roofTone(7, i * 3.7, i * 2.3, "mid", 0.5).pigment));
    expect(seen.size).toBeGreaterThanOrEqual(3);
  });
});

describe("trees", () => {
  interface Call {
    style: string;
    r: number;
    edge: boolean;
    x: number;
    y: number;
  }
  function recorded() {
    const calls: Call[] = [];
    const furniture: Furniture = {
      ...proceduralFurniture,
      tree: (_pen, _brush, x, y, r, style, edge) => {
        calls.push({ x, y, r, edge, style });
      },
    };
    return { calls, furniture };
  }
  const wood: number[] = [];
  for (let gx = 0; gx < 7; gx++) for (let gy = 0; gy < 7; gy++) wood.push(150 + gx * 3.4, -110 + gy * 3.4, 2.2, 0, NEVER, 0);

  it("scallops the rim of a wood and leaves its heart to the canopy wash", () => {
    const { calls, furniture } = recorded();
    run({ furniture, town: bare([], wood), view: { cx: 150, cy: -100, width: 140 } });
    const interior = calls.filter((c) => c.edge === false);
    expect(calls.filter((c) => c.edge)).toHaveLength(calls.length - interior.length);
    // A 7 x 7 block has a 5 x 5 heart.
    expect(interior).toHaveLength(25);
    expect(calls.length).toBe(49);
  });

  it("draws a lone tree whole, whatever the neighbours", () => {
    const { calls, furniture } = recorded();
    run({ furniture, town: bare([], [-60, 130, 3, 0, NEVER, 1]), view: { cx: -60, cy: 130, width: 140 } });
    expect(calls).toHaveLength(1);
    expect(calls[0].edge).toBe(true);
  });

  it("draws an orchard as small round crowns, each whole, even packed like a wood", () => {
    const { calls, furniture } = recorded();
    const packed = wood.map((v, n) => (n % 6 === 5 ? 2 : v));
    run({ hand: "quill", furniture, town: bare([], [...packed, 190, -100, 2.2, 0, NEVER, 1]), view: { cx: 170, cy: -100, width: 140 } });
    const orchard = calls.filter((c) => c.style === "disc");
    expect(orchard).toHaveLength(49);
    expect(orchard.every((c) => c.edge)).toBe(true);
    const lone = calls.find((c) => c.style === "cloud");
    expect(lone && orchard[0].r).toBeLessThan(lone?.r ?? 0);
  });

  it("sets lone trees at city scale as one dots op and skips the heart of a wood altogether", () => {
    const { calls, furniture } = recorded();
    const { list } = run({
      furniture,
      town: bare([], [...wood, -60, 130, 3, 0, NEVER, 1, -90, 140, 3, 0, NEVER, 1]),
      view: { cx: 100, cy: 0, width: 4000 },
    });
    const dots = list.layers.ink.filter((op) => op.t === "discs");
    expect(dots).toHaveLength(1);
    if (dots[0].t === "discs") expect(dots[0].xyr.length).toBe(6);
    expect(calls.every((c) => c.edge)).toBe(true);
    expect(calls.length).toBeLessThan(49);
  });

  it("sends the stamps no tree that is not standing at the moment shown", () => {
    const { calls, furniture } = recorded();
    run({ furniture, t: 0.2, town: bare([], [10, 10, 3, 0.5, NEVER, 0, 20, 20, 3, 0, NEVER, 1]) });
    expect(calls).toHaveLength(1);
  });
});
