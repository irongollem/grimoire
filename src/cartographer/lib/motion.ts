// Whether a Drawing has anything that moves (#1125 frames 16-17): flowing water, swaying props, any light (a warm one flickers, the rest pulse). The Motion button shows only then. Built from the same predicates the live snapshot uses
// (`objectSway`, `dressingSway`, `gatherLightSources`, a pack's `motion` overlays), so the button never offers
// motion the snapshot would not animate. No vue, no DOM.

import type { DressingCatalog } from "@/cartographer/public/lib/dressing";
import { dressingSway, objectSway } from "@/cartographer/lib/sway";
import { gatherLightSources } from "@/cartographer/public/lib/drawLights";
import type { TilePackRuntime } from "@/cartographer/public/lib/packLoader";
import type { DungeonMapLayers } from "@/types/dungeonMap.types";

/** How often the motion snapshot is rebuilt while a drag is still under way (`createSnapshotScheduler`). */
export const MOTION_REBUILD_INTERVAL_MS = 250;

function packsWithOverlays(
  cells: Record<string, { pack_id: string }>,
  runtimes: ReadonlyMap<string, TilePackRuntime>,
  key: "terrainWater" | "solidBlock",
): boolean {
  const seen = new Set<string>();
  for (const cell of Object.values(cells)) {
    if (seen.has(cell.pack_id)) continue;
    seen.add(cell.pack_id);
    if ((runtimes.get(cell.pack_id)?.manifest.motion?.[key]?.length ?? 0) > 0) return true;
  }
  return false;
}

export function mapHasMotion(
  layers: DungeonMapLayers,
  runtimes: ReadonlyMap<string, TilePackRuntime>,
  dressing: DressingCatalog,
): boolean {
  if (Object.values(layers.ground).some((region) => region.category === "terrainWater" &&
    (runtimes.get(region.material.pack_id)?.manifest.motion?.terrainWater?.length ?? 0) > 0)) return true;
  if (packsWithOverlays(layers.solidBlock, runtimes, "solidBlock")) return true;
  for (const obj of Object.values(layers.object)) if (objectSway(obj, runtimes.get(obj.pack_id) ?? null)) return true;
  for (const placement of Object.values(layers.dressing)) {
    if (dressingSway(dressing.get(placement.prop_id))) return true;
  }
  const lights = gatherLightSources(layers, (id) => runtimes.get(id) ?? null, dressing, null);
  return lights.length > 0;
}
