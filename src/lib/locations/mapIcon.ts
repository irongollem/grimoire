/**
 * Whether a row of the places card shows the small map icon (#1460, design 13 "Kept, not drawn"): the place has a
 * map of its own. That is `resolveMap`'s `own` case, the same two rules: a picture, drawing or blank grid on the row
 * (`hasMapLayers`), or a window, which keeps no picture and looks at its ancestor's map. A place that only borrows
 * its parent's map has neither, so it shows none. Pure over the slim list, which cannot tell a window by itself:
 * `windowIds` is `useWindowPlaceIds`.
 */
import { hasMapLayers } from "./resolveMap";
import type { LocationSummary } from "@/types/location.types";

export function showsMapIcon(row: LocationSummary, windowIds: ReadonlySet<string>): boolean {
  return hasMapLayers(row) || (!row.is_battle_map && windowIds.has(row.id));
}
