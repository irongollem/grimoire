/**
 * "Keep this map" (#1456): upload the sheet, then write it and its recipe to the place, but only over the row the
 * DM was looking at. Someone else's kept map is never painted over.
 */
import { ref } from "vue";
import { useQueryClient } from "@tanstack/vue-query";
import { useConfirm } from "@/composables/useConfirm";
import { useImageUpload } from "@/composables/useImageUpload";
import { LOCATIONS_QUERY_KEY } from "@/composables/locations/useLocations";
import { useToast } from "@/composables/useToast";
import { deleteLocalMap } from "@/lib/mapImport/localMedia";
import { MAP_STILL_MAX_PX } from "@/lib/mapImport/mapStill";
import { reportHandledError } from "@/lib/observability/sentry";
import { releaseStoredUrl } from "@/lib/storage";
import { supabase } from "@/lib/supabase";
import { keepUpdate, replacesForeignPicture } from "@/mapwright/lib/place/keepUpdate";
import { parsePlaceRecipe, type PlaceRecipe } from "@/mapwright/public/placeRecipe";
import type { View } from "@/mapwright/public/types";
import type { Location, MapScale } from "@/types/location.types";

type FreshRow = Pick<Location, "id" | "updated_at" | "map_url" | "map_pins" | "map_scale" | "map_recipe">;

export interface KeepRequest {
  place: Pick<Location, "id" | "name" | "map_url" | "map_recipe">;
  /** The recipe the place held when the screen opened; null when it held none. */
  opened: PlaceRecipe | null;
  /** The view that recipe draws, which the place's pins sit on. */
  oldView: View | null;
  unit: MapScale["unit"];
  draw: () => Promise<{ png: Blob; view: View; recipe: PlaceRecipe }>;
}

const CHANGED_UNDERNEATH = "Someone else kept a different map for this place.";

async function readRow(id: string): Promise<FreshRow> {
  const { data, error } = await supabase
    .from("locations")
    .select("id, updated_at, map_url, map_pins, map_scale, map_recipe")
    .eq("id", id)
    .single()
    .overrideTypes<FreshRow, { merge: false }>();
  if (error) throw error;
  return data;
}

export function useKeepMap() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const { upload, uploadError } = useImageUpload("location-images", { maxPx: MAP_STILL_MAX_PX });
  const queryClient = useQueryClient();
  const keeping = ref(false);

  function confirmReplace(name: string): Promise<boolean> {
    return confirm(
      `Replace ${name}'s picture with this map? Its pins stay where they are on the sheet; its grid goes with the old picture.`,
      { confirmLabel: "Replace", danger: true },
    );
  }

  /** Writes over the row just read. False when the DM declines; throws when it cannot be written. */
  async function write(request: KeepRequest, newUrl: string, drawn: { view: View; recipe: PlaceRecipe }, agreed: boolean) {
    const openedKey = JSON.stringify(request.opened);
    for (let attempt = 0; attempt < 2; attempt++) {
      const row = await readRow(request.place.id);
      if (JSON.stringify(parsePlaceRecipe(row.map_recipe)) !== openedKey) throw new Error(CHANGED_UNDERNEATH);
      // A picture added while the screen was open has not been asked about yet.
      if (!agreed && replacesForeignPicture(row)) {
        if (!(await confirmReplace(request.place.name))) return null;
        agreed = true;
      }
      const { update, clamped } = keepUpdate({
        row,
        newUrl,
        recipe: drawn.recipe,
        newView: drawn.view,
        oldView: request.oldView,
        unit: request.unit,
      });
      const { data, error } = await supabase
        .from("locations")
        .update(update)
        .eq("id", row.id)
        .eq("updated_at", row.updated_at)
        .select("id");
      if (error) throw error;
      if (data.length > 0) return { clamped };
    }
    throw new Error("The place changed while the map was being saved. Try again.");
  }

  /** True once the map is on the place. */
  async function keep(request: KeepRequest): Promise<boolean> {
    if (keeping.value) return false;
    keeping.value = true;
    let newUrl: string | null = null;
    let written = false;
    try {
      const foreign = replacesForeignPicture(request.place);
      if (foreign && !(await confirmReplace(request.place.name))) return false;
      const drawn = await request.draw();
      newUrl = await upload(new File([drawn.png], "map.png", { type: "image/png" }));
      if (!newUrl) throw new Error(uploadError.value ?? "The map could not be uploaded.");
      const outcome = await write(request, newUrl, drawn, foreign);
      if (!outcome) return false;
      written = true;
      // The old picture is released by the server once the row stops naming it (#1422).
      await deleteLocalMap(request.place.id);
      void queryClient.invalidateQueries({ queryKey: [LOCATIONS_QUERY_KEY] });
      if (outcome.clamped > 0) {
        const pins = outcome.clamped === 1 ? "1 pin was" : `${outcome.clamped} pins were`;
        toast.info(`${pins} moved to the edge of the new map.`);
      }
      return true;
    } catch (error) {
      toast.error(toast.fromError(error));
      // What is cached is what led here, so read the place again.
      void queryClient.invalidateQueries({ queryKey: [LOCATIONS_QUERY_KEY] });
      return false;
    } finally {
      // No row names the upload, so nothing would ever release it; the server refuses if the write did land.
      if (newUrl && !written) {
        void releaseStoredUrl(newUrl).catch((err: unknown) => reportHandledError(err, "mapwright:release-unkept"));
      }
      keeping.value = false;
    }
  }

  return { keeping, keep };
}
