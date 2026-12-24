import { describe, it, expect } from "vitest";
import { putWall } from "./testWalls";
import { convertCellGround, paintGroundCells } from "./groundRegions";
import { groundLoops } from "./groundLoops";
import type { MapLiveSource } from "./mapLive";
import { buildMapLive } from "./mapLive";
import { cellKey, emptyLayers, type DungeonMap } from "@/types/dungeonMap.types";
import type { MotionOverlay } from "@/types/mapLive.types";
import type { TilePackRuntime } from "@/cartographer/lib/packLoader";
import type { DressingCatalog, DressingProp } from "./dressing";
import { makeRuntime } from "./testCanvas";
import { phaseAt } from "./sway";
import { AMBIENT, illuminationGrid } from "@/lib/battlemap/illumination";
import { occludersOf } from "@/lib/battlemap/occlusion";

const FOAM: MotionOverlay = { url: "https://cdn/foam.webp", cells: 4, drift: [0.1, 0], alpha: 0.5 };
const GLINT: MotionOverlay = { url: "https://cdn/glint.webp", cells: 2, drift: [0, 0], alpha: 0.4, breathe: { amount: 0.3, speed: 2, phase: 0 } };
const ref = (pack_id: string) => ({ pack_id, pack_version: 1, variant: 0 });

function mapWith(layers: DungeonMap["layers"]): MapLiveSource {
  let serial = 0;
  return { layers: Object.keys(layers.ground).length > 0 ? layers : convertCellGround(layers, () => `region-${serial++}`), darkness: "daylight" };
}

function runtimes(entries: [string, TilePackRuntime][]): Map<string, TilePackRuntime> {
  return new Map(entries);
}

const NO_DRESSING: DressingCatalog = new Map();

describe("buildMapLive", () => {
  it("carries the map's darkness level", () => {
    for (const darkness of ["daylight", "dim", "dark"] as const) {
      const map = { ...mapWith(emptyLayers()), darkness };
      expect(buildMapLive(map, runtimes([]), NO_DRESSING, 0, 0).darkness).toBe(darkness);
    }
  });

  it("groups terrain by pack as water, in image cells, with the pack's terrainWater overlays", () => {
    const layers = emptyLayers();
    layers.terrain[cellKey(2, 3)] = ref("sea");
    layers.terrain[cellKey(3, 3)] = ref("sea");
    layers.terrain[cellKey(2, 4)] = ref("lava");
    const live = buildMapLive(
      mapWith(layers),
      runtimes([["sea", makeRuntime("sea", { motion: { terrainWater: [FOAM] } })], ["lava", makeRuntime("lava")]]),
      NO_DRESSING,
      1,
      2,
    );
    const sea = live.groups.find((g) => g.cells.includes("1,1"));
    expect(sea).toMatchObject({ kind: "water", cells: ["1,1", "2,1"], overlays: [FOAM], clip: { outline: expect.any(Array) } });
    // Water without motion still makes a group: later stories read its cells.
    expect(live.groups.find((g) => g.cells.includes("1,2"))).toMatchObject({ kind: "water", cells: ["1,2"], overlays: [], clip: { outline: expect.any(Array) } });
  });

  it("carries exact vector water curves and higher-region occlusion in image-cell coordinates", () => {
    const water = paintGroundCells(emptyLayers(), new Set(["4,5", "5,5"]), ref("sea"), "terrainWater");
    const land = paintGroundCells(water, new Set(["5,5"]), ref("sand"));
    land.solidBlock["4,5"] = ref("rock");
    const live = buildMapLive(mapWith(land), runtimes([]), NO_DRESSING, 3, 4);
    const [sea] = live.groups;
    expect(sea.clip?.outline).toEqual(groundLoops(Object.values(water.ground)[0]).map((loop) => loop.map(([x, y]) => [x - 3, y - 4])));
    expect(sea.clip?.occluded).toHaveLength(2);
    expect(sea.clip?.occluded[0]).toEqual(groundLoops(Object.values(land.ground).at(-1)!).map((loop) => loop.map(([x, y]) => [x - 3, y - 4])));
    expect(sea.clip?.occluded[1]).toEqual([[[1, 1], [2, 1], [2, 2], [1, 2]]]);
    expect(live.walls).toEqual([]);
  });

  it("makes an outer group only for a pack whose solidBlock has overlays", () => {
    const layers = emptyLayers();
    layers.solidBlock[cellKey(0, 0)] = ref("sea");
    layers.solidBlock[cellKey(1, 0)] = ref("rock");
    const live = buildMapLive(
      mapWith(layers),
      runtimes([["sea", makeRuntime("sea", { motion: { solidBlock: [GLINT] } })], ["rock", makeRuntime("rock")]]),
      NO_DRESSING,
      0,
      0,
    );
    expect(live.groups).toEqual([{ kind: "outer", cells: ["0,0"], overlays: [GLINT] }]);
  });

  it("converts light sources to image cells", () => {
    const layers = emptyLayers();
    layers.object[cellKey(5, 5)] = { ...ref("p"), category: "objectBrazier", variant: 1 };
    const fire = { color: "#ff8030", bright: 20, dim: 20, intensity: 0.6 };
    const live = buildMapLive(
      mapWith(layers),
      runtimes([["p", makeRuntime("p", { lights: { objectBrazier: [null, fire] } })]]),
      NO_DRESSING,
      3,
      4,
    );
    expect(live.lights).toEqual([{ x: 2.5, y: 1.5, color: "#ff8030", bright: 20, dim: 20, intensity: 0.6, phase: phaseAt(2.5, 1.5) }]);
    expect(live.version).toBe(3);
  });

  it("carries a light's flicker or pulse, and only when set", () => {
    const layers = emptyLayers();
    layers.object[cellKey(0, 0)] = { ...ref("p"), category: "objectBrazier", variant: 0 };
    layers.object[cellKey(1, 0)] = { ...ref("p"), category: "objectBrazier", variant: 1 };
    layers.object[cellKey(2, 0)] = { ...ref("p"), category: "objectBrazier", variant: 2 };
    const live = buildMapLive(
      mapWith(layers),
      runtimes([[
        "p",
        makeRuntime("p", {
          lights: {
            objectBrazier: [
              { color: "#ff8030", bright: 20, dim: 20, flicker: 0.3 },
              { color: "#30ff80", bright: 0, dim: 10, pulse: 0.5 },
              { color: "#ffffff", bright: 5, dim: 5 },
            ],
          },
        }),
      ]]),
      NO_DRESSING,
      0,
      0,
    );
    expect(live.lights[0]).toMatchObject({ flicker: 0.3 });
    expect(live.lights[0]).not.toHaveProperty("pulse");
    expect(live.lights[1]).toMatchObject({ pulse: 0.5 });
    expect(live.lights[2]).not.toHaveProperty("flicker");
    expect(live.lights[0].phase).not.toBe(live.lights[1].phase);
  });

  it("lists swaying objects row-major, then swaying Dressing by z, in image cells", () => {
    const layers = emptyLayers();
    const sway = { amount: 3, speed: 1 };
    layers.object[cellKey(1, 6)] = { ...ref("p"), category: "objectPillar", variant: 0, rotation: 90 };
    layers.object[cellKey(2, 5)] = { ...ref("p"), category: "objectPillar", variant: 0 };
    layers.object[cellKey(3, 5)] = { ...ref("p"), category: "objectPillar", variant: 1 }; // still
    layers.dressing.a = { prop_id: "palm", x: 5, y: 5, rotation: 0, z: 1 };
    layers.dressing.b = { prop_id: "rock", x: 6, y: 6, rotation: 0, z: 0 };
    const palm: DressingProp = { id: "palm", name: "Palm", footprint_w: 2, footprint_h: 1, image: null, flat: false, light: null, url: "https://cdn/palm.webp", sway };
    const rock: DressingProp = { ...palm, id: "rock", sway: null };
    const live = buildMapLive(
      mapWith(layers),
      runtimes([["p", makeRuntime("p", {
        sway: { objectPillar: [sway, null] },
        assets: { objectPillar: [{ variant: 0, url: "https://cdn/tree.webp" }, { variant: 1, url: "https://cdn/stump.webp" }] },
      })]]),
      new Map([["palm", palm], ["rock", rock]]),
      1,
      2,
    );
    expect(live.sprites.map((s) => [s.url, s.x, s.y, s.w, s.h, s.rotation])).toEqual([
      ["https://cdn/tree.webp", 1.5, 3.5, 1, 1, 0],
      ["https://cdn/tree.webp", 0.5, 4.5, 1, 1, 90],
      ["https://cdn/palm.webp", 5, 3.5, 2, 1, 0],
    ]);
    expect(live.sprites[0].sway).toEqual({ ...sway, phase: phaseAt(1.5, 3.5) });
  });

  it("has no sprites when nothing sways", () => {
    expect(buildMapLive(mapWith(emptyLayers()), new Map(), NO_DRESSING, 0, 0).sprites).toEqual([]);
  });

  it("gives each door the leaf art its pack can serve, and null where the bake must keep the leaf", () => {
    const layers = emptyLayers();
    putWall(layers, 1, 1, "N", { ...ref("lib"), type: "doorClosed" });
    putWall(layers, 1, 1, "W", { ...ref("mine"), type: "doorOpen" });
    putWall(layers, 2, 1, "N", { ...ref("lib"), variant: 1, type: "doorClosed" });
    const assets = { doorLeaf: [{ variant: 0, url: "https://cdn/leaf-0.webp" }] };
    const hinge = { hingeX: 0.5, hingeY: 0.25, openDegrees: 60 };
    const live = buildMapLive(
      mapWith(layers),
      runtimes([
        ["lib", makeRuntime("lib", { assets, doorLeaf: hinge })],
        ["mine", makeRuntime("mine", { assets, lastingUrls: false })],
      ]),
      NO_DRESSING,
      0,
      0,
    );
    expect(live.version).toBe(3);
    expect(live.doors).toEqual([
      { id: "1,1:N", a: [1, 1], b: [2, 1], open: false, leaf: { url: "https://cdn/leaf-0.webp", ...hinge } },
      { id: "1,1:W", a: [1, 1], b: [1, 2], open: true, leaf: null },
      { id: "2,1:N", a: [2, 1], b: [3, 1], open: false, leaf: null },
    ]);
  });

  it("is JSON-safe", () => {
    const live = buildMapLive(mapWith(emptyLayers()), new Map(), NO_DRESSING, 0, 0);
    expect(JSON.parse(JSON.stringify(live))).toEqual(live);
  });

  it("lists what blocks light and sight in image cells: walls, sluices, doors by drawn state, solid rock, no grates", () => {
    const layers = emptyLayers();
    const seg = (type: "wall" | "doorClosed" | "doorOpen" | "grate" | "sluice") => ({ ...ref("p"), type });
    putWall(layers, 3, 4, "N", seg("wall"));
    putWall(layers, 3, 4, "W", seg("doorClosed"));
    putWall(layers, 4, 4, "N", seg("doorOpen"));
    putWall(layers, 4, 4, "W", seg("grate"));
    putWall(layers, 5, 4, "N", seg("sluice"));
    layers.solidBlock[cellKey(9, 9)] = ref("rock");
    const live = buildMapLive(mapWith(layers), runtimes([]), NO_DRESSING, 1, 2);
    expect(live.walls.map((w) => w.id).sort()).toEqual(["2,2:N", "4,2:N"]);
    expect(live.walls.find((w) => w.id === "2,2:N")).toEqual({ id: "2,2:N", a: [2, 2], b: [3, 2] });
    expect(live.doors).toEqual([
      { id: "2,2:W", a: [2, 2], b: [2, 3], open: false, leaf: null },
      { id: "3,2:N", a: [3, 2], b: [4, 2], open: true, leaf: null },
    ]);
    expect(live.solid).toEqual(["8,7"]);
  });

  // #1125 story 5: the Drawing's walls and placed lights reach the live battle map as they are stored.
  it("carries an angled wall as a segment under its own id", () => {
    const layers = emptyLayers();
    layers.walls.slant = { ...ref("p"), type: "wall", a: [4, 5], b: [6, 8] };
    const live = buildMapLive(mapWith(layers), runtimes([]), NO_DRESSING, 1, 2);
    expect(live.walls).toEqual([{ id: "slant", a: [3, 3], b: [5, 6] }]);
  });

  it("carries an angled door without a leaf, since the live layer cannot turn a leaf to its line", () => {
    const layers = emptyLayers();
    layers.walls.door = { ...ref("lib"), type: "doorClosed", a: [1, 1], b: [3, 2] };
    const assets = { doorLeaf: [{ variant: 0, url: "https://cdn/leaf-0.webp" }] };
    const live = buildMapLive(mapWith(layers), runtimes([["lib", makeRuntime("lib", { assets })]]), NO_DRESSING, 0, 0);
    expect(live.doors).toEqual([{ id: "door", a: [1, 1], b: [3, 2], open: false, leaf: null }]);
  });

  it("carries a light the DM placed, in image cells, with its reach and flicker", () => {
    const layers = emptyLayers();
    layers.lights.torch = { x: 5.5, y: 4, light: { color: "#ffb347", bright: 20, dim: 20, flicker: 0.25 } };
    const live = buildMapLive(mapWith(layers), runtimes([]), NO_DRESSING, 2, 1);
    expect(live.lights).toHaveLength(1);
    expect(live.lights[0]).toMatchObject({ x: 3.5, y: 3, color: "#ffb347", bright: 20, dim: 20, flicker: 0.25 });
  });
});

describe("every kind of fire lights the dark (the Drowned Shrine's braziers lit nothing)", () => {
  it("a pack object, a wall decal, a Dressing prop and a placed light each clear the veil around themselves on a dark map", () => {
    const layers = emptyLayers();
    // Four rooms of floor, each with one light of a different kind, walled from the others so no light helps another.
    const spots = [{ x: 2, y: 2 }, { x: 12, y: 2 }, { x: 22, y: 2 }, { x: 32, y: 2 }];
    for (const { x, y } of spots) for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) layers.floor[cellKey(x + dx, y + dy)] = { floor: ref("p") };
    layers.object[cellKey(2, 2)] = { ...ref("p"), category: "objectBrazier" };
    putWall(layers, 12, 1, "N", { type: "wall", decal: 0, pack_id: "p", pack_version: 1, variant: 0 });
    layers.dressing.lamp = { prop_id: "lamp", x: 22, y: 2, rotation: 0, z: 0 };
    layers.lights.hand = { x: 32.5, y: 2.5, light: { color: "#ffaa33", bright: 20, dim: 0 } };
    const fire = { color: "#ff9116", bright: 20, dim: 0 };
    const dressing: DressingCatalog = new Map([["lamp", { id: "lamp", name: "Lamp", footprint_w: 1, footprint_h: 1, image: null, flat: false, light: fire, url: null, sway: null }]]);
    const live = buildMapLive(
      mapWith(layers),
      runtimes([["p", makeRuntime("p", { lights: { objectBrazier: [fire], wallDecal: [fire] } })]]),
      dressing,
      0,
      0,
    );
    expect(live.lights).toHaveLength(4);
    const grid = illuminationGrid({
      ambient: AMBIENT.dark, sources: live.lights, occluders: occludersOf(live),
      minX: 0, minY: 0, cols: 40, rows: 8, samplesPerCell: 1,
    });
    for (const light of live.lights) {
      // One cell off the light, inside its bright radius of four cells.
      expect(grid[Math.floor(light.y + 1) * 40 + Math.floor(light.x + 1)], `light at ${light.x},${light.y}`).toBe(1);
    }
  });
});

describe("buildMapLive and a curved wall (#1125, curved walls)", () => {
  it("carries the sampled pieces of the curve, each named so it resolves to its wall, shifted to image cells", () => {
    const layers = emptyLayers();
    layers.walls.p = { ...ref("p"), type: "wall", a: [4, 4], b: [8, 4], smoothB: true };
    layers.walls.q = { ...ref("p"), type: "wall", a: [8, 4], b: [8, 8], smoothA: true };
    const live = buildMapLive(mapWith(layers), runtimes([]), NO_DRESSING, 1, 1);
    expect(live.walls.length).toBeGreaterThan(2);
    expect(new Set(live.walls.map((w) => w.id.split("#")[0]))).toEqual(new Set(["p", "q"]));
    expect(live.walls[0].a).toEqual([3, 3]);
    // End to end: no gap between one piece and the next, or a ray would slip through the seam.
    const p = live.walls.filter((w) => w.id.startsWith("p"));
    p.slice(1).forEach((w, i) => expect(w.a).toEqual(p[i].b));
  });
});

// The snapshot is all the battle map has: a fence missing from it is walked through in play, a hedge seen through.
describe("a label hidden from the players (#1465)", () => {
  it("is nowhere in the snapshot players are sent", () => {
    const layers = emptyLayers();
    layers.floor[cellKey(0, 0)] = { floor: ref("p") };
    layers.labels.l = { text: "SECRET", path: [[0, 0], [3, 0]], size: 0.4, players: false };
    expect(JSON.stringify(buildMapLive(mapWith(layers), runtimes([]), NO_DRESSING, 0, 0))).not.toContain("SECRET");
  });
});

describe("bounds in the snapshot (#1465)", () => {
  it("writes a fence as a barrier and a hedge as a wall, in image cells", () => {
    const layers = emptyLayers();
    putWall(layers, 3, 4, "N", { ...ref("p"), type: "fence" });
    putWall(layers, 5, 4, "N", { ...ref("p"), type: "hedge" });
    const live = buildMapLive(mapWith(layers), runtimes([]), NO_DRESSING, 1, 2);
    expect(live.barriers).toEqual([{ id: "2,2:N", a: [2, 2], b: [3, 2] }]);
    expect(live.walls).toEqual([{ id: "4,2:N", a: [4, 2], b: [5, 2] }]);
  });
});
