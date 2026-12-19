/*
 * The large lock of lockedSiting.deep.test.ts, in its own file to keep each under 30 s (#1456).
 */

import { describe, vi } from "vitest";
import { carriedPromises } from "@/mapwright/lib/town/lockSitingKit";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

describe("a lock stays part of the town it is carried into", () => {
  carriedPromises([
    // A large lock: the small one passes with no street laid back to it from a block the new town does not reach.
    { name: "seed 12 lock of 20000 souls, into its own land with a sea at 300 m", seed: 12, souls: 20000, into: { land: { sea: { bearing: 0, distance: 300 } } } },
  ]);
});
