// DM Atlas: filters, explorer state, site map layer bar.
import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { useStorage } from "@vueuse/core";
import { asSheetHeight, type SheetHeight } from "@/lib/locations/atlasSheet";
import { safeLocalStorage } from "@/lib/safeLocalStorage";
import type { LocationType } from "@/types/location.types";

// Cap on remembered expanded ids; the player atlas (`player.ts`) reuses it so the
// two atlases cannot drift.
export const EXPANDED_CAP = 500;

export const RECENT_PLACES_CAP = 8;
export const RECENT_CAMPAIGNS_CAP = 12;

/** The details card's four fixed tabs (design 13, frame 24). */
export type PlaceTab = "read" | "here" | "travel" | "lore";

export const PLACES_CARD_WIDTH = { min: 240, initial: 300, max: 720 } as const;

export interface RecentPlaces {
  /** Places opened in this campaign, newest first. The head is the last one. */
  ids: string[];
}

export const useLocationsUiStore = defineStore("ui:locations", () => {
  // Locations (Atlas) UI state — DM
  const locationsSearch = ref("");
  const locationsFilterType = ref("all");

  const locationsHasActiveFilters = computed(
    () => locationsSearch.value !== "" || locationsFilterType.value !== "all",
  );

  function resetLocationsFilters() {
    locationsSearch.value = "";
    locationsFilterType.value = "all";
  }

  // Notice boards tab (the Atlas's second tab): a name search over the boards list.
  const noticeBoardsSearch = ref("");
  const noticeBoardsHasActiveFilters = computed(() => noticeBoardsSearch.value !== "");

  function resetNoticeBoardsFilters() {
    noticeBoardsSearch.value = "";
  }

  // Atlas (DM) — which branches are open and which place is on the table. Expansion is not a filter,
  // so `resetLocationsFilters` deliberately leaves it alone: clearing a search
  // should return you to the tree you had, not collapse the world.
  //
  // Persisted, unlike the filters below, and the exception is deliberate. A
  // world is nested several levels deep, so the branch you work in costs real
  // clicks to reopen — and a reload (a deploy, an HMR refresh, closing a tab)
  // would otherwise dump you at the top of the tree every time. There is
  // already an explicit way to start over: Collapse all.
  //
  // Stored as an array because a Set does not survive JSON, with a Set exposed
  // for lookups. Ids of deleted locations are inert — they simply match no row —
  // and the cap keeps the list from growing without bound across campaigns.

  const locationsExpandedIds = useStorage<string[]>("grimoire:atlas:expanded", [], safeLocalStorage());
  const locationsExpanded = computed(() => new Set(locationsExpandedIds.value));
  const locationsSelectedId = ref<string | null>(null);

  // The places opened lately, per campaign. Selection itself lives in the URL
  // (`/locations?at=<id>`) so that Back walks the trail of places visited. The
  // Atlas always opens on a place: the head of this list, and the rest heads the
  // places card. Keys are kept in order of use, so the cap drops the campaigns
  // left alone longest.
  const locationsRecent = useStorage<Record<string, RecentPlaces>>("grimoire:atlas:recent", {}, safeLocalStorage());

  function writeRecent(campaignId: string, recent: RecentPlaces) {
    const { [campaignId]: _previous, ...others } = locationsRecent.value;
    locationsRecent.value = Object.fromEntries([
      ...Object.entries(others).slice(1 - RECENT_CAMPAIGNS_CAP),
      [campaignId, recent],
    ]);
  }

  function rememberPlace(campaignId: string, id: string) {
    const earlier = locationsRecent.value[campaignId]?.ids ?? [];
    writeRecent(campaignId, { ids: [id, ...earlier.filter((x) => x !== id)].slice(0, RECENT_PLACES_CAP) });
  }

  function rememberExpanded(ids: string[]) {
    locationsExpandedIds.value = ids.slice(-EXPANDED_CAP);
  }

  function toggleLocationExpanded(id: string) {
    const current = locationsExpandedIds.value;
    rememberExpanded(
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  }

  /** Opens these branches, leaving any already open as they are. */
  function revealLocationPath(ancestorIds: readonly string[]) {
    const missing = ancestorIds.filter((id) => !locationsExpandedIds.value.includes(id));
    if (missing.length) rememberExpanded([...locationsExpandedIds.value, ...missing]);
  }

  function collapseAllLocations() {
    locationsExpandedIds.value = [];
  }

  // Atlas, map first (#1460, design 13 frames 03 and 05). Which floating cards
  // are open and how wide they are is layout the DM chose, so it survives a
  // reload.
  const atlasPlacesOpen = useStorage("grimoire:atlas:placesOpen", false, safeLocalStorage());
  const atlasDetailsOpen = useStorage("grimoire:atlas:detailsOpen", true, safeLocalStorage());
  const atlasDetailsWide = useStorage("grimoire:atlas:detailsWide", false, safeLocalStorage());
  /** The writing card's own width: wide on every opening, never stored, so a reload mid-writing leaves reading as it was. */
  const atlasWritingWide = ref(true);
  const storedPlacesWidth = useStorage("grimoire:atlas:placesCardWidth", PLACES_CARD_WIDTH.initial, safeLocalStorage());
  const clampPlacesWidth = (width: number) =>
    Math.min(PLACES_CARD_WIDTH.max, Math.max(PLACES_CARD_WIDTH.min, width));
  const atlasPlacesWidth = computed({
    get: () => clampPlacesWidth(storedPlacesWidth.value),
    set: (width: number) => {
      storedPlacesWidth.value = clampPlacesWidth(width);
    },
  });

  /** The phone's details sheet (frames 17 and 18): where the DM left it, kept across places and reloads. */
  const storedSheetHeight = useStorage("grimoire:atlas:sheetHeight", "rest", safeLocalStorage());
  const atlasSheetHeight = computed({
    get: () => asSheetHeight(storedSheetHeight.value),
    set: (height: SheetHeight) => {
      storedSheetHeight.value = height;
    },
  });

  /** Opens a card; where the screen holds only one, the other folds. */
  function openAtlasCard(which: "places" | "details", bothFit: boolean) {
    const [opening, other] =
      which === "places" ? [atlasPlacesOpen, atlasDetailsOpen] : [atlasDetailsOpen, atlasPlacesOpen];
    opening.value = true;
    if (!bothFit) other.value = false;
  }

  /** The pin picked on the map: the details card reads it instead of the place on the table. */
  const atlasPinSelectedId = ref<string | null>(null);
  /** The way (a door) picked in a Travel tab's Ways out: the table lights it on the plan; the table clears it when the place changes (#1460, frame 27). */
  const atlasLitWayId = ref<string | null>(null);
  /**
   * A new place asked for inside `parentId` (#1460, frame 25): the New menu's "Place inside" and the Here tab's
   * "add a store" set it, the table reads it (a click on the map, then a name slip). `type` presets the picker.
   */
  const atlasNewPlace = ref<{ parentId: string; type?: LocationType } | null>(null);
  /** Place all's ghosts are up (frame 11): the folded details slip says so. */
  const atlasPlacing = ref(false);
  /** The Here tab's "N not on the map" asks the table to reveal the unplaced strip of this place's map; the table answers and clears it. */
  const atlasStripFor = ref<string | null>(null);
  /** Kept across places, so a DM walking a town stays on the tab they read. */
  const placeTab = ref<PlaceTab>("read");

  // The drawers of the details card (design 13, frame 03): one open per tab. A
  // tab with no entry shows its first drawer open; `null` is a drawer the DM shut.
  const placeDrawerOpen = ref<Partial<Record<PlaceTab, string | null>>>({});
  const placeDrawerFilter = ref<Record<string, string>>({});
  const placeDrawerShowAll = ref<string[]>([]);
  const placeDrawerHasActiveFilters = computed(() => Object.values(placeDrawerFilter.value).some((text) => text !== ""));

  function resetPlaceDrawerFilters() {
    placeDrawerFilter.value = {};
  }

  /** Called when the details card turns to another place: drawers, filters and "Show all" belong to the last one. */
  function resetPlaceDrawers() {
    placeDrawerOpen.value = {};
    placeDrawerShowAll.value = [];
    resetPlaceDrawerFilters();
  }

  /** The place the drawers were last shown for, so coming back to the Atlas on the same place keeps them. */
  const placeDrawersFor = ref<string | null>(null);
  function showPlaceDrawers(placeId: string) {
    if (placeDrawersFor.value === placeId) return;
    placeDrawersFor.value = placeId;
    resetPlaceDrawers();
  }

  // Site map layer bar (#868, frame 03) — which of a site plan's overlays are
  // currently painted. A plain ref rather than `useLocalStorage`: which
  // layers are on is a working-session preference for whichever plan is open
  // right now, not a durable setting worth carrying between sessions or
  // sites.
  // `picture`/`drawing` (#884) toggle the map stack's own two image layers —
  // distinct from the traced-content layers above: turning the Drawing off
  // reveals the Picture beneath it (when there is one), and turning the
  // Picture off hides it where nothing else covers it. Default both on, same
  // as every other layer here.
  const siteMapLayers = ref({
    spaces: true,
    ways: true,
    zones: false,
    prepared: false,
    grid: true,
    picture: true,
    drawing: true,
  });

  // Which layers the DM has explicitly toggled this session — tracked here,
  // inside the one action that changes a layer's visibility, so no call site
  // can add a new way to flip `siteMapLayers` without also recording intent.
  // `revealPopulatedSiteMapLayers` below reads this set to know which layers
  // it must leave alone.
  const touchedSiteMapLayers = new Set<keyof typeof siteMapLayers.value>();

  function toggleSiteMapLayer(key: keyof typeof siteMapLayers.value) {
    touchedSiteMapLayers.add(key);
    siteMapLayers.value[key] = !siteMapLayers.value[key];
  }

  // #880 again, after #884 moved tracing out of this file's reach. The
  // original fix (`revealLayerForRegionRole`, removed by #884) turned a
  // structural layer on when the DM picked a region to trace *in
  // `MapRegionsLayer`* — but #884 moved all tracing into `MapWorkbench`,
  // which paints plan spaces/zones unconditionally, so that trigger no
  // longer exists and restoring the old function verbatim would be dead
  // code (CLAUDE.md's no-legacy rule). The defect survived anyway: `zones`
  // and `prepared` still default to false (see `siteMapLayers` above), and
  // `MapRegionsLayer`'s Browse/Run display path still gates on them, so a
  // DM who traces zones in Build and returns to Browse still sees nothing.
  //
  // Keyed on content rather than on region role this time: any structural
  // layer that has something in it and is still hidden gets revealed,
  // which also covers `prepared` (identical default, identical symptom)
  // and cannot regress when a third structural layer is added. It must
  // never fight a toggle the DM made on purpose, which is what
  // `touchedSiteMapLayers` is for, and it must never turn a layer off —
  // only ever the opposite of what #880 needed.
  function revealPopulatedSiteMapLayers(counts: {
    spaces: number;
    ways: number;
    zones: number;
    prepared: number;
  }) {
    for (const key of ["spaces", "ways", "zones", "prepared"] as const) {
      if (
        counts[key] > 0 &&
        !siteMapLayers.value[key] &&
        !touchedSiteMapLayers.has(key)
      ) {
        siteMapLayers.value[key] = true;
      }
    }
  }

  return {
    locationsSearch,
    locationsFilterType,
    locationsHasActiveFilters,
    resetLocationsFilters,
    noticeBoardsSearch,
    noticeBoardsHasActiveFilters,
    resetNoticeBoardsFilters,
    locationsExpanded,
    locationsSelectedId,
    locationsRecent,
    rememberPlace,
    toggleLocationExpanded,
    revealLocationPath,
    collapseAllLocations,
    atlasPlacesOpen,
    atlasDetailsOpen,
    atlasDetailsWide,
    atlasWritingWide,
    atlasPlacesWidth,
    atlasSheetHeight,
    openAtlasCard,
    atlasPinSelectedId,
    atlasLitWayId,
    atlasNewPlace,
    atlasPlacing,
    atlasStripFor,
    placeTab,
    placeDrawerOpen,
    placeDrawerFilter,
    placeDrawerShowAll,
    placeDrawerHasActiveFilters,
    resetPlaceDrawerFilters,
    resetPlaceDrawers,
    showPlaceDrawers,
    siteMapLayers,
    toggleSiteMapLayer,
    revealPopulatedSiteMapLayers,
  };
});
