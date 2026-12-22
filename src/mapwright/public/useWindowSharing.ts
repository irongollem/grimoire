/*
 * Keeps every shared window of the active campaign published (#1456, decision 7): draws the players' picture where it
 * is missing or no longer current, uploads it and stamps the window's recipe. Mounted by the DM's Atlas.
 */
import { computed, onScopeDispose, ref, watch } from "vue";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { useImageUpload } from "@/composables/useImageUpload";
import { LOCATIONS_QUERY_KEY, allLocationsQuery, useAllLocations } from "@/composables/locations/useLocations";
import { useToast } from "@/composables/useToast";
import { MAP_STILL_MAX_PX } from "@/lib/mapImport/mapStill";
import { reportHandledError } from "@/lib/observability/sentry";
import { releaseStoredUrl } from "@/lib/storage";
import { getCurrentUser, supabase } from "@/lib/supabase";
import type { Json } from "@/types/database.generated";
import { chainAbove, readRows, type HostRow } from "@/mapwright/public/usePlaceMap";
import { windowHost } from "@/mapwright/public/window";
import { renderWindow } from "@/mapwright/public/windowPicture";
import { isCurrent, parseShared, wantedPublication, type WantedPublication } from "@/mapwright/public/windowShare";
import { useCampaignStore } from "@/stores/campaign";
import type { Location } from "@/types/location.types";

type WindowRow = Pick<Location, "id" | "parent_id" | "name" | "location_type" | "map_scale" | "map_recipe">;
type PlaceRow = Pick<Location, "id" | "parent_id" | "name">;

/** Module-wide, so leaving the Atlas and coming back neither draws two at once nor publishes a state twice. */
let queue: Promise<void> = Promise.resolve();
const queued = new Set<string>();
/**
 * The state each window was last published in: not published twice, so two devices on different builds cannot
 * republish in turns. A window moved and moved back is published again.
 */
const published = new Map<string, string>();
/** The state a window last failed in: left alone by data changes, tried again as `useWindowSharing` says. */
const failed = new Map<string, string>();
/** A state whose write matched no row once: a cancel. A second time it is a refusal, and counts as a failure. */
const missed = new Map<string, string>();
/** Failed states already reported to the DM, so a retry says nothing. */
const told = new Set<string>();

/** Test seam. */
export function forgetWindowAttempts(): void {
  published.clear();
  failed.clear();
  missed.clear();
  told.clear();
  queued.clear();
  queue = Promise.resolve();
}

async function readSharedWindows(campaignId: string, id?: string): Promise<WindowRow[]> {
  let query = supabase
    .from("locations")
    .select("id, parent_id, name, location_type, map_scale, map_recipe")
    .eq("campaign_id", campaignId)
    .eq("is_map_shared", true)
    // Players get a window's own picture where it has one.
    .is("map_url", null)
    .eq("map_recipe->>maker", "window");
  if (id) query = query.eq("id", id);
  const { data, error } = await query.overrideTypes<WindowRow[], { merge: false }>();
  if (error) throw error;
  return data;
}

/** The publication a window is missing, or null when there is none to make. */
function missing(
  place: WindowRow,
  rows: ReadonlyMap<string, HostRow>,
  places: readonly PlaceRow[],
): { wanted: WantedPublication; key: string } | null {
  const host = windowHost(place, rows);
  const wanted = host && wantedPublication(place, host, places);
  if (!wanted) return null;
  const shared = parseShared(place.map_recipe);
  if (shared && isCurrent(shared, wanted)) return null;
  const key = JSON.stringify([place.id, wanted.stamp, wanted.drawing.unlettered]);
  return published.get(place.id) === key || failed.get(place.id) === key ? null : { wanted, key };
}

const byId = <T extends { id: string }>(rows: readonly T[]) => new Map(rows.map((row) => [row.id, row]));

export function useWindowSharing(): void {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  const toast = useToast();
  const queryClient = useQueryClient();
  const { upload, uploadError } = useImageUpload("location-images", { maxPx: MAP_STILL_MAX_PX });

  // All three under the locations key or its reads, so the campaign's doorbell brings every change that matters.
  const windows = useQuery({
    queryKey: computed(() => [LOCATIONS_QUERY_KEY, campaignId.value, "shared-windows"] as const),
    enabled: () => campaignId.value !== null,
    queryFn: () => {
      if (campaignId.value === null) throw new Error("Shared windows read without a campaign");
      return readSharedWindows(campaignId.value);
    },
  });
  const places = useAllLocations(() => !!windows.data.value?.length);
  const above = computed(() => {
    const index = byId(places.data.value ?? []);
    return [...new Set((windows.data.value ?? []).flatMap((w) => chainAbove(w, index)))].sort();
  });
  const hosts = useQuery({
    queryKey: computed(() => [LOCATIONS_QUERY_KEY, "window-hosts", ...above.value]),
    queryFn: () => readRows(above.value),
    enabled: () => above.value.length > 0,
  });

  // A failure is tried again on the next mount, on sharing again and back online.
  failed.clear();
  missed.clear();
  /** Bumped to look again when nothing in the data has changed. */
  const retries = ref(0);
  function retry(): void {
    failed.clear();
    missed.clear();
    retries.value++;
  }
  window.addEventListener("online", retry);
  onScopeDispose(() => window.removeEventListener("online", retry));
  watch(
    () => windows.data.value,
    (shared) => {
      if (!shared) return;
      for (const seen of [failed, missed]) {
        for (const id of seen.keys()) if (!shared.some((w) => w.id === id)) seen.delete(id);
      }
    },
    { immediate: true },
  );

  const due = computed<string[]>(() => {
    void retries.value;
    const list = places.data.value;
    const rows = hosts.data.value;
    if (!windows.data.value || !list || !rows || windows.isError.value || places.isError.value || hosts.isError.value) return [];
    const index = byId(rows);
    return windows.data.value.filter((w) => missing(w, index, list)).map((w) => w.id);
  });

  /** Draws from rows read now, never from the cache: a place made a moment ago must not be lettered. */
  async function publish(id: string, campaignOf: string, owner: string): Promise<void> {
    // Signed out or another account since this was queued: an upload would land in that account's folder.
    const stopped = () => getCurrentUser()?.id !== owner;
    let place: WindowRow | undefined;
    let next: ReturnType<typeof missing>;
    try {
      [place] = await readSharedWindows(campaignOf, id);
      if (!place) return;
      const list = await allLocationsQuery(campaignOf).queryFn();
      const chain = chainAbove(place, byId(list));
      if (chain.length === 0) return;
      next = missing(place, byId(await readRows(chain)), list);
    } catch (error) {
      // Nothing was tried, so the next change to the data asks again.
      reportHandledError(error, "mapwright:publish-window-read");
      return;
    }
    if (!next || stopped()) return;
    const { wanted, key } = next;

    let url: string | null = null;
    let written = false;
    try {
      const { png, printed } = await renderWindow(wanted.drawing);
      if (stopped()) return;
      url = await upload(new File([png], "map.png", { type: "image/png" }));
      if (stopped()) return;
      if (!url) throw new Error(uploadError.value ?? "The map could not be uploaded.");
      const window = wanted.stamp.window;
      const { data, error } = await supabase
        .from("locations")
        .update({ map_recipe: { maker: "window", window, shared: { ...wanted.stamp, url, printed } } as unknown as Json })
        .eq("id", id)
        // Moved or no longer shared since the read: write nothing.
        .eq("is_map_shared", true)
        .contains("map_recipe", { maker: "window", window })
        .select("id");
      if (error) throw error;
      written = data.length > 0;
      if (!written) {
        // Unshared or moved while drawn, so sharing again publishes. Twice for one state is a write that is refused.
        if (missed.get(id) === key) failed.set(id, key);
        else missed.set(id, key);
        return;
      }
      published.set(id, key);
      failed.delete(id);
      void queryClient.invalidateQueries({ queryKey: [LOCATIONS_QUERY_KEY] });
    } catch (error) {
      if (stopped()) return;
      failed.set(id, key);
      if (!told.has(key)) {
        told.add(key);
        toast.error(`Players' map of ${place.name} could not be published. ${toast.fromError(error)}`);
      }
      reportHandledError(error, "mapwright:publish-window");
    } finally {
      // The server refuses if the write did land.
      if (url && !written) {
        void releaseStoredUrl(url).catch((error: unknown) => reportHandledError(error, "mapwright:release-unkept"));
      }
    }
  }

  watch(
    due,
    (ids) => {
      const campaignOf = campaignId.value;
      const owner = getCurrentUser()?.id;
      if (campaignOf === null || !owner) return;
      for (const id of ids) {
        if (queued.has(id)) continue;
        queued.add(id);
        queue = queue.then(() => {
          queued.delete(id);
          return publish(id, campaignOf, owner);
        });
      }
    },
    { immediate: true },
  );
}
