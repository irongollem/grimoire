import { beforeEach, describe, it, expect, vi } from "vitest";
import { bakeMap, bakeMaps, bakePxPerCell, MAX_BAKE_PIXELS, computeBakedDimensions } from "./bake";
import { emptyLayers, type DungeonMap } from "@/types/dungeonMap.types";
import type { DressingCatalog } from "./dressing";
import { BASE_TILE_SIZE } from "../public/lib/packSchema";
import { applyGroundStroke } from "./groundRegions";

// The raster test below needs a canvas that only records its size; drawing is not what it checks.
const drawn = vi.hoisted(() => ({
  canvases: [] as { width: number; height: number; pass?: string; quality: number }[],
  origin: null as { x: number; y: number } | null,
  tilePx: 0,
  pass: undefined as string | undefined,
  // The encoded size of a canvas, so a test can push one image over the upload cap.
  bytes: (_pixels: number, _quality: number, _pass?: string): number => 0,
  /** Every string lettered on a bake, in order. */
  letters: [] as string[],
}));
vi.mock("./drawMap", () => ({
  drawMapContent: (input: { origin: { x: number; y: number }; tilePx: number; pass?: string }) => {
    drawn.origin = input.origin;
    drawn.tilePx = input.tilePx;
    drawn.pass = input.pass;
  },
  offscreenMakeCanvas: () => () => null,
}));
vi.mock("@/lib/webpEncode", () => ({
  encodeWebp: async (canvas: { width: number; height: number }, quality: number) => {
    drawn.canvases.push({ width: canvas.width, height: canvas.height, pass: drawn.pass, quality });
    return { size: drawn.bytes(canvas.width * canvas.height, quality, drawn.pass) } as Blob;
  },
}));
vi.stubGlobal(
  "OffscreenCanvas",
  class {
    constructor(public width: number, public height: number) {}
    getContext() {
      return {
        fillRect() {}, save() {}, restore() {}, translate() {}, rotate() {},
        measureText: (text: string) => ({ width: text.length * 10 }),
        fillText(text: string) { drawn.letters.push(text); },
      };
    }
  },
);

const none: DressingCatalog = new Map();
const props: DressingCatalog = new Map([
  ["bed", { id: "bed", name: "Bed", footprint_w: 2, footprint_h: 3, image: null, flat: false, light: null, url: null, sway: null }],
  ["table", { id: "table", name: "Table", footprint_w: 2, footprint_h: 1, image: null, flat: false, light: null, url: null, sway: null }],
]);

function emptyMap(): DungeonMap {
  return {
    id: "test",
    user_id: "u",
    campaign_id: null,
    name: "Test",
    description: null,
    layers: { ground: {}, floor: {}, solidBlock: {}, terrain: {}, object: {}, annotation: {}, dressing: {}, walls: {}, lights: {}, labels: {} },
    metadata: {},
    default_pack_id: null,
    darkness: "daylight",
    tags: [],
    notes: null,
    created_at: "",
    rev: 1,
    updated_at: "",
  };
}

describe("computeBakedDimensions", () => {
  it("includes an editable subcell source even when it contains no gameplay cell centre", () => {
    const map = emptyMap();
    const material = { pack_id: "p", pack_version: 1, variant: 0 };
    let serial = 0;
    map.layers = applyGroundStroke(emptyLayers(), [{ x: 6.25, y: 8.25, r: 0.2 }], {
      pack: material, wall: material, erase: false, newKey: () => `subcell-${serial++}`,
    });
    expect(Object.keys(map.layers.ground)).toHaveLength(1);
    expect(map.layers.floor).toEqual({});
    expect(map.layers.terrain).toEqual({});
    expect(computeBakedDimensions(map, none, 0)).toEqual({ cols: 1, rows: 1, originCellX: 6, originCellY: 8 });
  });

  it("returns padding-only dimensions when the map is empty", () => {
    // No painted cells: bbox collapses to (0,0)→(0,0) = 1×1 cell, plus 3 cells
    // of padding on each side = 7×7.
    expect(computeBakedDimensions(emptyMap(), none)).toEqual({ cols: 7, rows: 7, originCellX: -3, originCellY: -3 });
  });

  it("expands the bbox to include every painted layer", () => {
    const map = emptyMap();
    map.layers.floor["5,3"] = { floor: { pack_id: "p", pack_version: 1, variant: 0 } };
    map.layers.solidBlock["7,4"] = { pack_id: "p", pack_version: 1, variant: 0 };
    map.layers.object["2,6"] = { pack_id: "p", pack_version: 1, variant: 0, category: "objectChest" };
    // bbox (2,3)→(7,6) = 6 cols × 4 rows, plus 6 cells of padding total.
    expect(computeBakedDimensions(map, none)).toEqual({ cols: 12, rows: 10, originCellX: -1, originCellY: 0 });
  });

  it("handles negative coordinates (infinite-canvas origin)", () => {
    const map = emptyMap();
    map.layers.floor["-2,-3"] = { floor: { pack_id: "p", pack_version: 1, variant: 0 } };
    map.layers.floor["1,2"] = { floor: { pack_id: "p", pack_version: 1, variant: 0 } };
    // bbox (-2,-3)→(1,2) = 4 cols × 6 rows + 6 cells of padding.
    expect(computeBakedDimensions(map, none)).toEqual({ cols: 10, rows: 12, originCellX: -5, originCellY: -6 });
  });

  it("respects a custom paddingCells argument", () => {
    const map = emptyMap();
    map.layers.floor["0,0"] = { floor: { pack_id: "p", pack_version: 1, variant: 0 } };
    expect(computeBakedDimensions(map, none, 0)).toEqual({ cols: 1, rows: 1, originCellX: 0, originCellY: 0 });
    expect(computeBakedDimensions(map, none, 5)).toEqual({ cols: 11, rows: 11, originCellX: -5, originCellY: -5 });
  });
});

describe("computeBakedDimensions with walls and lights", () => {
  const wall = (a: [number, number], b: [number, number]) => ({ a, b }) as unknown as DungeonMap["layers"]["walls"][string];

  it("a drawing of only walls frames the walls, not the 7-cell default", () => {
    const map = emptyMap();
    // Fractional wall (2.5,3.5)-(5.5,3.5): cells x floor(2.5)=2 to ceil(5.5)-1=5, y 3 to max(ceil(3.5)-1,3)=3.
    map.layers.walls.w = wall([2.5, 3.5], [5.5, 3.5]);
    expect(computeBakedDimensions(map, none, 0)).toEqual({ cols: 4, rows: 1, originCellX: 2, originCellY: 3 });
  });

  it("a wall lying exactly on a grid line still takes the row it borders", () => {
    const map = emptyMap();
    // (2,3)-(5,3): ceil(3)-1 = 2 would put maxY above minY=3; the one-cell minimum keeps row 3. x is 2 to 4.
    map.layers.walls.w = wall([2, 3], [5, 3]);
    expect(computeBakedDimensions(map, none, 0)).toEqual({ cols: 3, rows: 1, originCellX: 2, originCellY: 3 });
  });

  it("a placed light alone frames its cell", () => {
    const map = emptyMap();
    map.layers.lights.l = { x: 9.7, y: 4.2, light: {} } as unknown as DungeonMap["layers"]["lights"][string];
    expect(computeBakedDimensions(map, none, 0)).toEqual({ cols: 1, rows: 1, originCellX: 9, originCellY: 4 });
  });
});

describe("computeBakedDimensions with a cover box", () => {
  const cover = { minX: -10, minY: -4, maxX: 20, maxY: 15 };

  it("an empty drawing takes the cover alone, not the cover joined to cell 0,0", () => {
    // The cover sits away from the origin so that a bug unioning the (0,0) default in would stretch the box to
    // reach cell 0,0 instead of leaving it 4 x 2 at 30,40.
    const away = { minX: 30, minY: 40, maxX: 33, maxY: 41 };
    expect(computeBakedDimensions(emptyMap(), none, 0, away)).toEqual({ cols: 4, rows: 2, originCellX: 30, originCellY: 40 });
  });

  it("a painted drawing grows to the union of itself and the cover", () => {
    const map = emptyMap();
    map.layers.floor["25,0"] = { floor: { pack_id: "p", pack_version: 1, variant: 0 } };
    // x: cover -10..20 joined with cell 25 gives -10..25 = 36 columns; y: cover -4..15 contains 0 = 20 rows.
    expect(computeBakedDimensions(map, none, 0, cover)).toEqual({ cols: 36, rows: 20, originCellX: -10, originCellY: -4 });
  });

  it("the raster is sized and placed from the same cover as the dimensions", async () => {
    const map = emptyMap();
    map.layers.walls.w = { a: [0, 0], b: [2, 0] } as unknown as DungeonMap["layers"]["walls"][string];
    drawn.canvases.length = 0;
    await bakeMap(map, new Map(), none, { paddingCells: 1, cover }, {});
    const dims = computeBakedDimensions(map, none, 1, cover);
    // Padding 1 around -10..20 by -4..15 is 33 x 22 cells at BASE_TILE_SIZE px; the origin is the padded corner.
    expect(dims).toEqual({ cols: 33, rows: 22, originCellX: -11, originCellY: -5 });
    expect(drawn.canvases[0]).toMatchObject({ width: 33 * BASE_TILE_SIZE, height: 22 * BASE_TILE_SIZE });
    expect(drawn.origin).toEqual({ x: -11 * BASE_TILE_SIZE, y: -5 * BASE_TILE_SIZE });
  });
});

describe("bake resolution", () => {
  const MB = 1024 * 1024;
  /** A square drawing `side` cells across. */
  function square(side: number): DungeonMap {
    const map = emptyMap();
    map.layers.floor["0,0"] = { floor: { pack_id: "p", pack_version: 1, variant: 0 } };
    map.layers.floor[`${side - 1},${side - 1}`] = { floor: { pack_id: "p", pack_version: 1, variant: 0 } };
    return map;
  }
  beforeEach(() => {
    drawn.canvases.length = 0;
    drawn.bytes = () => 0;
  });

  it("bakes a 24-cell map at full resolution", async () => {
    await bakeMap(square(24), new Map(), none);
    expect(drawn.canvases[0]).toMatchObject({ width: 30 * 128, height: 30 * 128 });
    expect(drawn.tilePx).toBe(128);
  });

  it("keeps full resolution up to exactly the canvas limit", () => {
    expect(bakePxPerCell(32, 32)).toBe(128);
    expect(bakePxPerCell(33, 32)).toBe(120);
  });

  it("keeps a long thin map inside the longest edge a WebP can have", () => {
    expect(bakePxPerCell(200, 4)).toBe(80);
  });

  it("keeps full resolution when the lower quality alone brings the file under the cap", async () => {
    drawn.bytes = (_pixels, quality) => (quality > 0.8 ? 6 * MB : 4 * MB);
    const blob = await bakeMap(square(24), new Map(), none);
    expect(blob.size).toBe(4 * MB);
    expect(drawn.canvases.map((c) => [c.width, c.quality])).toEqual([[30 * 128, 0.9], [30 * 128, 0.75]]);
  });

  it("fits an 80-cell (400 ft) map inside the canvas limit and the upload cap", async () => {
    drawn.bytes = (pixels) => pixels; // one byte a pixel: still over 5 MB at the first size the canvas limit allows
    const blob = await bakeMap(square(80), new Map(), none);
    expect(drawn.canvases[0].width).toBe(86 * 40);
    for (const c of drawn.canvases) expect(c.width * c.height).toBeLessThanOrEqual(MAX_BAKE_PIXELS);
    expect(blob.size).toBeLessThanOrEqual(5 * MB);
    // Only as coarse as it needs: one step finer would be over.
    expect(drawn.tilePx).toBe(24);
  });

  it("gives every image of a set the size of the heaviest one", async () => {
    drawn.bytes = (pixels, _quality, pass) => (pass === "standing" && pixels > 3000 * 3000 ? 6 * MB : 0);
    const blobs = await bakeMaps(square(24), new Map(), none, [{ pass: "ground" }, { pass: "standing" }, { pass: "standing", omitLive: true }]);
    expect(blobs).toHaveLength(3);
    const final = drawn.canvases.slice(-3);
    expect(final.map((c) => c.pass)).toEqual(["ground", "standing", "standing"]);
    expect(final.map((c) => c.width)).toEqual([30 * 96, 30 * 96, 30 * 96]);
  });

  it("gives up rather than looping when nothing gets under the cap", async () => {
    drawn.bytes = () => 6 * MB;
    await expect(bakeMap(square(2), new Map(), none)).rejects.toThrow("Map too large to publish");
  });
});

describe("computeBakedDimensions with Dressing (#1062)", () => {
  it("grows the extent for a multi-cell prop, not just its anchor", () => {
    const map = emptyMap();
    map.layers.floor["0,0"] = { floor: { pack_id: "p", pack_version: 1, variant: 0 } };
    map.layers.dressing.a = { prop_id: "bed", x: 0, y: 0, rotation: 0, z: 0 };
    // bed covers x 0..1, y 0..2
    expect(computeBakedDimensions(map, props, 0)).toEqual({ cols: 2, rows: 3, originCellX: 0, originCellY: 0 });
  });

  it("grows for the rotated footprint", () => {
    const map = emptyMap();
    map.layers.dressing.a = { prop_id: "table", x: 3, y: 4, rotation: 90, z: 0 };
    // a quarter turn stands the 2x1 table 1x2 on its anchor: cell x 3, cells y 4..5
    expect(computeBakedDimensions(map, props, 0)).toEqual({ cols: 1, rows: 2, originCellX: 3, originCellY: 4 });
    // at 45 degrees (centre 3.5, 5) the corners reach 1.06 cells out each way:
    // x 2.44..4.56, y 3.94..6.06, and every cell they touch counts
    map.layers.dressing.a = { prop_id: "table", x: 3, y: 4, rotation: 45, z: 0 };
    expect(computeBakedDimensions(map, props, 0)).toEqual({ cols: 3, rows: 4, originCellX: 2, originCellY: 3 });
  });

  it("lets a placement alone set the extent", () => {
    const map = emptyMap();
    map.layers.dressing.a = { prop_id: "table", x: 10, y: 10, rotation: 0, z: 0 };
    expect(computeBakedDimensions(map, props, 0)).toEqual({ cols: 2, rows: 1, originCellX: 10, originCellY: 10 });
  });

  it("counts a prop missing from the catalog as 1x1", () => {
    const map = emptyMap();
    map.layers.dressing.a = { prop_id: "gone", x: 2, y: 2, rotation: 0, z: 0 };
    expect(computeBakedDimensions(map, none, 0)).toEqual({ cols: 1, rows: 1, originCellX: 2, originCellY: 2 });
  });
});

describe("a label hidden from the players (#1465)", () => {
  const floor = { floor: { pack_id: "p", pack_version: 1, variant: 0 } };
  function labelled(labels: DungeonMap["layers"]["labels"]): DungeonMap {
    const map = emptyMap();
    map.layers.floor["0,0"] = floor;
    map.layers.labels = labels;
    return map;
  }

  it("is lettered on no baked picture, while the shown one is", async () => {
    const map = labelled({
      hidden: { text: "SECRET", path: [[0, 0], [6, 0]], size: 0.4, players: false },
      shown: { text: "Market", path: [[0, 2], [6, 2]], size: 0.4, players: true },
    });
    drawn.letters.length = 0;
    drawn.bytes = () => 0;
    await bakeMap(map, new Map(), none);
    // Two passes of letters, the dark copy and the pale one, of the shown name only.
    expect(drawn.letters.join("")).toBe("MarketMarket");
  });

  it("changes neither the picture's size nor its origin, and a shown one does", () => {
    const at = (players: boolean) =>
      computeBakedDimensions(labelled({ far: { text: "x", path: [[-4, 0], [9.5, 5]], size: 0.4, players } }), none, 0);
    expect(at(false)).toEqual({ cols: 1, rows: 1, originCellX: 0, originCellY: 0 });
    // x from -4 to cell floor(9.5)=9 is 14 columns, y from 0 to 5 is 6 rows.
    expect(at(true)).toEqual({ cols: 14, rows: 6, originCellX: -4, originCellY: 0 });
  });
});
