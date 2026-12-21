// ── "Start drawing" for a site's own Drawing layer (#884) ──
//
// A site that already has a drawing needs nothing here. A site with none needs
// one created, named after the site, so the editor it opens next has a row to
// autosave onto.
import { useCreateDungeonMap } from "@/cartographer/public/composables/useDungeonMaps";
import { useUpdateLocation } from "@/composables/locations/useLocations";
import type { Location } from "@/types/location.types";

export function useOpenSiteDrawing() {
  const createDungeonMap = useCreateDungeonMap();
  const updateLocation = useUpdateLocation();

  async function openDrawing(site: Pick<Location, "id" | "name" | "source_map_id">): Promise<void> {
    if (site.source_map_id) return; // already showing in the embedded workbench
    const created = await createDungeonMap.mutateAsync({ name: site.name });
    await updateLocation.mutateAsync({ id: site.id, update: { source_map_id: created.id } });
  }

  return { openDrawing };
}
