/*
 * A house pinned where it stands changes only that building (#1456, "Make this a place").
 */

import { describe, expect, it, vi } from "vitest";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { recipe } from "@/mapwright/lib/town/strokeKit";
import { pinHouse } from "@/mapwright/public/pinHouse";
import type { TownModel } from "@/mapwright/public/town";
import { compare, NONE } from "@/mapwright/lib/town/pinTestKit";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const SEEDS = [21];

describe("a house pinned where it stands", () => {
  const cases = SEEDS.flatMap((seed) => {
    const base = townFor(recipe(seed));
    const byCentre = [...base.buildings].sort((a, b) => ringCentroid(a.parts[0].ring)[0] - ringCentroid(b.parts[0].ring)[0]);
    const at = (n: number) => byCentre[Math.floor(byCentre.length * n)];
    return [at(0.5), byCentre.find((b) => b.use === "farm")!].map((house) => ({ seed, base, house }));
  });

  it.each(cases.map((c) => [`${c.house.use} ${c.house.id} of seed ${c.seed}`, c] as const))(
    "%s changes only that building (bug: the pin's reserve cleared its neighbours and moved a street)",
    (_name, { seed, base, house }) => {
      // Dated as it was, so the street it fronts is drawn when it was; undated (the default) it stands from the founding and
      // draws that street from then.
      const made = pinHouse(base, house.id, "pin-h")!;
      const pin = { ...made, house: { ...made.house!, born: house.born } };
      const pinned = townFor({ ...recipe(seed), pins: [pin] });
      const own = (id: string) => id === house.id || id === "house:pin-h";
      const lot = (id: string) => id === house.lot || id === "housed:pin-h";
      const strip = (m: TownModel): TownModel => ({
        ...m,
        buildings: m.buildings.filter((b) => !own(b.id)),
        lots: m.lots.filter((l) => !lot(l.id)),
      });
      const [one, two] = [strip(base), strip(pinned)];
      expect(compare(one, two)).toEqual({ ...NONE, buildings: 0 });
      const where = pinned.buildings.find((b) => b.id === "house:pin-h");
      expect(JSON.stringify(where?.parts.map((p) => p.ring))).toBe(JSON.stringify(house.parts.map((p) => p.ring)));
    },
    60_000,
  );
});
