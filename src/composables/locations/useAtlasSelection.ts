/**
 * Which place the Atlas has on its table, and which one the details card reads (#1460, design 13).
 *
 * The place on the table lives in the address (`/locations?at=<id>`), so Back walks the trail of places visited. The
 * details card reads the pin picked on that map, else the place itself. The Atlas always opens on a place: the last
 * one visited, else the first at the top of the tree.
 */
import { computed, watch } from "vue";
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";
import { useAtlasSource } from "@/composables/locations/atlasSource";
import { atlasTabOf } from "@/lib/locations/atlasCards";
import { ancestorIds, buildAtlasIndex, loneBranchChain } from "@/lib/locations/tree";
import { useCampaignStore } from "@/stores/campaign";
import { useLocationsUiStore } from "@/stores/ui/locations";

export function useAtlasSelection() {
  const ui = useLocationsUiStore();
  const route = useRoute();
  const router = useRouter();
  const { activeCampaignId } = storeToRefs(useCampaignStore());
  const source = useAtlasSource();
  const { data: locations, isLoading, isError } = source.usePlaces();
  const places = computed(() => locations.value ?? []);
  const index = computed(() => buildAtlasIndex(places.value));

  // Leaving the Atlas changes the query before this unmounts; nothing here may navigate then.
  const home = route.path;
  const at = computed(() => (typeof route.query.at === "string" && route.query.at ? route.query.at : null));
  const onBoards = computed(() => atlasTabOf(route.query) === "notice-boards");
  // The notice boards drop `at`; the last place stays on the table beside them (frame 26).
  // A reader with no places at all has nothing on the table, whatever the address still says.
  const none = computed(() => locations.value !== undefined && locations.value.length === 0);
  const tableId = computed(() => (none.value ? null : (at.value ?? (onBoards.value ? fallbackId() : null))));
  const detailId = computed(() => (none.value ? null : (ui.atlasPinSelectedId ?? tableId.value)));

  const table = source.usePlace(tableId);
  const detail = source.usePlace(detailId);
  const tablePlace = computed(() => (tableId.value ? (table.data.value ?? null) : null));
  const detailPlace = computed(() => (detailId.value ? (detail.data.value ?? null) : null));
  const detailFailed = computed(() => !!detailId.value && detail.isError.value);
  const detailLoading = computed(() =>
    detailId.value ? !detailPlace.value && !detailFailed.value : isLoading.value,
  );

  /**
   * A tree nobody has opened yet in this campaign, whose top level has a single branch, opens down that branch.
   * Decided once per campaign per visit, so "Collapse all" is not undone under the DM's hand.
   *
   * Registered before the watchers that follow: revealing the selected place writes expanded ids, and this has to
   * look before they do.
   */
  const autoOpened = new Set<string>();
  watch(
    index,
    (idx) => {
      const campaignId = activeCampaignId.value;
      if (!campaignId || idx.byId.size === 0 || autoOpened.has(campaignId)) return;
      autoOpened.add(campaignId);
      if ([...ui.locationsExpanded].some((id) => idx.byId.has(id))) return;
      const [root, ...others] = idx.rootIds.filter((id) => idx.childIds.has(id));
      if (root === undefined || others.length > 0) return;
      ui.revealLocationPath([root, ...loneBranchChain(idx, root)]);
    },
    { immediate: true },
  );

  // A campaign switched under the open Atlas leaves the old campaign's place in the address.
  watch(activeCampaignId, (campaignId, previous) => {
    if (!campaignId || !previous) return;
    const { at: was, edit: _edit, ...rest } = route.query;
    if (was !== undefined) void router.replace({ query: rest });
  });

  /** The place a bare Atlas opens on. A remembered id can outlive its place, so the loaded index decides. */
  function fallbackId(): string | null {
    const campaignId = activeCampaignId.value;
    const recent = campaignId ? (ui.locationsRecent[campaignId]?.ids ?? []) : [];
    return recent.find((id) => index.value.byId.has(id)) ?? index.value.rootIds[0] ?? null;
  }

  // `replace`: opening on a place is not a navigation the DM made, so Back must not bounce through the bare Atlas.
  function openFallback(): void {
    const id = fallbackId();
    if (!id || id === at.value) return;
    void router.replace({ query: { ...route.query, at: id } });
  }

  watch(
    [at, index, onBoards],
    ([id, idx, boards]) => {
      // The notice boards have no place under them; writing one in would bounce the DM back to Places.
      if (!id && !boards && route.path === home && idx.byId.size > 0) openFallback();
    },
    { immediate: true },
  );

  // The place in the address is gone: deleted, hidden, or out of this campaign's scope. So may the picked pin's be.
  watch(index, (idx, before) => {
    const pin = ui.atlasPinSelectedId;
    if (pin && before.byId.has(pin) && !idx.byId.has(pin)) ui.atlasPinSelectedId = null;
    const id = at.value;
    if (id && route.path === home && before.byId.has(id) && !idx.byId.has(id) && idx.byId.size > 0) openFallback();
  });
  watch([() => table.isError.value, index], ([failed, idx]) => {
    const id = at.value;
    if (failed && id && route.path === home && idx.byId.size > 0 && !idx.byId.has(id)) openFallback();
  }, { immediate: true });

  watch(
    [at, index],
    ([id, idx]) => {
      const known = id && idx.byId.has(id) ? id : null;
      ui.locationsSelectedId = known;
      if (!known) return;
      if (activeCampaignId.value) ui.rememberPlace(activeCampaignId.value, known);
      // Opening a place opens the branch holding it, so the tree shows where you are.
      ui.revealLocationPath(ancestorIds(idx, known));
    },
    { immediate: true },
  );

  // The picked pin belongs to the map it was picked on.
  watch(
    at,
    () => {
      ui.atlasPinSelectedId = null;
    },
    { immediate: true },
  );

  // Not after a tick: a Prepared mark opens its drawer one tick after it picks the room.
  watch(
    detailId,
    (id) => {
      if (id) ui.showPlaceDrawers(id);
    },
    { immediate: true },
  );

  /** Go to a place without a travel zoom. */
  function select(id: string): void {
    ui.atlasPinSelectedId = null;
    if (route.query.at === id) return;
    const { tab: _tab, ...rest } = route.query;
    void router.push({ query: { ...rest, at: id } });
  }

  return { places, index, isLoading, isError, at, tableId, tablePlace, detailPlace, detailLoading, detailFailed, select };
}
