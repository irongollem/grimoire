/**
 * The blank chart a player sees for a place with no shared map anywhere above it (#1460, frames 21 and 22). It is
 * the players' counterpart of the DM's stand-in, which a player never sees: that one is a coastline.
 */
import uncharted from "@/assets/atlas/uncharted.svg";
import { buildMapStack, type MapStack } from "./mapStack";

export function unchartedStack(): MapStack {
  return buildMapStack({ map_url: uncharted, grid_calibration: null, map_layer_url: null, map_layer_stand_url: null, map_layer_calibration: null, plan_size: null });
}
