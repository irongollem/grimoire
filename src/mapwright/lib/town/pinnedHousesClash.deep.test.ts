/*
 * A pinned house against what else claims its ground (#1456): a second pin, paint, a lock, and a stroke far from it.
 */

import { describe, expect, it, vi } from "vitest";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { lockBlock } from "@/mapwright/lib/town/locks";
import { blockAround, recipe } from "@/mapwright/lib/town/strokeKit";
import { pinHouse } from "@/mapwright/public/pinHouse";
import type { Point } from "@/mapwright/public/types";
import { houseNear, source, pinOf, held, pin, withPins, standing } from "@/mapwright/lib/town/pinnedKit";

vi.setConfig({ testTimeout: 60_000 });

describe("two pins on one house", () => {
  it("stand it once and note the second (bug: two buildings on one lot)", () => {
    const model = townFor(withPins(7, [pin, { ...pin, id: "h2", locationId: "place-2" }]));
    expect(model.buildings.filter((b) => b.pinned !== undefined).map((b) => b.id)).toEqual(["house:h1"]);
    expect(model.notes).toContainEqual({ kind: "house-unplaced", ref: "h2" });
  });

  it("stand two neighbouring houses both", () => {
    const next = houseNear(source, ringCentroid(held.parts[0].ring), (b) => b.id !== held.id);
    const model = townFor(withPins(7, [pin, pinOf(next, "h2")]));
    expect(model.buildings.filter((b) => b.pinned !== undefined).map((b) => b.id).sort()).toEqual(["house:h1", "house:h2"]);
  });
});

describe("a house that cannot stand", () => {
  it("in a pond the DM painted is noted and left out, not drawn in the water (bug: a house on the water)", () => {
    const pond = { id: "pond", kind: "water" as const, radius: 30, paths: [[[pin.x, pin.y] as Point]] };
    const model = townFor({ ...withPins(7, [pin]), strokes: [pond] });
    expect(standing(model)).toBeUndefined();
    expect(model.notes).toContainEqual({ kind: "house-in-water", ref: "h1" });
  });

  it("in a locked block is left to the lock and noted (bug: the pin tears a hole in the lock)", () => {
    const lockSource = townFor(recipe(5));
    const lock = lockBlock(lockSource, blockAround(lockSource, 2800));
    expect(lock.buildings.length).toBeGreaterThan(0);
    const there = pinHouse(lockSource, lock.buildings[0].id, "l1")!;
    const model = townFor({ ...withPins(5, [there]), locks: [lock] });
    expect(model.notes).toContainEqual({ kind: "house-in-lock", ref: "l1" });
    expect(standing(model, "l1")).toBeUndefined();
    expect(model.buildings.some((b) => b.id === lock.buildings[0].id)).toBe(true);
  });
});
