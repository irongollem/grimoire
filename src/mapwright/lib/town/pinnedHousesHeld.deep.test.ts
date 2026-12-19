/*
 * A pinned house under a lock and beside a stroke (#1456).
 */

import { describe, expect, it, vi } from "vitest";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { lockRing } from "@/mapwright/lib/town/locks";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { farChanges, stroke } from "@/mapwright/lib/town/strokeKit";
import type { Point } from "@/mapwright/public/types";
import { held, pin, withPins, standing, footprint } from "@/mapwright/lib/town/pinnedKit";

vi.setConfig({ testTimeout: 60_000 });

describe("a lock taken from a town with a pinned house", () => {
  it("holds the house as its own, with no note from the pin (bug: pin and lock both claiming one ground)", () => {
    const withHouse = townFor(withPins(7, [pin]));
    const at = standing(withHouse)!.parts[0].ring;
    const lock = lockRing(withHouse, "round-h1", [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([dx, dy]): Point => [ringCentroid(at)[0] + dx * 30, ringCentroid(at)[1] + dy * 30]));
    expect(lock.buildings.map((b) => b.id)).toContain("house:h1");
    const again = townFor({ ...withPins(7, [pin]), locks: [lock] });
    expect(again.notes.filter((n) => n.ref === "h1")).toEqual([]);
    expect(again.buildings.filter((b) => b.id === "house:h1")).toHaveLength(1);
    expect(footprint(standing(again))).toBe(footprint(held));
  });
});

describe("a stroke far from a pinned house", () => {
  it.each([7])("moves nothing beyond its reach and not the house, seed %i (bug: the pinned house made the baseline non-local)", (seed) => {
    const marks = [stroke(seed, "water", 25, [280, -200], [300, -185])];
    const base = townFor(withPins(seed, [pin]));
    const painted = townFor({ ...withPins(seed, [pin]), strokes: marks });
    expect(painted).not.toEqual(base);
    expect(footprint(standing(painted))).toBe(footprint(standing(base)));
    for (const souls of [600, 2600, 20000]) expect(farChanges(base, painted, marks, bornForPopulation(souls))).toEqual([]);
  });
});
