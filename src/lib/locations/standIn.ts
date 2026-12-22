/**
 * The world map shown for a place with no map anywhere above it (#1460, frames 09 and 10). It is nobody's map: it
 * has no row, so nothing is pinned, measured or written on it. The frame draws it at `saturate(.85)`.
 */
import standIn from "@/assets/atlas/world-standin.jpg";
import { buildMapStack, type MapStack } from "./mapStack";

export function standInStack(): MapStack {
  return buildMapStack({ map_url: standIn, grid_calibration: null, map_layer_url: null, map_layer_stand_url: null, map_layer_calibration: null, plan_size: null });
}
