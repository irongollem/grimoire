/**
 * "Keep this map" (#1456): upload the sheet, then write it and its recipe to the place, but only over the row the
 * DM was looking at. If anything Keep overwrites changed elsewhere, nothing is written.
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
import type { ChildPlace } from "@/mapwright/lib/place/pins";
import { fitsStorage, offersGeneratedMap, parsePlaceRecipe, stampRecipe, type PlaceRecipe } from "@/mapwright/public/placeRecipe";
import type { View } from "@/mapwright/public/types";
import type { Location, MapScale } from "@/types/location.types";

/** What Keep overwrites, and what decides whether a place takes a rolled map at all. */
const GUARDED = [
  "map_url",
  "map_recipe",
  "map_scale",
  "map_pins",
  "map_motion",
  "grid_calibration",
  "is_battle_map",
  "map_layer_url",
  "map_layer_stand_url",
  "source_map_id",
  "plan_size",
  "location_type",
] as const;

type GuardedRow = Pick<Location, (typeof GUARDED)[number]>;
type FreshRow = GuardedRow & Pick<Location, "id" | "updated_at">;

export interface KeepRequest {
  /** The place as it was when the screen opened. */
  place: GuardedRow & Pick<Location, "id" | "name">;
  /** The view the place's picture was kept with, which its pins sit on; null when Mapwright did not draw it. */
  oldView: View | null;
  unit: MapScale["unit"];
  /** The place's children, and those of them the DM took off the map. */
  places?: readonly ChildPlace[];
  removed?: ReadonlySet<string>;
  draw: () => Promise<{ png: Blob; view: View; recipe: PlaceRecipe }>;
}

/** The place is not what the DM was looking at any more; the screen offers to load it again. */
class PlaceChanged extends Error {}

function whatChanged(opened: GuardedRow, now: GuardedRow): string | null {
  if (now.map_url !== opened.map_url) return "This place's picture was changed elsewhere.";
  const recipeOf = (row: GuardedRow) => JSON.stringify(parsePlaceRecipe(row.map_recipe));
  if (recipeOf(now) !== recipeOf(opened)) return "Someone else kept a different map for this place.";
  const moved = GUARDED.some((key) => key !== "map_recipe" && JSON.stringify(now[key]) !== JSON.stringify(opened[key]));
  return moved || !offersGeneratedMap(now) ? "This place was changed elsewhere." : null;
}

async function readRow(id: string): Promise<FreshRow> {
  const { data, error } = await supabase
    .from("locations")
    .select(["id", "updated_at", ...GUARDED].join(", "))
    .eq("id", id)
    .single()
    .overrideTypes<FreshRow, { merge: false }>();
  if (error) throw error;
  return data;
}

/**
 * Which of these places players may see. A pin is shown to all players or to none, so only a place the whole party
 * sees counts: one revealed to named characters would give its name to the others.
 */
async function partyPlaces(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data, error } = await supabase.from("locations").select("id, audience").in("id", ids);
  if (error) throw error;
  return new Set(data.filter((place) => place.audience === "party").map((place) => place.id));
}

/** As long as an upload's file name, to measure the recipe before there is one. */
const UPLOAD_URL_STAND_IN = "x".repeat(64);

export function useKeepMap() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const { upload, uploadError } = useImageUpload("location-images", { maxPx: MAP_STILL_MAX_PX });
  const queryClient = useQueryClient();
  const keeping = ref(false);
  /** Why the last Keep found a different place from the one opened; null while it has not. */
  const changed = ref<string | null>(null);
  let discarded = false;
  let question: Promise<boolean> | null = null;
  let writing = false;
  let running: Promise<boolean> = Promise.resolve(false);

  /**
   * The DM is leaving mid-Keep. Nothing is written while `ask` is open, and a "yes" means the map is not saved. A
   * write already on its way cannot be taken back, so it is waited for instead of being offered for discarding.
   */
  async function discard(ask: () => Promise<boolean>): Promise<boolean> {
    if (writing && (await running)) return true;
    question = ask().then((yes) => {
      if (yes) discarded = true;
      return yes;
    });
    try {
      return await question;
    } finally {
      question = null;
    }
  }

  /** Writes over the row just read. False when the DM discards; throws when it cannot be written. */
  async function write(request: KeepRequest, newUrl: string, drawn: { view: View; recipe: PlaceRecipe }) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const row = await readRow(request.place.id);
      const difference = whatChanged(request.place, row);
      if (difference) throw new PlaceChanged(difference);
      const pinned = new Set(row.map_pins.map((pin) => pin.child_location_id));
      const revealed = await partyPlaces(
        drawn.recipe.town.pins.flatMap((pin) => (pin.locationId && !pinned.has(pin.locationId) ? [pin.locationId] : [])),
      );
      const { update, clamped } = keepUpdate({
        row,
        newUrl,
        recipe: drawn.recipe,
        newView: drawn.view,
        oldView: request.oldView,
        unit: request.unit,
        places: request.places,
        removed: request.removed,
        revealed,
      });
      while (question) await question;
      if (discarded) return null;
      writing = true;
      const { data, error } = await supabase
        .from("locations")
        .update(update)
        .eq("id", row.id)
        .eq("updated_at", row.updated_at)
        .select("id");
      writing = false;
      if (error) throw error;
      if (data.length > 0) return { clamped };
    }
    throw new Error("The place changed while the map was being saved. Try again.");
  }

  /** True once the map is on the place. */
  function keep(request: KeepRequest): Promise<boolean> {
    if (keeping.value) return Promise.resolve(false);
    running = run(request);
    return running;
  }

  async function run(request: KeepRequest): Promise<boolean> {
    keeping.value = true;
    changed.value = null;
    discarded = false;
    let newUrl: string | null = null;
    let written = false;
    try {
      if (replacesForeignPicture(request.place)) {
        const agreed = await confirm(
          `Replace ${request.place.name}'s picture with this map? Its pins stay where they are on the sheet; its grid goes with the old picture.`,
          { confirmLabel: "Replace", danger: true },
        );
        if (!agreed) return false;
      }
      const drawn = await request.draw();
      if (!fitsStorage(stampRecipe(drawn.recipe, UPLOAD_URL_STAND_IN, drawn.view))) {
        throw new Error("This map holds too much to be saved. Unlock a part of it, then keep it again.");
      }
      newUrl = await upload(new File([drawn.png], "map.png", { type: "image/png" }));
      if (!newUrl) throw new Error(uploadError.value ?? "The map could not be uploaded.");
      const outcome = await write(request, newUrl, drawn);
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
      if (error instanceof PlaceChanged) changed.value = error.message;
      else toast.error(toast.fromError(error));
      // What is cached is what led here, so read the place again.
      void queryClient.invalidateQueries({ queryKey: [LOCATIONS_QUERY_KEY] });
      return false;
    } finally {
      // No row names the upload, so nothing would ever release it; the server refuses if the write did land.
      if (newUrl && !written) {
        void releaseStoredUrl(newUrl).catch((err: unknown) => reportHandledError(err, "mapwright:release-unkept"));
      }
      writing = false;
      keeping.value = false;
    }
  }

  return { keeping, changed, keep, discard };
}
