import { describe, expect, it } from "vitest";
import { whatChanged, type GuardedRow } from "@/mapwright/lib/place/guardedRow";

const recipe = { maker: "town", town: { seed: 7 } };
const row: GuardedRow = {
  map_url: "https://x/a.webp",
  map_recipe: recipe,
  map_scale: null,
  map_pins: [],
  map_motion: null,
  grid_calibration: null,
  is_battle_map: false,
  map_layer_url: null,
  map_layer_stand_url: null,
  source_map_id: null,
  plan_size: null,
  location_type: "city",
};

describe("whatChanged", () => {
  it("reports a painting made elsewhere (bug: a second tab's painting is written over unseen)", () => {
    expect(whatChanged(row, { ...row })).toBeNull();
    const painted = { ...recipe, painted: { plan: "0123456789abcdef", look: "chart" } };
    expect(whatChanged(row, { ...row, map_recipe: painted })).toBe("Someone else kept a different map for this place.");
  });
});
