/**
 * What a player's Atlas puts on the table for a site (#1460, #868). The DM's Drawing shows every room and door, so it
 * is never one of them: rooms the party has walked are composed into a plan (`PlayerSitePlan`) on a blank ground of
 * the plan's own size, so the frame pans and zooms it like any map. With nothing walked, an uploaded picture shows
 * what is printed on it, and a site with no picture is uncharted.
 */
import { buildMapStack, type MapStack } from "./mapStack";
import { planViewBox } from "./planSvg";
import { unchartedStack } from "./uncharted";
import type { PlayerSitePlan } from "@/composables/locations/usePlayerVisibleSiteState";
import type { Location } from "@/types/location.types";

export function playerSiteShown(
  site: Pick<Location, "is_map_shared" | "map_url" | "grid_calibration">,
  walked: PlayerSitePlan | undefined,
): { stack: MapStack; plan: PlayerSitePlan | null } {
  const box = site.is_map_shared && walked?.spaces.length
    ? planViewBox([walked.spaces.flatMap((s) => s.cells), ...walked.glimpsed.map((g) => g.cells)])
    : null;
  const none = { map_url: null, grid_calibration: null, map_layer_url: null, map_layer_stand_url: null, map_layer_calibration: null, plan_size: null };
  if (box && walked) return { stack: buildMapStack({ ...none, plan_size: { cols: box.width, rows: box.height } }), plan: walked };
  if (site.map_url) return { stack: buildMapStack({ ...none, map_url: site.map_url, grid_calibration: site.grid_calibration }), plan: null };
  return { stack: unchartedStack(), plan: null };
}
