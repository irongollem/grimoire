// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import {
  EXPANDED_CAP,
  RECENT_CAMPAIGNS_CAP,
  RECENT_PLACES_CAP,
  useLocationsUiStore,
} from "./locations";

describe("Atlas filters", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it("each filter alone lights Clear, and Clear puts both back", () => {
    const store = useLocationsUiStore();
    expect(store.locationsHasActiveFilters).toBe(false);

    store.locationsSearch = "inn";
    expect(store.locationsHasActiveFilters).toBe(true);
    store.resetLocationsFilters();
    expect(store.locationsHasActiveFilters).toBe(false);

    store.locationsFilterType = "dungeon";
    expect(store.locationsHasActiveFilters).toBe(true);
    store.locationsSearch = "x";
    store.resetLocationsFilters();
    expect([store.locationsSearch, store.locationsFilterType]).toEqual(["", "all"]);
  });
});

describe("Notice boards tab filters", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  // Bug: the boards search lights no Clear, or the Atlas Clear wipes it (and the other way round).
  it("a search lights Clear and Clear empties it, apart from the places filters", () => {
    const store = useLocationsUiStore();
    expect(store.noticeBoardsHasActiveFilters).toBe(false);
    store.noticeBoardsSearch = "inn";
    store.locationsSearch = "keep";
    expect(store.noticeBoardsHasActiveFilters).toBe(true);
    store.resetNoticeBoardsFilters();
    expect([store.noticeBoardsSearch, store.noticeBoardsHasActiveFilters, store.locationsSearch]).toEqual(["", false, "keep"]);
  });
});

describe("Atlas tree expansion", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it("toggles one branch open and shut without touching the others", () => {
    const store = useLocationsUiStore();
    store.toggleLocationExpanded("a");
    store.toggleLocationExpanded("b");
    store.toggleLocationExpanded("a");
    expect([...store.locationsExpanded]).toEqual(["b"]);
  });

  it("reveals a deep place by opening only the ancestors that were shut", () => {
    const store = useLocationsUiStore();
    store.toggleLocationExpanded("region");
    store.revealLocationPath(["region", "town", "inn"]);
    expect([...store.locationsExpanded].sort()).toEqual(["inn", "region", "town"]);
    // Revealing again is a no-op, not a toggle.
    store.revealLocationPath(["region", "town", "inn"]);
    expect(store.locationsExpanded.size).toBe(3);
  });

  it("keeps the most recently opened branches when the remembered list hits its cap", () => {
    const store = useLocationsUiStore();
    const ids = Array.from({ length: EXPANDED_CAP + 1 }, (_, i) => `loc-${i}`);
    store.revealLocationPath(ids);
    expect(store.locationsExpanded.size).toBe(EXPANDED_CAP);
    expect(store.locationsExpanded.has("loc-0")).toBe(false);
    expect(store.locationsExpanded.has(`loc-${EXPANDED_CAP}`)).toBe(true);
  });

  it("spends the remembered list only on branches it did not already hold", () => {
    const store = useLocationsUiStore();
    store.revealLocationPath(Array.from({ length: EXPANDED_CAP }, (_, i) => `loc-${i}`));
    store.revealLocationPath([`loc-${EXPANDED_CAP - 1}`, "new"]);
    expect(store.locationsExpanded.has("loc-0")).toBe(false);
    expect(store.locationsExpanded.has("loc-1")).toBe(true);
    expect(store.locationsExpanded.has("new")).toBe(true);
  });

  it("collapses everything", () => {
    const store = useLocationsUiStore();
    store.revealLocationPath(["a", "b"]);
    store.collapseAllLocations();
    expect(store.locationsExpanded.size).toBe(0);
  });
});

describe("Atlas recent places", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it("moves a reopened place to the head instead of listing it twice, up to the cap", () => {
    const store = useLocationsUiStore();
    for (let i = 0; i <= RECENT_PLACES_CAP; i++) store.rememberPlace("c", `p${i}`);
    store.rememberPlace("c", "p3");

    const { ids } = store.locationsRecent.c;
    expect(ids).toHaveLength(RECENT_PLACES_CAP);
    expect(ids.slice(0, 2)).toEqual(["p3", `p${RECENT_PLACES_CAP}`]);
    expect(ids.filter((id) => id === "p3")).toHaveLength(1);
  });

  it("drops the campaign left alone longest, not the one just used again", () => {
    const store = useLocationsUiStore();
    for (let i = 0; i < RECENT_CAMPAIGNS_CAP; i++) store.rememberPlace(`c${i}`, "p");
    // Using a campaign already held must not push another one out.
    store.rememberPlace("c5", "q");
    expect(store.locationsRecent.c0).toBeDefined();
    store.rememberPlace("c0", "q");
    store.rememberPlace("new", "p");

    expect(Object.keys(store.locationsRecent)).toHaveLength(RECENT_CAMPAIGNS_CAP);
    expect(store.locationsRecent.c0.ids).toEqual(["q", "p"]);
    expect(store.locationsRecent.c1).toBeUndefined();
  });
});

describe("showPlaceDrawers", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  // Bug: coming back to the Atlas on the same place losing the drawer and filter the DM had set, or another place inheriting them.
  it("keeps the drawers of the same place and clears them for another", () => {
    const store = useLocationsUiStore();
    store.showPlaceDrawers("inn");
    store.placeDrawerOpen = { here: "loot" };
    store.placeDrawerFilter = { people: "ale" };
    store.showPlaceDrawers("inn");
    expect([store.placeDrawerOpen, store.placeDrawerFilter]).toEqual([{ here: "loot" }, { people: "ale" }]);
    store.showPlaceDrawers("mill");
    expect([store.placeDrawerOpen, store.placeDrawerFilter]).toEqual([{}, {}]);
  });
});

describe("site map layers", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it("toggles one layer without resetting the others", () => {
    const store = useLocationsUiStore();
    expect(store.siteMapLayers.zones).toBe(false);

    store.toggleSiteMapLayer("zones");
    expect(store.siteMapLayers.zones).toBe(true);
    expect(store.siteMapLayers.prepared).toBe(false);
  });
});

describe("revealPopulatedSiteMapLayers (#880, resurfaced after #884)", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  const emptyCounts = { spaces: 0, ways: 0, zones: 0, prepared: 0 };

  it("reveals a hidden layer that has content and was never explicitly toggled", () => {
    const store = useLocationsUiStore();
    expect(store.siteMapLayers.zones).toBe(false);

    store.revealPopulatedSiteMapLayers({ ...emptyCounts, zones: 3 });

    expect(store.siteMapLayers.zones).toBe(true);
  });

  it("leaves a hidden layer with zero content hidden", () => {
    const store = useLocationsUiStore();

    store.revealPopulatedSiteMapLayers({ ...emptyCounts, zones: 0, prepared: 0 });

    expect(store.siteMapLayers.zones).toBe(false);
    expect(store.siteMapLayers.prepared).toBe(false);
  });

  it("does not fight a layer the DM explicitly toggled off, even with content", () => {
    const store = useLocationsUiStore();
    store.toggleSiteMapLayer("zones"); // on
    store.toggleSiteMapLayer("zones"); // explicit off again
    expect(store.siteMapLayers.zones).toBe(false);

    store.revealPopulatedSiteMapLayers({ ...emptyCounts, zones: 5 });

    expect(store.siteMapLayers.zones).toBe(false);
  });

  it("leaves an already-visible layer untouched", () => {
    const store = useLocationsUiStore();
    expect(store.siteMapLayers.spaces).toBe(true);

    store.revealPopulatedSiteMapLayers({ ...emptyCounts, spaces: 4 });

    expect(store.siteMapLayers.spaces).toBe(true);
  });

  it("never turns a layer off", () => {
    const store = useLocationsUiStore();
    expect(store.siteMapLayers.grid).toBe(true);

    store.revealPopulatedSiteMapLayers(emptyCounts);

    expect(store.siteMapLayers.grid).toBe(true);
  });
});

describe("Atlas cards and drawers (design 13)", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  // Bug: a narrow screen left with both cards open and no map between them, or a wide one folding a card for nothing.
  it("opening a card folds the other only where both do not fit", () => {
    const store = useLocationsUiStore();
    store.openAtlasCard("places", true);
    expect([store.atlasPlacesOpen, store.atlasDetailsOpen]).toEqual([true, true]);
    store.openAtlasCard("places", false);
    expect([store.atlasPlacesOpen, store.atlasDetailsOpen]).toEqual([true, false]);
    store.openAtlasCard("details", false);
    expect([store.atlasPlacesOpen, store.atlasDetailsOpen]).toEqual([false, true]);
  });

  // Bug: a filter, a shut drawer or "Show all" carried from the last place, so the next one looks empty.
  it("forgets drawers, filters and Show all when the card turns to another place", () => {
    const store = useLocationsUiStore();
    store.placeDrawerOpen = { here: null };
    store.placeDrawerFilter = { inside: "inn" };
    store.placeDrawerShowAll = ["inside"];
    store.placeTab = "lore";
    expect(store.placeDrawerHasActiveFilters).toBe(true);
    store.resetPlaceDrawers();
    expect([store.placeDrawerOpen, store.placeDrawerFilter, store.placeDrawerShowAll]).toEqual([{}, {}, []]);
    expect(store.placeDrawerHasActiveFilters).toBe(false);
    // The tab is where the DM is reading, not part of the place.
    expect(store.placeTab).toBe("lore");
  });

  // Bug: a dragged or stale stored width swallowing the map or crushing the tree.
  it("keeps the places card between 240 and 720 wide", () => {
    localStorage.setItem("grimoire:atlas:placesCardWidth", "4000");
    const store = useLocationsUiStore();
    expect(store.atlasPlacesWidth).toBe(720);
    store.atlasPlacesWidth = 10;
    expect(store.atlasPlacesWidth).toBe(240);
  });

  // Bug: the phone sheet forgetting where the DM left it on reload, or a junk stored value leaving it heightless.
  it("remembers the phone sheet's height and reads an unknown stored one as rest", () => {
    localStorage.setItem("grimoire:atlas:sheetHeight", "raised");
    expect(useLocationsUiStore().atlasSheetHeight).toBe("raised");
    setActivePinia(createPinia());
    localStorage.setItem("grimoire:atlas:sheetHeight", "huge");
    expect(useLocationsUiStore().atlasSheetHeight).toBe("rest");
  });
});
