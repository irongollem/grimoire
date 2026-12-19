/*
 * A pond painted near a locked block moves nothing beyond its reach (#1456).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { lockBlock } from "@/mapwright/lib/town/locks";
import { blockAround, farChanges, town } from "@/mapwright/lib/town/strokeKit";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import type { Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

describe("a stroke beside a locked block", () => {
  const seed = 5;
  const into = seed + 1000;
  let lock: ReturnType<typeof lockBlock>;
  let bare: ReturnType<typeof town>;
  // Its own hook: the two towns and the painted one below are each a locked build, too much for one budget on CI.
  beforeAll(() => {
    const source = town(seed);
    lock = lockBlock(source, blockAround(source, 2800));
    bare = town(into, [], [lock]);
  }, 60_000);

  it("a pond 400 m from a lock carried into seed 5's town leaves the town beyond its reach alone", { timeout: 60_000 }, () => {
    // Bug: the lock's great road and the houses round it kept only inside the pond's reach, so the baseline the
    // painted run is held to was one the lock was not sited into.
    const [lx, ly] = ringCentroid(lock.ring);
    const [cx, cy] = bare.centre;
    const turn = Math.sqrt((ly - cy) * (ly - cy) + (lx - cx) * (lx - cx)) || 1;
    const at: Point = [Math.round(lx - ((ly - cy) / turn) * 400), Math.round(ly + ((lx - cx) / turn) * 400)];
    const marks = [{ id: "pond", kind: "water" as const, radius: 12, paths: [[at, [at[0] + 10, at[1] + 6] as Point]] }];
    const painted = town(into, marks, [lock]);
    expect(painted).not.toEqual(bare);
    const changes = [2600, 7200, 50000].flatMap((population) =>
      farChanges(bare, painted, marks, bornForPopulation(population)).map((line) => `at ${population}: ${line}`),
    );
    expect(changes).toEqual([]);
  });
});
