import { ref, toValue, type MaybeRefOrGetter } from "vue";
import { useConfirm } from "@/composables/useConfirm";
import { useImageUpload } from "@/composables/useImageUpload";
import { useToast } from "@/composables/useToast";
import { useUpdateLocation } from "@/composables/locations/useLocations";
import { releaseStoredUrl } from "@/lib/storage";
import { reportHandledError } from "@/lib/observability/sentry";
import { storePicture } from "@/lib/mapImport/storePicture";
import { deleteLocalMap } from "@/lib/mapImport/localMedia";
import { MAP_STILL_MAX_PX } from "@/lib/mapImport/mapStill";
import { parseMapRecipe } from "@/mapwright/public/placeRecipe";
import type { GridCalibration, Location } from "@/types/location.types";

type PictureHost = Pick<Location, "id" | "map_url" | "map_motion" | "is_battle_map" | "map_recipe">;

/**
 * Every write a place's Picture layer makes (#1125, frame 07): upload or replace (moving maps kept on this device),
 * remove, line up the grid, and the battle-map flag. The workbench's Picture palette and the Atlas map's own
 * buttons are both drawn from this, so a Picture behaves the same wherever it is edited.
 */
export function usePlacePicture(place: MaybeRefOrGetter<PictureHost>) {
  const toast = useToast();
  const { confirm } = useConfirm();
  const { upload } = useImageUpload("location-images", { maxPx: MAP_STILL_MAX_PX });
  const update = useUpdateLocation();
  const busy = ref(false);

  async function run(job: () => Promise<void>): Promise<void> {
    if (busy.value) return;
    busy.value = true;
    try {
      await job();
    } catch (e) {
      toast.error(toast.fromError(e));
    } finally {
      busy.value = false;
    }
  }

  function setPicture(file: File): Promise<void> {
    return run(async () => {
      const current = toValue(place);
      // The database drops a rolled map's recipe with its picture, so say so before it goes.
      const rolled = parseMapRecipe(current.map_recipe);
      if (rolled) {
        const paid = rolled.painted ? " The painting goes too, and it was paid for." : "";
        const ok = await confirm(
          `Replace this picture? The rolled map's settings go with it, so the map can no longer be changed.${paid}`,
          { confirmLabel: "Replace", danger: true },
        );
        if (!ok) return;
      }
      const stored = await storePicture(file, current.id, upload);
      try {
        await update.mutateAsync({ id: current.id, update: { map_url: stored.mapUrl, map_motion: stored.motion } });
      } catch (e) {
        // No row names the upload, so nothing would ever release it; the server refuses if the write did land.
        void releaseStoredUrl(stored.mapUrl).catch((err: unknown) => reportHandledError(err, "placePicture:release-unsaved"));
        throw e;
      }
      // The replaced still is released by the server once the row stops naming it (#1422).
      if (!stored.motion) await deleteLocalMap(current.id);
      if (stored.couldNotKeepMoving) {
        toast.info("This browser cannot keep a moving map on the device, so the still was added instead.");
      }
    });
  }

  function removePicture(): Promise<void> {
    return run(async () => {
      const current = toValue(place);
      const rolled = parseMapRecipe(current.map_recipe);
      const paid = rolled?.painted ? " The painting was paid for." : "";
      const settings = rolled ? ` So do the rolled map's settings.${paid}` : "";
      const ok = await confirm(`Remove this picture? Its grid goes with it.${settings}`, { confirmLabel: "Remove", danger: true });
      if (!ok) return;
      await update.mutateAsync({ id: current.id, update: { map_url: null, grid_calibration: null, map_motion: null } });
      await deleteLocalMap(current.id);
    });
  }

  function setCalibration(calibration: GridCalibration): Promise<void> {
    return run(async () => {
      await update.mutateAsync({ id: toValue(place).id, update: { grid_calibration: calibration } });
    });
  }

  function setBattleMap(value: boolean): Promise<void> {
    return run(async () => {
      await update.mutateAsync({ id: toValue(place).id, update: { is_battle_map: value } });
    });
  }

  return { busy, setPicture, removePicture, setCalibration, setBattleMap };
}
