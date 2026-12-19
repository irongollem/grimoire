/*
 * A pin taken from a thing where it already stands leaves the town as it was (#1456, "Make this a place"): the DM taps a
 * temple, a mill or a house, makes it a place, and nothing else on the map may move. The model never reads the
 * population, so one model per seed is the whole history at every population.
 */

import { describe, expect, it, vi } from "vitest";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { recipe } from "@/mapwright/lib/town/strokeKit";
import type { TownPinKind } from "@/mapwright/public/town";
import type { Pin } from "@/mapwright/public/types";
import { compare, NONE } from "@/mapwright/lib/town/pinTestKit";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const SEEDS = [21];

describe("a landmark pinned where it stands", () => {
  const cases = SEEDS.flatMap((seed) => {
    const base = townFor(recipe(seed));
    return base.landmarks.map((mark) => ({ seed, base, mark }));
  });

  it.each(cases.map((c) => [`${c.mark.kind} of seed ${c.seed}`, c] as const))(
    "%s leaves the rest of the town as it was (bug: the pin's own facing, date and place in the order moved houses, streets and spurs: 319 of 7,575 footprints on a temple)",
    (_name, { seed, base, mark }) => {
      const pin: Pin<TownPinKind> = { id: "pin-a", kind: mark.kind, x: mark.at[0], y: mark.at[1], angle: mark.angle } as Pin<TownPinKind>;
      const pinned = townFor({ ...recipe(seed), pins: [pin] });
      expect(compare(base, pinned, mark.id)).toEqual(NONE);
    },
    60_000,
  );
});
