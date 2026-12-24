import { describe, expect, it } from "vitest";
import { groundContains } from "@/cartographer/lib/groundRegions";
import { groundLoops } from "@/cartographer/lib/groundLoops";
import { projectOnSegment } from "@/cartographer/lib/wallEdit/geometry";
import { deriveSpaces } from "./structure";
import type { DungeonMapLayers, GroundRegion, PackRef } from "@/types/dungeonMap.types";
import { cellSignature } from "@/lib/map/cellSignature";
import { cellsInsideRing } from "@/lib/map/polygon";
import { cutRoomShapes, siteCutLayers, type CutProp } from "./siteCut";
import type { CutBuilding, CutPoint, SiteCut } from "./siteCut.types";
import { CUT_MATERIAL_PREFERENCE, resolveCutMaterials } from "./siteCutMaterials";

const materials = resolveCutMaterials(
  Object.values(CUT_MATERIAL_PREFERENCE).flat().map((pack_id) => ({ pack_id, pack_version: 2, status: "published" as const })),
);
/** A face half as wide as it is high. */
const measure = (text: string, px: number) => (text.length * px) / 2;
const PROPS: CutProp[] = [
  { id: "dressing_forest_oak", footprint_w: 2, footprint_h: 2 },
  { id: "dressing_well", footprint_w: 1, footprint_h: 1 },
];

function build(over: Partial<SiteCut>): DungeonMapLayers {
  let n = 0;
  const cut: SiteCut = { size: 12, surfaces: [], buildings: [], lines: [], trees: [], props: [], labels: [], names: [], ...over };
  return siteCutLayers(cut, materials, PROPS, measure, () => `k${n++}`);
}

const box = (x0: number, y0: number, x1: number, y1: number): CutPoint[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const house = (ring: CutPoint[], over: Partial<CutBuilding> = {}): CutBuilding => ({
  id: "h",
  name: "House",
  material: "timber",
  rings: [ring],
  door: null,
  ...over,
});
const named = (layers: DungeonMapLayers, name: string): GroundRegion => Object.values(layers.ground).find((r) => r.name === name)!;
const doorsOf = (layers: DungeonMapLayers, name: string) =>
  named(layers, name).walls.ids.filter((id) => layers.walls[id]?.type === "doorClosed");

/** No wall may lie along the square's edge or reach past it. */
function expectInsideAndOpenAtEdge(layers: DungeonMapLayers, size: number): void {
  for (const { a, b } of Object.values(layers.walls)) {
    for (const v of [...a, ...b]) expect(v >= 0 && v <= size).toBe(true);
    for (const axis of [0, 1]) for (const side of [0, size]) expect(a[axis] === side && b[axis] === side).toBe(false);
  }
}

describe("siteCutLayers", () => {
  it("draws a slanting street's edge without the raster's stair steps", () => {
    const layers = build({ surfaces: [{ kind: "street", name: "Street", rings: [[[2, 0], [5, 0], [13, 24], [10, 24]]], strokes: [] }] });
    const corners = Object.values(named(layers, "Street").boundary).map((edge) => edge.a);
    // Away from the ends, every corner sits on one of the two true sides (x = y/3 + 2, or + 5).
    const inner = corners.filter(([, y]) => y > 1 && y < 11);
    for (const [x, y] of inner) expect(Math.min(Math.abs(x - y / 3 - 2), Math.abs(x - y / 3 - 5))).toBeLessThan(0.05);
    // And the fit has nothing to follow but the two straight sides.
    expect(corners.length).toBeLessThanOrEqual(10);
  });

  it("leaves a house the frame cuts open along the frame", () => {
    const layers = build({ buildings: [house(box(8, 4, 16, 8))] });
    expect(named(layers, "House").walls.ids.length).toBeGreaterThanOrEqual(3);
    expectInsideAndOpenAtEdge(layers, 12);
  });

  it("builds no wall along the edge for a house flush with it", () => {
    const layers = build({ buildings: [house(box(0, 4, 4, 8))] });
    expect(named(layers, "House").walls.ids).toHaveLength(3);
    expectInsideAndOpenAtEdge(layers, 12);
  });

  it("cuts a free wall off at the frame and drops the stretch along it", () => {
    const wall = (points: CutPoint[]) => ({ material: "stone" as const, type: "wall" as const, points });
    const layers = build({ lines: [wall([[-4, 6], [20, 6]]), wall([[0, 1], [0, 5]])] });
    expect(Object.values(layers.walls).map((w) => [w.a, w.b])).toEqual([[[0, 6], [12, 6]]]);
  });

  it("draws gates closed for a door and open for an arch", () => {
    const line = (type: "door" | "arch", y: number) => ({ material: "stone" as const, type, points: [[2, y], [3, y]] as CutPoint[] });
    const layers = build({ lines: [line("door", 2), line("arch", 4)] });
    expect(Object.values(layers.walls).map((w) => w.type)).toEqual(["doorClosed", "doorOpen"]);
  });

  it("joins crossing streets into one outline, with the crossing paved", () => {
    const layers = build({
      surfaces: [{ kind: "street", name: "Street", rings: [], strokes: [
        { points: [[-2, 6], [14, 6]], widths: [2, 2] },
        { points: [[6, -2], [6, 14]], widths: [2, 2] },
      ] }],
    });
    const street = named(layers, "Street");
    expect(groundLoops(street)).toHaveLength(1);
    expect(groundContains(street, 6, 6)).toBe(true);
    expect(layers.floor["5,5"].floor?.pack_id).toBe(materials.street.pack_id);
  });

  it("keeps the block a ring of streets encloses unpaved", () => {
    const points: CutPoint[] = [[2, 2], [10, 2], [10, 10], [2, 10], [2, 2]];
    const layers = build({ surfaces: [{ kind: "street", name: "Street", rings: [], strokes: [{ points, widths: [2, 2, 2, 2, 2] }] }] });
    expect(groundContains(named(layers, "Street"), 6, 6)).toBe(false);
    expect(layers.floor["6,6"].floor?.pack_id).toBe(materials.ground.pack_id);
  });

  it("lays a house's floor over the street that runs under it", () => {
    const layers = build({
      surfaces: [{ kind: "street", name: "Street", rings: [box(0, 0, 12, 12)], strokes: [] }],
      buildings: [house(box(3, 3, 7, 7))],
    });
    expect(layers.floor["4,4"].floor?.pack_id).toBe(materials.timberFloor.pack_id);
  });

  it("makes water wet squares, not just a floor colour", () => {
    const layers = build({ surfaces: [{ kind: "water", name: "River", rings: [box(0, 4, 12, 8)], strokes: [] }] });
    expect(layers.terrain["5,5"].pack_id).toBe(materials.water.pack_id);
  });

  it("hangs exactly one closed door on the street side, among the house's own walls", () => {
    const layers = build({ buildings: [house(box(3, 3, 8, 7), { door: [5.5, 7.4] })] });
    const [door, ...more] = doorsOf(layers, "House");
    expect(more).toEqual([]);
    const { a, b } = layers.walls[door];
    expect([a[1], b[1]]).toEqual([7, 7]);
    expect(Math.abs(b[0] - a[0])).toBeCloseTo(1);
    expect(Object.keys(named(layers, "House").walls.segments)).toContain(door);
  });

  it("puts a terraced house's door on a wall it owns, not the one shared with its neighbour", () => {
    const layers = build({ buildings: [house(box(1, 3, 5, 7), { name: "A" }), house(box(5, 3, 9, 7), { door: [5, 5] })] });
    const [door] = doorsOf(layers, "House");
    const { a, b } = layers.walls[door];
    expect(a[0] === 5 && b[0] === 5).toBe(false);
    expect(doorsOf(layers, "A")).toEqual([]);
  });

  it("keeps the town's crooked corners on a house", () => {
    const corner: CutPoint = [7.37, 6.81];
    const layers = build({ buildings: [house([[3.1, 3], [7, 3.2], corner, [2.9, 6.6]])] });
    expect(Object.values(layers.walls).some((w) => projectOnSegment(corner, w.a, w.b).dist < 1e-9)).toBe(true);
  });

  it("paints with no tile set outside the resolved ones", () => {
    const layers = build({
      surfaces: [{ kind: "lane", name: "Lane", rings: [box(0, 0, 4, 4)], strokes: [] }],
      buildings: [house(box(5, 5, 9, 9), { material: "stone", door: [7, 9] })],
      lines: [{ material: "timber", type: "wall", points: [[1, 10], [4, 10]] }],
    });
    const allowed = new Set(Object.values(materials).map((ref) => ref.pack_id));
    const refs: PackRef[] = [...Object.values(layers.walls), ...Object.values(layers.ground).map((r) => r.material)];
    expect(refs.filter((ref) => !allowed.has(ref.pack_id))).toEqual([]);
    expect(Object.values(layers.walls).some((w) => w.pack_id === materials.stoneWall.pack_id)).toBe(true);
  });

  it("places only props the library has, inside the square", () => {
    const layers = build({
      trees: [{ at: [6, 6], radius: 1, kind: "lone" }, { at: [3, 3], radius: 2, kind: "wood" }, { at: [20, 3], radius: 1, kind: "lone" }],
      props: [{ kind: "well", at: [11.9, 0.1] }],
    });
    expect(Object.values(layers.dressing).map((p) => [p.prop_id, p.x, p.y])).toEqual([
      ["dressing_forest_oak", 5, 5],
      ["dressing_well", 11, 0],
    ]);
  });

  it("letters only what fits one square, one name to a square, none outside", () => {
    const layers = build({
      labels: [
        { text: "Mill", at: [2.5, 2.5] },
        { text: "Chapel", at: [2.9, 2.1] },
        // 15 letters fit once shrunk; 18 do not fit even at the smallest size.
        { text: "The Gilded Stag", at: [6, 6] },
        { text: "Temple of the Dawn", at: [8, 8] },
        { text: "Well", at: [13, 1] },
      ],
    });
    expect(layers.annotation).toEqual({ "2,2": { text: "Mill" }, "6,6": { text: "The Gilded Stag" } });
  });
});

describe("a fallen building", () => {
  const fallen = house(box(3, 3, 7, 7), { ruined: true });

  it("draws no floor or wall of its own (bug: a ruin cut as a whole house over its broken walls)", () => {
    const layers = build({ buildings: [fallen] });
    expect(named(layers, "House")).toBeUndefined();
  });

  it("still gives its room the ground its walls stood round (bug: a picked ruin with no outline)", () => {
    const cut: SiteCut = { size: 12, surfaces: [], buildings: [fallen], lines: [], trees: [], props: [], labels: [], names: [] };
    const shape = cutRoomShapes(cut, build({ buildings: [fallen] }), [fallen.id]).get(fallen.id);
    expect(shape?.cells).toHaveLength(16);
  });
});

describe("cutRoomShapes", () => {
  const cutOf = (buildings: CutBuilding[]): SiteCut => ({ size: 12, surfaces: [], buildings, lines: [], trees: [], props: [], labels: [], names: [] });

  it("marks the drawing as making rooms only when asked", () => {
    expect(build({}).roomsOnAsk).toBe(true);
  });

  it("gives only the picked buildings the room found where each stands", () => {
    const buildings = [house(box(1, 1, 5, 5), { id: "a" }), house(box(6, 6, 10, 9), { id: "b" })];
    const shapes = cutRoomShapes(cutOf(buildings), build({ buildings }), ["b"]);
    expect([...shapes.keys()]).toEqual(["b"]);
    const { cells, vertices, signature } = shapes.get("b")!;
    expect(cells).toEqual(cellsInsideRing(box(6, 6, 10, 9)));
    expect(signature).toBe(cellSignature(cells));
    expect(vertices).toHaveLength(4);
  });

  it("never takes the ground outside for a house open to it, however much of the square it fills", () => {
    // Without walls the house is one room with the ground beside it, two thirds of which is the house.
    const ring = box(0, 0, 12, 8);
    const buildings = [house(ring, { id: "a" })];
    const layers = { ...build({ buildings }), walls: {} };
    const shape = cutRoomShapes(cutOf(buildings), layers, ["a"]).get("a")!;
    expect(shape.cells).toEqual(cellsInsideRing(ring));
    // Signed, the next publish would orphan it: the drawing finds no room there (bug: a picked ruin lost at publish).
    expect(shape.signature).toBeNull();
    expect(shape.vertices).toEqual(ring);
  });

  it("keeps a house's own ground when it is cut into pieces too small to be it", () => {
    const ring = box(0, 2, 9, 6);
    const wall = (x: number) => ({ material: "timber" as const, type: "wall" as const, points: [[x, 2], [x, 6]] as CutPoint[] });
    const buildings = [house(ring)];
    const layers = build({ buildings, lines: [wall(3), wall(6)] });
    expect(cutRoomShapes(cutOf(buildings), layers, ["h"]).get("h")!.cells).toEqual(cellsInsideRing(ring));
  });
});

describe("bounds, piers and street names (#1465)", () => {
  // With no `town` set each bound falls back to a different pack, which tells the roles apart.
  const older = resolveCutMaterials(
    ["forest", "sandy-ruins", "water", "wood-interior", "stone-dungeon"].map((pack_id) => ({ pack_id, pack_version: 1, status: "published" as const })),
  );
  const lay = (over: Partial<SiteCut>): DungeonMapLayers => {
    let n = 0;
    const cut: SiteCut = { size: 12, surfaces: [], buildings: [], lines: [], trees: [], props: [], labels: [], names: [], ...over };
    return siteCutLayers(cut, older, PROPS, measure, () => `k${n++}`);
  };
  const walls = (type: "fence" | "hedge" | "cliff" | "pier", points: CutPoint[]) => Object.values(lay({ lines: [{ type, points }] }).walls);
  const corner: CutPoint[] = [[2, 2], [8, 2], [8, 8]];

  it.each([
    ["fence", "wood-interior"],
    ["hedge", "forest"],
    ["cliff", "stone-dungeon"],
    ["pier", "wood-interior"],
  ] as const)("writes a %s as itself, in its own set, in the cut's point order (bug: a wall of the house's stone, or a drop turned round)", (type, pack) => {
    const made = walls(type, [[2, 2], [8, 2]]);
    expect(made.map((w) => [w.type, w.pack_id, w.a, w.b])).toEqual([[type, pack, [2, 2], [8, 2]]]);
  });

  it.each(["hedge", "cliff"] as const)("curves a %s through a gentle joint and keeps a square corner (bug: a ruled hedge, or a corner bulged)", (type) => {
    const [first, second] = walls(type, [[1, 1], [6, 1], [10, 3]]);
    expect([first.smoothB, second.smoothA]).toEqual([true, true]);
    expect(walls(type, corner).some((w) => w.smoothA || w.smoothB)).toBe(false);
  });

  it("curves a closed crest through its seam too (bug: one kink in a round knoll)", () => {
    const ring = Array.from({ length: 13 }, (_, i): CutPoint => [6 + 4 * Math.cos((i % 12) * (Math.PI / 6)), 6 + 4 * Math.sin((i % 12) * (Math.PI / 6))]);
    const made = walls("cliff", ring);
    expect(made.every((w) => w.smoothA && w.smoothB)).toBe(true);
  });

  it.each(["fence", "pier"] as const)("leaves a %s straight between its posts (bug: a fence drawn as a curve)", (type) => {
    expect(walls(type, [[1, 1], [6, 1], [10, 3]]).some((w) => w.smoothA || w.smoothB)).toBe(false);
  });

  it("thins a bound to the points that hold its shape and clips it at the frame (bug: a node every metre, or a hedge off the map)", () => {
    const made = walls("hedge", [[-3, 4], [2, 4.01], [5, 4], [9, 4.02], [20, 4]]);
    expect(made.map((w) => [w.a[0], w.b[0]])).toEqual([[0, 12]]);
  });

  it("drops the stretch of a bound that runs along the frame (bug: a hedge drawn down the map's edge)", () => {
    expect(walls("hedge", [[0, 2], [0, 9]])).toEqual([]);
  });

  it("letters the longer stretch of a street that leaves the square and comes back (bug: the name on a corner stub)", () => {
    const layers = lay({ names: [{ text: "Way", path: [[9, 2], [14, 2], [14, 8], [2, 8]] }] });
    expect(Object.values(layers.labels)[0].path).toEqual([[12, 8], [2, 8]]);
  });

  it("encloses no room with a yard's fence (bug: every garden a room of the dungeon)", () => {
    const ring: CutPoint[] = [[2, 2], [8, 2], [8, 8], [2, 8], [2, 2]];
    const rooms = (line: SiteCut["lines"][number]) => deriveSpaces(lay({ lines: [line] })).map((space) => space.cells.length);
    // The whole square is one open space; a wall round the yard would make it two.
    expect(rooms({ type: "fence", points: ring })).toEqual([144]);
    expect(rooms({ material: "timber", type: "wall", points: ring })).toEqual([108, 36]);
  });

  it("lays a pier's planks over the water (bug: the deck drowned under the river)", () => {
    const layers = lay({
      surfaces: [
        { kind: "pier", name: "Pier", rings: [box(4, 2, 6, 10)], strokes: [] },
        { kind: "water", name: "Water", rings: [box(0, 4, 12, 12)], strokes: [] },
      ],
    });
    expect(layers.floor["5,6"].floor?.pack_id).toBe(older.pier.pack_id);
  });

  it("letters a street along its stretch inside the square, hidden from the players (bug: a name shown before the DM says so)", () => {
    const layers = lay({ names: [{ text: "High Street", path: [[-4, 6], [20, 6]] }] });
    expect(Object.values(layers.labels)).toEqual([{ text: "High Street", path: [[0, 6], [12, 6]], size: 0.4, players: false }]);
  });

  it("leaves out a name its stretch cannot carry legibly (bug: letters spilling past the street)", () => {
    expect(lay({ names: [{ text: "The Long Market Street", path: [[11, 6], [13, 6]] }] }).labels).toEqual({});
  });
});
