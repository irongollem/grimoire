/*
 * A locked block stays joined to its town when a pond is painted far from it (#1456).
 */

import { describe, expect, it, vi } from "vitest";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { lockBlock } from "@/mapwright/lib/town/locks";
import { blockAround } from "@/mapwright/lib/town/strokeKit";
import { bornForPopulation, MAX_BORN } from "@/mapwright/lib/town/params";
import { audit, BUILT_GAP, lockSouls, MOMENTS, recipe } from "@/mapwright/lib/town/lockSitingKit";
import type { TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

describe("a lock stays part of the town when a pond is painted far from it", { timeout: 60_000 }, () => {
  // Bug: the plain town the painted run is held to was grown without the lock sited into it, so the lock's great
  // road and the houses round it kept only inside the pond's reach, and a pond a kilometre away stranded the lock.
  it.each([{ seed: 5, souls: 20000 }])("seed $seed lock of $souls souls, into seed +1000", ({ seed, souls }) => {
    const source = townFor(recipe({ seed }));
    const lock = lockBlock(source, blockAround(source, souls));
    const into = seed + 1000;
    const bare = townFor(recipe({ seed: into, locks: [lock] }));
    // A small pond 900 m from the lock, on the line across the town from it.
    const [lx, ly] = ringCentroid(lock.ring);
    const [cx, cy] = bare.centre;
    const turn = Math.sqrt((ly - cy) * (ly - cy) + (lx - cx) * (lx - cx)) || 1;
    const pond: Point = [Math.round(lx - ((ly - cy) / turn) * 900), Math.round(ly + ((lx - cx) / turn) * 900)];
    const painted = townFor(
      recipe({ seed: into, locks: [lock], strokes: [{ id: "pond", kind: "water", radius: 12, paths: [[pond, [pond[0] + 10, pond[1] + 6]]] }] }),
    );
    const first = lockSouls(source, lock);
    const unfit = (town: TownModel) =>
      MOMENTS.map((factor) => audit(town, lock, Math.min(bornForPopulation(first * factor), MAX_BORN))).filter(
        (a) => !(a.gap <= BUILT_GAP && a.inHull && a.joined),
      );
    // The control: the same town without the pond serves the lock, so the pond is the only thing asked about.
    expect({ lockSouls: first, controlBad: unfit(bare) }).toEqual({ lockSouls: first, controlBad: [] });
    expect({ lockSouls: first, bad: unfit(painted) }).toEqual({ lockSouls: first, bad: [] });
  });
});
