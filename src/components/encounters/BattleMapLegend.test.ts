import { mount } from "@vue/test-utils";
import { expect, it } from "vitest";
import type { LocationMapRegion } from "@/types/locationMapRegion.types";
import BattleMapLegend from "./BattleMapLegend.vue";

// #1482: the legend called every zone difficult terrain, the ones marked Impassable too.
it("names a zone for what it does to a walk", () => {
  const zone = (id: string, movement_cost: number, label: string | null) =>
    ({ region: { id, label, zone_payload: { movement_cost } } as unknown as LocationMapRegion, battleCells: [] });
  const text = mount(BattleMapLegend, { props: { zones: [zone("a", 3, "Lava"), zone("b", 2, null)] } }).text();
  expect(text).toContain("Lava: impassable ground, from");
  expect(text).toContain("Difficult terrain, from");
});
