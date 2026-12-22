import { describe, expect, it } from "vitest";
import type { PlayerSitePlan } from "@/composables/locations/usePlayerVisibleSiteState";
import { playerSiteShown } from "./playerSiteShown";
import { unchartedStack } from "./uncharted";

// The row as the projection sends it for a shared site: the DM's Drawing rides along.
const site = { is_map_shared: true, map_url: null as string | null, grid_calibration: null, map_layer_url: "https://x/drawing.png" };
const walked: PlayerSitePlan = {
  spaces: [{ space_location_id: "nave", name: "Nave", cells: ["0,0", "1,0"], label: null, sort_order: 0, is_cleared: false, is_looted: false }],
  glimpsed: [], ways: [], zones: [],
};
const nothing: PlayerSitePlan = { spaces: [], glimpsed: [], ways: [], zones: [] };
const urls = (shown: ReturnType<typeof playerSiteShown>) => [shown.stack.primary?.url ?? null, shown.stack.drawing?.url ?? null];

describe("playerSiteShown", () => {
  // Bug: the DM's Drawing on the player's table, which shows every room and door.
  it("never puts the site's Drawing on the table", () => {
    expect(urls(playerSiteShown(site, walked))).toEqual([null, null]);
    expect(urls(playerSiteShown(site, nothing))).toEqual([unchartedStack().primary?.url, null]);
    expect(urls(playerSiteShown({ ...site, map_url: "https://x/pic.png" }, undefined))).toEqual(["https://x/pic.png", null]);
  });

  it("composes the walked rooms over a blank ground of the plan's size", () => {
    const shown = playerSiteShown(site, walked);
    expect(shown.plan).toBe(walked);
    expect(shown.stack.primary).toBeNull();
    expect(shown.stack.frameCalibration).not.toBeNull();
  });

  // Bug: rooms of a site whose map the DM took back still drawn.
  it("draws no walked rooms once the map is no longer shared", () => {
    expect(playerSiteShown({ ...site, is_map_shared: false }, walked).plan).toBeNull();
  });
});
