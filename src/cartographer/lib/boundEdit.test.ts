import { describe, expect, it } from "vitest";
import { edgeFacing, edgePack, flipSides, pickedKind } from "./boundEdit";
import type { EdgeSegType, WallEdge } from "@/types/dungeonMap.types";

const wall = (type: EdgeSegType, flip?: true): WallEdge => ({
  pack_id: "p", pack_version: 1, variant: 0, type, a: [0, 0], b: [1, 0], ...(flip ? { flip } : {}),
});

describe("the set a bound is drawn in (#1465 design 7)", () => {
  const brush = { packId: "stone-dungeon", packVersion: 4 };

  it("takes the preferred bound set over the brush's, at its newest version, and leaves a wall on the brush's", () => {
    const packs = [{ pack_id: "forest", pack_version: 1 }, { pack_id: "town", pack_version: 1 }, { pack_id: "town", pack_version: 2 }];
    expect(edgePack("hedge", packs, brush)).toEqual({ packId: "town", packVersion: 2 });
    expect(edgePack("wall", packs, brush)).toBe(brush);
  });

  it("takes the brush's set when no set for the bound is offered", () => {
    expect(edgePack("cliff", [{ pack_id: "forest", pack_version: 1 }], brush)).toBe(brush);
  });
});

// A Shift+click run names every grid edge from the square below or right of its line, whichever side the pointer is on.
describe("a run's edge, named from the pointer's square", () => {
  it.each([
    ["north of an east-west line", { x: 2, y: 3, side: "N" }, [2.5, 2.8], { x: 2, y: 2, side: "S" }],
    ["south of it", { x: 2, y: 3, side: "N" }, [2.5, 3.2], { x: 2, y: 3, side: "N" }],
    ["west of a north-south line", { x: 2, y: 3, side: "W" }, [1.8, 3.5], { x: 1, y: 3, side: "E" }],
    ["east of it", { x: 2, y: 3, side: "W" }, [2.2, 3.5], { x: 2, y: 3, side: "W" }],
  ] as const)("%s", (_name, edge, pointer, facing) => {
    expect(edgeFacing(edge, pointer)).toEqual(facing);
  });
});

describe("Flip side", () => {
  it("turns cliffs and pier edges round, both ways, and nothing else", () => {
    const walls = { c: wall("cliff"), p: wall("pier", true), h: wall("hedge"), w: wall("wall"), other: wall("cliff") };
    const next = flipSides(walls, ["c", "p", "h", "w"]);
    expect(next?.c.flip).toBe(true);
    expect(next?.p).not.toHaveProperty("flip");
    expect(next?.h).not.toHaveProperty("flip");
    expect(next?.w).not.toHaveProperty("flip");
    expect(next?.other).not.toHaveProperty("flip");
  });

  it("changes nothing when the pick has no side", () => {
    expect(flipSides({ h: wall("hedge") }, ["h"])).toBeNull();
  });
});

describe("what a pick of walls is called", () => {
  it.each<[string, EdgeSegType[], ReturnType<typeof pickedKind>]>([
    ["all hedge", ["hedge", "hedge"], { kind: "hedge" }],
    ["hedge and wall", ["hedge", "wall"], {}],
    ["all cliff", ["cliff"], { kind: "cliff", flippable: true }],
    ["cliff among walls", ["wall", "cliff"], { flippable: true }],
    ["a lone door", ["doorClosed"], {}],
    ["bare nodes", [], {}],
  ])("%s", (_name, types, expected) => {
    expect(pickedKind(types)).toEqual(expected);
  });
});
