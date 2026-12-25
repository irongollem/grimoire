import { describe, expect, it } from "vitest";
import { occluders } from "../../../lib/battlemap/occlusion.ts";
import { gridBounds, walkTerrain } from "./walk.ts";

const bounds = gridBounds({ cols: 4, rows: 4 });
const picture = () => new Set(["3,3"]);

describe("walkTerrain", () => {
  it("goes by the picture's void where nothing is drawn", () => {
    const drawn = occluders({ walls: [], doors: [], solid: [] });
    expect([...walkTerrain({ occluders: drawn, bounds, pictureVoid: picture }).solid]).toEqual(["3,3"]);
  });

  it("never lets a guess from the picture overrule a drawing that has only a fence", () => {
    const drawn = occluders({ walls: [], doors: [], solid: [], barriers: [{ id: "f", a: [1, 0], b: [1, 1] }] });
    const terrain = walkTerrain({ occluders: drawn, bounds, pictureVoid: picture });
    expect(terrain.solid.size).toBe(0);
    expect(terrain.blocking).toHaveLength(1);
  });

  it("keeps the drawn rock when there is no picture to read", () => {
    const drawn = occluders({ walls: [], doors: [], solid: ["1,1"] });
    expect([...walkTerrain({ occluders: drawn, bounds }).solid]).toEqual(["1,1"]);
  });

  // Bug: a zone counted as something drawn, or replaced the void, so a walk goes out onto the dark round a house.
  it("closes impassable ground beside the rock, and beside the picture's void", () => {
    const rock = occluders({ walls: [], doors: [], solid: ["1,1"] });
    const zoned = { bounds, impassable: new Set(["2,2"]) };
    const kept = [walkTerrain({ ...zoned, occluders: rock }), walkTerrain({ ...zoned, occluders: null, pictureVoid: picture })];
    expect(kept.map((t) => [[...t.solid], [...(t.impassable ?? [])]])).toEqual([[["1,1"], ["2,2"]], [["3,3"], ["2,2"]]]);
  });
});
