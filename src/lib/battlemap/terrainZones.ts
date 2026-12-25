// The ground zones a fight crosses: difficult and impassable. Pure and edge-importable: the Play screen and the server read the
// same zones the same way.

import { IMPASSABLE_COST } from "../../types/locationMapRegion.types.ts";
import { regionCellToBattleCell, type BattleSurface, type PlanRegion } from "./roomBridge.ts";

/** Whether a zone's cost says nobody walks there (#1482), rather than that it is slow. */
export function isImpassable(region: Pick<PlanRegion, "zone_payload">): boolean {
  return (region.zone_payload.movement_cost ?? 1) >= IMPASSABLE_COST;
}

/** The squares zones make slow, and the squares they close to a walk, as `"x,y"` in battle cells. */
export interface ZoneGround {
  difficult: ReadonlySet<string>;
  impassable: ReadonlySet<string>;
}

/**
 * The difficult and impassable zones a fight on this surface crosses, with their cells in battle-map space. A room fight
 * keeps the zones that touch the room (a zone binds to nothing by rule, so this is a spatial filter, not a lookup
 * by room id); a whole-map fight has no room to focus, so every zone on the map counts (#1125).
 */
export function terrainZonesOf<R extends PlanRegion>(
  regions: readonly R[],
  surface: Pick<BattleSurface, "focusCells" | "calibration"> | null,
): { region: R; battleCells: string[] }[] {
  if (!surface) return [];
  const focusSet = surface.focusCells.length > 0 ? new Set(surface.focusCells) : null;
  const zones: { region: R; battleCells: string[] }[] = [];
  for (const region of regions) {
    if (region.region_role !== "zone") continue;
    if ((region.zone_payload.movement_cost ?? 1) <= 1) continue;
    const battleCells = region.cells.map((c) => regionCellToBattleCell(c, surface.calibration));
    if (focusSet === null || battleCells.some((c) => focusSet.has(c))) zones.push({ region, battleCells });
  }
  return zones;
}

/**
 * What the zones do to a walk. Difficult ground is what `terrainZonesOf` keeps; impassable ground counts on the whole
 * map, a room fight too, because like rock it stops whoever leaves the room.
 */
export function zoneGroundOf(
  regions: readonly PlanRegion[],
  surface: Pick<BattleSurface, "focusCells" | "calibration"> | null,
): ZoneGround {
  const everywhere = surface && { focusCells: [], calibration: surface.calibration };
  return {
    difficult: new Set(terrainZonesOf(regions, surface).flatMap((z) => (isImpassable(z.region) ? [] : z.battleCells))),
    impassable: new Set(terrainZonesOf(regions, everywhere).flatMap((z) => (isImpassable(z.region) ? z.battleCells : []))),
  };
}
