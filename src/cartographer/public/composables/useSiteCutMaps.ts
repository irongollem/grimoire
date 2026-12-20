/*
 * Makes a battle map out of a cut square, and takes it away again (#1456 story 17).
 */
import { canvasMeasure } from "@/cartographer/lib/annotationFit";
import { useQueryClient } from "@tanstack/vue-query";
import { allLibraryDressingQuery } from "@/cartographer/composables/useLibraryDressing";
import { fetchLibraryPacks, LIBRARY_PACKS_KEY } from "@/cartographer/composables/useLibraryTilePacks";
import { cutRoomShapes, siteCutLayers } from "../lib/siteCut";
import type { SiteCut } from "../lib/siteCut.types";
import { resolveCutMaterials } from "../lib/siteCutMaterials";
import { useCreateDungeonMap, useDeleteDungeonMap } from "./useDungeonMaps";

export interface SiteCutMap {
  /** The caller's own id: creating again with it rewrites that map instead of adding one. */
  id: string;
  name: string;
  campaignId: string | null;
  cut: SiteCut;
  /** The buildings of the cut picked to be rooms of the place. */
  buildingIds: readonly string[];
}

export function useSiteCutMaps() {
  const queryClient = useQueryClient();
  const createMap = useCreateDungeonMap();
  const deleteMap = useDeleteDungeonMap();

  /** Writes the map and answers the ground of each picked building, by its id. */
  async function create({ id, name, campaignId, cut, buildingIds }: SiteCutMap) {
    const [packs, props] = await Promise.all([
      queryClient.ensureQueryData({ queryKey: [LIBRARY_PACKS_KEY], queryFn: fetchLibraryPacks }),
      queryClient.ensureQueryData(allLibraryDressingQuery),
    ]);
    const materials = resolveCutMaterials(packs);
    const layers = siteCutLayers(cut, materials, props, canvasMeasure(new OffscreenCanvas(1, 1).getContext("2d")!), () =>
      crypto.randomUUID(),
    );
    await createMap.mutateAsync({ id, name, campaign_id: campaignId, layers, default_pack_id: materials.ground.pack_id });
    return cutRoomShapes(cut, layers, buildingIds);
  }

  async function remove(id: string): Promise<void> {
    await deleteMap.mutateAsync(id);
  }

  return { create, remove };
}
