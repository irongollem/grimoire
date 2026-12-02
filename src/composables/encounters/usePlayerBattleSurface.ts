import { computed, toRaw } from "vue";
import { liveState } from "@/composables/encounters/useEncounterLive";
import { usePlayerVisibleLocation } from "@/composables/locations/useLocations";
import { resolveBattleSurface, type SurfaceLocation } from "@/lib/battlemap/roomBridge";
import { isInteriorType } from "@/lib/locations/tiers";
import { primaryImage } from "@/lib/locations/mapStack";

/**
 * Where a player's battle map stands (#1383). `ready` is the only state with a map to draw; every other state has a
 * sentence the screen can say, and none of them reads as "loading" once the reads have settled.
 */
export type PlayerBattleStatus =
  | "no-fight"
  | "no-place"
  | "loading"
  | "failed"
  | "unreadable"
  | "uncalibrated"
  | "ready";

const MESSAGES: Record<Exclude<PlayerBattleStatus, "ready">, string> = {
  "no-fight": "No live encounter right now.",
  "no-place": "This encounter has no battle map.",
  loading: "Loading location…",
  failed: "The map could not be loaded. Try again in a moment.",
  unreadable: "The DM hasn't shared this map yet.",
  uncalibrated: "The DM hasn't calibrated this map yet.",
};

/**
 * The map a player's fight is drawn on, from the live state the player may read. The fight's place is read by id; a
 * room the audience does not list comes back empty from `get_player_visible_locations`, so its type and its parent
 * come from the state itself (`location_type`, `location_parent_id`: structure only), and the parent site, whose map
 * is readable by id while the fight runs, is read from there. Which map that is, is `resolveBattleSurface`'s rule, the
 * DM's own.
 */
export function usePlayerBattleSurface() {
  const placeId = computed(() => liveState.value?.location_id ?? "");
  const place = usePlayerVisibleLocation(placeId);

  // The row when it is readable; otherwise the structure the state carries, with no map of its own.
  const placeType = computed(() => place.data.value?.location_type ?? liveState.value?.location_type ?? null);
  const parentId = computed(() => place.data.value?.parent_id ?? liveState.value?.location_parent_id ?? null);
  const parentIdToRead = computed(() => (placeType.value && isInteriorType(placeType.value) ? (parentId.value ?? "") : ""));
  const parent = usePlayerVisibleLocation(parentIdToRead);

  const placeSurface = computed<SurfaceLocation | null>(() => {
    if (place.data.value) return place.data.value;
    if (!placeId.value || !placeType.value) return null;
    return {
      id: placeId.value,
      location_type: placeType.value,
      map_url: null,
      grid_calibration: null,
      map_layer_url: null,
      map_layer_stand_url: null,
      map_layer_stand_live_url: null,
      map_layer_calibration: null,
      plan_size: null,
      map_live: null,
    };
  });

  // The room's traced cells only focus the DM's camera; the phone draws the whole plan, so it needs no regions.
  const surface = computed(() =>
    resolveBattleSurface<SurfaceLocation>({
      encounterLocation: placeSurface.value,
      parent: parent.data.value ?? null,
      regions: [],
      plain: toRaw,
    }),
  );

  const status = computed<PlayerBattleStatus>(() => {
    if (!liveState.value) return "no-fight";
    if (!liveState.value.location_id) return "no-place";
    if (place.isError.value || parent.isError.value) return "failed";
    if (place.isLoading.value || parent.isLoading.value) return "loading";
    if (surface.value) return "ready";
    // Something readable with a map on it but no grid is the DM's to finish; anything else is not shared with them.
    const seen = primaryImage(place.data.value) ?? primaryImage(parent.data.value);
    return seen ? "uncalibrated" : "unreadable";
  });

  const message = computed(() => (status.value === "ready" ? null : MESSAGES[status.value]));

  return { surface, status, message };
}
