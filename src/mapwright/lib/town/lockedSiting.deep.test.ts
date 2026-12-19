/*
 * A lock stays part of the town (#1456 item 12). A Reroll keeps a locked quarter exactly where it was, and
 * the town is sited again; the town has to be sited round the lock, not beside it. At every population from the
 * lock's own date up, the lock lies in the town's built ground and a street joins it to the centre.
 *
 * Definitions, so the test is not read looser than it is:
 *  - built ground at a moment: the convex hull of the houses drawn then that are not the lock's own, and the lock
 *    stands within BUILT_GAP metres of one of them. A lock alone in a field fails the second half; a lock on the
 *    far side of a river with the town's houses between fails neither, which is what the hull is for.
 *  - joined: the roads drawn at that moment (townAt, so the served rule applies), their ends merged within
 *    MERGE metres or where an end lies on another road, form one piece that holds both the road nearest the
 *    centre and 98% of the drawn street, by length, whose middle is inside the lock's ring
 */

import { describe, vi } from "vitest";
import { carriedPromises } from "@/mapwright/lib/town/lockSitingKit";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

describe("a lock stays part of the town it is carried into", () => {
  carriedPromises([
    { name: "seed 3 lock of 2800 souls, into seed 1003", seed: 3, souls: 2800, into: { seed: 1003 } },
  ]);
});
