/*
 * A lock carried onto ground its new town treats differently: unreached, flooded, or the town's own land (#1456).
 */

import { describe, expect, it, vi } from "vitest";
import { townOnGround } from "@/mapwright/lib/town/generate";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { lockBlock } from "@/mapwright/lib/town/locks";
import { testGround } from "@/mapwright/lib/town/testGround";
import { type TownLock } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";
import { recipe, flat, onFlat, neighbours, holds } from "@/mapwright/lib/town/lockTestKit";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

describe("a lock under another recipe", { timeout: 60_000 }, () => {
  const source = onFlat();
  const pair = neighbours(source).map((b) => lockBlock(source, b.id));

  it("joins a block the new town does not reach with a great road, up no earlier than its first house", () => {
    // Bug: a locked hamlet left as an island, a road to it older than the block, or one added where the block already has a road out.
    const lock = pair[0];
    const [cx, cy] = ringCentroid(lock.ring);
    // The same block, carried out into empty country north of the town.
    const at = ([x, y]: Point): Point => [x + 900 - cx, y - 900 - cy];
    const line = (points: Point[]) => points.map(at);
    const far: TownLock = {
      ...lock,
      ring: line(lock.ring),
      roads: lock.roads.map((r) => ({ ...r, points: line(r.points) })),
      lots: lock.lots.map((l) => ({
        ...l,
        ring: line(l.ring),
        frontage: [at(l.frontage[0]), at(l.frontage[1])],
        garden: l.garden && { ...l.garden, ring: line(l.garden.ring) },
      })),
      buildings: lock.buildings.map((b) => ({
        ...b,
        parts: b.parts.map((p) => ({ ...p, ring: line(p.ring), ridge: [at(p.ridge[0]), at(p.ridge[1])] })),
      })),
      landmarks: [],
      squares: [],
      trees: [],
    };
    const model = onFlat({ locks: [far] });
    const ways = model.roads.filter((r) => r.id.startsWith("art-lock"));
    expect(ways).toHaveLength(1);
    const born = Math.min(...far.buildings.map((b) => b.born));
    // Up a little before the first house, never a trail from the founding out to a field with nothing in it.
    expect(ways[0].since[0].every((t) => t >= born - 0.02 - 1e-9)).toBe(true);
    expect(ways[0].points.every(([x, y]) => flat.waterGap(x, y) >= 2)).toBe(true);
    expect(onFlat({ locks: [lock] }).roads.filter((r) => r.id.startsWith("lane"))).toEqual([]);
  });

  it("says so when a locked house now stands in water", () => {
    // Bug: a house under a new river with nothing to tell the DM.
    const lock = pair[0];
    const [, y] = ringCentroid(lock.buildings[0].parts[0].ring);
    const model = townOnGround(recipe({ locks: [lock] }), testGround({ river: { y, halfWidth: 20 } }));
    expect(model.notes).toContainEqual({ kind: "lock-in-water", ref: lock.id });
    expect(onFlat({ locks: [lock] }).notes.filter((n) => n.kind === "lock-in-water")).toEqual([]);
  });

  it("holds on the town's own land, river and all", () => {
    // Bug: roads, lots or gates left naming what the lock cut away, where the ground bends every road.
    const model = townFor(recipe({ seed: 23, locks: pair }));
    for (const lock of pair) holds(lock, model);
  });
});
