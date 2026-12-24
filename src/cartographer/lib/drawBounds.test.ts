import { describe, it, expect } from "vitest";
import { drawMapContent, renderShadowLayer } from "./drawMap";
import { putWall } from "./testWalls";
import { paintRibbonSlice, ribbonStrip } from "./wallRibbon";
import { makeCtx, makeLayerFactory, makeRuntime, sourceOf, type Recorder } from "./testCanvas";
import type { DrawMapInput } from "../public/lib/drawFrame";
import type { TilePackRuntime } from "@/cartographer/lib/packLoader";
import { emptyLayers, type BoundKind, type DungeonMapLayers } from "@/types/dungeonMap.types";

const PACK = "p";
const ref = { pack_id: PACK, pack_version: 1, variant: 0 };

const art = () =>
  makeRuntime(PACK, { categoryCounts: { wallSegmentH: 1, boundFence: 1, boundHedge: 1, boundCliff: 1, boundPier: 1 } });

function draw(layers: DungeonMapLayers, overrides: Partial<DrawMapInput> = {}, rt: TilePackRuntime | null = art()): Recorder {
  const { ctx, rec } = makeCtx();
  drawMapContent({ ...input(layers, rt), ctx, ...overrides });
  return rec;
}

function input(layers: DungeonMapLayers, rt: TilePackRuntime | null = art()): DrawMapInput {
  return {
    ctx: makeCtx().ctx,
    tilePx: 128,
    origin: { x: 0, y: 0 },
    bounds: { minX: 0, minY: 0, maxX: 5, maxY: 5 },
    layers,
    runtime: () => rt,
    defaultPackId: PACK,
    glyphs: {},
    glyphPackId: PACK,
    dressing: new Map(),
    lights: false,
  };
}

/** A cliff along the top of cell (x,1). */
function cliffEdge(layers: DungeonMapLayers, x: number, flip?: true): void {
  putWall(layers, x, 1, "N", { ...ref, type: "cliff" });
  if (flip) layers.walls[`${x},1:N`].flip = flip;
}

const slices = (rec: Recorder) => rec.drawImages.filter((d) => d.src !== undefined);
const cats = (rec: Recorder) => slices(rec).map((d) => sourceOf(d).category);

function angled(type: BoundKind | "wall", a: [number, number], b: [number, number], flip?: true): DungeonMapLayers {
  const layers = emptyLayers();
  layers.walls.one = { ...ref, type, a, b, ...(flip ? { flip } : {}) };
  return layers;
}

describe("ribbon band", () => {
  it("still cuts a wall from the middle quarter of its tile and draws it a quarter cell deep, astride the line", () => {
    const { ctx, rec } = makeCtx();
    paintRibbonSlice(ctx, ribbonStrip(art())!, 128, [0, 0], [32, 0], 0);
    // 128px tile, WALL_BAND_RATIO 0.25: rows 48 to 80.
    expect(rec.drawImages[0].src).toMatchObject({ y: 48, h: 32 });
    expect(rec.drawImages[0]).toMatchObject({ y: -16, h: 32 });
  });
});

describe("bounds", () => {
  it.each([
    // design 3.1: rows of the 128px tile, and the depth either side of the line.
    ["fence", 48, 32, -16],
    ["hedge", 32, 64, -32],
    ["cliff", 48, 64, -16],
    ["pier", 56, 40, -8],
  ] as const)("cuts a %s from its own rows of its own strip, hung on the line", (kind, row, depth, top) => {
    const rec = draw(angled(kind, [1, 1], [3, 1]));
    expect(cats(rec)[0]).toBe(`bound${kind[0].toUpperCase()}${kind.slice(1)}`);
    expect(slices(rec)[0].src).toMatchObject({ y: row, h: depth });
    expect(slices(rec)[0]).toMatchObject({ y: top, h: depth });
  });

  // The strip is turned onto the direction of travel and its lower half falls on the right of it.
  const heading = (layers: DungeonMapLayers) => draw(layers).rotates.map((r) => Math.round((r * 180) / Math.PI));

  it.each([
    ["an angled cliff travels a to b", angled("cliff", [1, 1], [3, 1]), 0],
    ["a flipped one travels b to a", angled("cliff", [1, 1], [3, 1], true), 180],
  ])("%s, so the drop is on the side the DM chose", (_name, layers, degrees) => {
    expect(heading(layers)).toEqual([degrees]);
  });

  it("travels a flipped grid cliff from its far end", () => {
    const layers = emptyLayers();
    cliffEdge(layers, 1, true);
    expect(heading(layers)).toEqual([180]);
  });

  it("faces a cliff by its own a to b where its curve's chain runs the other way", () => {
    const layers = emptyLayers();
    // The chain is walked from `p`; `q` is drawn towards the node they share, against the chain.
    layers.walls.p = { ...ref, type: "cliff", a: [1, 1], b: [3, 1], smoothB: true };
    layers.walls.q = { ...ref, type: "cliff", a: [5, 1], b: [3, 1], smoothB: true };
    // Both a to b: p eastwards, q westwards.
    expect(new Set(heading(layers))).toEqual(new Set([0, 180]));
  });

  it("draws the wall strip, half as deep, for a fence in a pack with no fence art", () => {
    const rt = makeRuntime(PACK, { categoryCounts: { wallSegmentH: 1 } });
    const rec = draw(angled("fence", [1, 1], [3, 1]), {}, rt);
    expect(cats(rec)[0]).toBe("wallSegmentH");
    expect(slices(rec)[0].src).toMatchObject({ y: 48, h: 32 });
    expect(slices(rec)[0].h).toBe(16);
  });

  it("draws the wall strip, not the placeholder, for a hedge whose art is listed but not drawn", () => {
    const rt = makeRuntime(PACK, { categoryCounts: { wallSegmentH: 1, boundHedge: 1 }, placeholders: ["boundHedge"] });
    const rec = draw(angled("hedge", [1, 1], [3, 1]), {}, rt);
    expect(cats(rec)).not.toContain("boundHedge");
    expect(slices(rec)[0].h).toBe(32);
  });

  // A cap reaches 32px (half of a cliff's half cell) past an end of the run, and none is laid between its two edges.
  it.each([
    ["drawn east", undefined, [96, 256]],
    ["flipped to travel west", true, [256, 416]],
  ] as const)("caps only the two ends of a run of grid edges, %s", (_name, flip, starts) => {
    const layers = emptyLayers();
    for (const x of [1, 2]) cliffEdge(layers, x, flip);
    expect(draw(layers).translates.map(([x]) => x).sort((p, q) => p - q)).toEqual(starts);
  });

  it("paints each bound once, never as a wall", () => {
    const layers = emptyLayers();
    putWall(layers, 1, 1, "N", { ...ref, type: "fence" });
    layers.walls.slant = { ...ref, type: "fence", a: [2, 2], b: [3, 2] };
    const rec = draw(layers);
    expect(rec.drawImages.map((d) => sourceOf(d).category)).toEqual(cats(rec));
    // Two one-cell fences, each one slice and its overlap: no second coat from the wall painters.
    expect(new Set(rec.translates.map(String)).size).toBe(rec.translates.length);
    expect(rec.translates).toHaveLength(2);
  });

  it("leaves a hidden bound out of the picture", () => {
    const layers = angled("hedge", [1, 1], [3, 1]);
    layers.walls.one = { ...layers.walls.one, visible: false };
    expect(slices(draw(layers))).toHaveLength(0);
  });

  it.each([
    ["ground", "boundCliff"],
    ["standing", "boundFence"],
  ] as const)("puts only the %s half's bound in that bake", (pass, category) => {
    const layers = angled("cliff", [1, 1], [3, 1]);
    layers.walls.two = { ...ref, type: "fence", a: [1, 3], b: [3, 3] };
    expect(new Set(cats(draw(layers, { pass })))).toEqual(new Set([category]));
  });

  it("lays the grid over a cliff and under a fence", () => {
    const layers = angled("cliff", [1, 1], [3, 1]);
    layers.walls.two = { ...ref, type: "fence", a: [1, 3], b: [3, 3] };
    const { ctx, rec } = makeCtx();
    let atGrid: (string | undefined)[] = [];
    drawMapContent({ ...input(layers), ctx, afterGround: () => { atGrid = cats(rec); } });
    expect(new Set(atGrid)).toEqual(new Set(["boundCliff"]));
  });

  it.each([
    ["fence", 1],
    ["hedge", 1],
    ["cliff", 0],
    ["pier", 0],
  ] as const)("casts a %s's short shadow %i time(s), and never a wall's", (kind, times) => {
    const f = makeLayerFactory();
    renderShadowLayer({ ...input(angled(kind, [1, 1], [3, 1])), shadows: true, makeCanvas: f.makeCanvas });
    // Layer 0 is the output, then the raised, standing and flat silhouettes.
    const [, raised, standing, flat] = f.layers;
    expect(slices(raised.rec)).toHaveLength(0);
    expect(slices(flat.rec)).toHaveLength(0);
    expect(Math.min(slices(standing.rec).length, 1)).toBe(times);
  });
});
