// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import { defineComponent, nextTick, ref } from "vue";
import { routes } from "@/router/routes";

const h = await vi.hoisted(async () => {
  const { ref: vueRef } = await import("vue");
  return {
    running: vueRef<{ encounter_id: string } | null>(null),
    fightMap: vueRef<string | null>(null),
    thisMap: vueRef<string | null>("s1"),
    nook: vueRef<string | null>(null),
    shows: vueRef<string | null>("map"),
    settled: vueRef(true),
    mapUrl: vueRef<string | null>(null),
    recipe: vueRef<unknown>(null),
    host: vueRef<{ place: { map_url: string | null } } | null>(null),
    hostPending: vueRef(false),
  };
});

vi.mock("vue-router", async (importOriginal) => ({ ...(await importOriginal<typeof import("vue-router")>()), useRoute: () => ({ params: { id: "s1" } }) }));
vi.mock("@/composables/encounters/useEncounterLive", () => ({ useRunningEncounters: () => ({ firstRunning: h.running }) }));
vi.mock("@/composables/encounters/useEncounterRoom", async () => {
  const { computed } = await import("vue");
  return {
    useEncounterRoom: () => ({ surface: computed(() => (h.fightMap.value ? { mapLocation: { id: h.fightMap.value } } : null)) }),
    useLocationBattleSurface: () => ({
      surface: computed(() => (h.thisMap.value ? { mapLocation: { id: h.thisMap.value } } : null)),
      settled: h.settled,
    }),
  };
});

vi.mock("@/composables/locations/useLocations", () => ({
  useLocation: () => ({ data: ref({ id: "s1", book_nook_id: h.nook.value, map_url: h.mapUrl.value, map_recipe: h.recipe.value }) }),
}));
vi.mock("@/mapwright/public/usePlaceMap", () => ({ useWindowHost: () => ({ host: h.host, pending: h.hostPending }) }));
vi.mock("@/composables/bookNook/useTableShows", () => ({ useTableShows: () => ({ tableShows: h.shows }) }));
// The place's nook as the nook query answers it; `null` for a place whose nook has no pictures to check.
const held = vi.hoisted(() => ({ layerSrc: null as string | null }));
vi.mock("@/composables/bookNook/useBookNooks", () => ({
  useBookNook: () => ({
    data: ref({ id: "n1", still_url: null, scene: { stack: held.layerSrc ? [{ kind: "layer", id: "a", src: held.layerSrc }] : [] } }),
  }),
}));
vi.mock("@/lib/storage", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/storage")>()),
  loadImageProvenance: vi.fn(async (key: { stem: string }) =>
    key.stem === "u/ai" ? { model: "gpt-image-2", provider: "openai", edited: false } : null,
  ),
}));

import { forgetAiArtAnswers, useHideAiArt } from "@/composables/ai/useHideAiArt";
import { flushPromises } from "@vue/test-utils";
import { useAppUiStore } from "@/stores/ui/app";
import MapTableView from "./MapTableView.vue";

const Fight = defineComponent({ name: "MapTableFight", props: ["encounterId"], template: "<div data-testid='fight' />" });
const Explore = defineComponent({ name: "MapTableExplore", props: ["placeId"], template: "<div data-testid='explore' />" });

const Presented = defineComponent({ name: "MapTablePresented", template: "<div data-testid='presented' />" });
const Plain = defineComponent({ name: "MapTablePlainMap", props: ["placeId"], template: "<div data-testid='plain' />" });
const Picture = defineComponent({ name: "MapTablePicture", props: ["placeId"], template: "<div data-testid='picture' />" });

function mountView() {
  return mount(MapTableView, { global: { stubs: { MapTableFight: Fight, MapTableExplore: Explore, MapTablePicture: Picture, MapTablePlainMap: Plain, MapTablePresented: Presented } } });
}

describe("MapTableView", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    h.running.value = null;
    h.fightMap.value = null;
    h.thisMap.value = "s1";
    h.nook.value = null;
    h.shows.value = "map";
    h.settled.value = true;
    h.mapUrl.value = null;
    h.recipe.value = null;
    h.host.value = null;
    h.hostPending.value = false;
    held.layerSrc = null;
    forgetAiArtAnswers();
    useHideAiArt().setHideAiArt(false);
  });

  describe("the living picture (#1142)", () => {
    const shown = (w: ReturnType<typeof mountView>) => ({
      picture: w.find("[data-testid='picture']").exists(),
      map: w.find("[data-testid='explore']").exists(),
      fight: w.find("[data-testid='fight']").exists(),
    });

    // Bug: the dark "no grid yet" message when the place has a painting to show.
    it("shows the picture at a place with no map to play on", () => {
      h.thisMap.value = null;
      h.nook.value = "n1";
      expect(shown(mountView())).toEqual({ picture: true, map: false, fight: false });
    });

    // #1178. Bug: a nook with an AI layer still takes over the Table, or the Table goes black with no picture to show.
    it("shows the plain map, not the picture, when the nook holds an AI picture and the viewer hides them", async () => {
      useHideAiArt().setHideAiArt(true);
      held.layerSrc = "https://cdn.test/npc-portraits/u/ai.webp";
      h.nook.value = "n1";
      h.shows.value = "picture";
      const w = mountView();
      await flushPromises();
      expect(shown(w)).toEqual({ picture: false, map: true, fight: false });
    });

    // Bug: the switch has no effect when the place has a map.
    it("shows the picture over a map when the DM chose Picture", () => {
      h.nook.value = "n1";
      h.shows.value = "picture";
      expect(shown(mountView())).toEqual({ picture: true, map: false, fight: false });
    });

    // Bug: while a site's map is still loading its surface reads as "no map", so the TV flashed the picture to the
    // players and then faded to the map.
    it("shows neither until the map's reads have answered", async () => {
      h.thisMap.value = null;
      h.nook.value = "n1";
      h.settled.value = false;
      const w = mountView();
      expect(shown(w)).toEqual({ picture: false, map: false, fight: false });
      h.thisMap.value = "s1";
      h.settled.value = true;
      await nextTick();
      expect(shown(w)).toEqual({ picture: false, map: true, fight: false });
    });

    it("shows the map when the DM chose Map", () => {
      h.nook.value = "n1";
      h.shows.value = "map";
      expect(shown(mountView())).toEqual({ picture: false, map: true, fight: false });
    });

    // Bug: a fight hidden behind the painting because Picture was left on.
    it("always shows the fight, whatever is on the table", () => {
      h.nook.value = "n1";
      h.shows.value = "picture";
      h.running.value = { encounter_id: "e1" };
      h.fightMap.value = "s1";
      expect(shown(mountView())).toEqual({ picture: false, map: false, fight: true });
    });

    // Bug: Picture chosen at a place that has no nook blanks the screen.
    it("keeps the map for a place with no nook even when Picture is chosen", () => {
      h.shows.value = "picture";
      expect(shown(mountView())).toEqual({ picture: false, map: true, fight: false });
    });

    it("leaves the no-grid message to the map layer when there is neither map nor nook", () => {
      h.thisMap.value = null;
      expect(shown(mountView())).toEqual({ picture: false, map: true, fight: false });
    });
  });

  describe("a map with no grid", () => {
    // Bug (Targos): a picture map without a grid calibration has no battle surface, so it counted as "no map" and the
    // TV showed the place's nook instead of its map.
    it("shows the plain map, not the nook, when the DM chose Map", () => {
      h.thisMap.value = null;
      h.mapUrl.value = "https://cdn/targos.webp";
      h.nook.value = "n1";
      h.shows.value = "map";
      const w = mountView();
      expect(w.find("[data-testid='plain']").exists()).toBe(true);
      expect(w.find("[data-testid='picture']").exists()).toBe(false);
      expect(w.find("[data-testid='explore']").exists()).toBe(false);
    });

    // Bug: without a nook the TV said "no grid yet" and the players never saw the map at all.
    it("shows the plain map instead of the no-grid message when there is no nook", () => {
      h.thisMap.value = null;
      h.mapUrl.value = "https://cdn/targos.webp";
      const w = mountView();
      expect(w.find("[data-testid='plain']").exists()).toBe(true);
      expect(w.find("[data-testid='explore']").exists()).toBe(false);
    });

    // The switch must still win over a gridless map.
    it("shows the picture over a gridless map when the DM chose Picture", () => {
      h.thisMap.value = null;
      h.mapUrl.value = "https://cdn/targos.webp";
      h.nook.value = "n1";
      h.shows.value = "picture";
      const w = mountView();
      expect(w.find("[data-testid='picture']").exists()).toBe(true);
      expect(w.find("[data-testid='plain']").exists()).toBe(false);
    });
  });

  describe("a window on an ancestor's map (#1456)", () => {
    const window = { maker: "window", window: { cx: 0, cy: 0, width: 200 } };
    const at = () => {
      h.thisMap.value = null;
      h.recipe.value = window;
      h.nook.value = "n1";
    };

    // Bug: the TV flashes the Book Nook painting while the ancestor is still being read, or never shows the window.
    it("counts as a map while its ancestor is read and once it has one", async () => {
      at();
      h.hostPending.value = true;
      const w = mountView();
      expect(w.find("[data-testid='plain']").exists()).toBe(true);
      expect(w.find("[data-testid='picture']").exists()).toBe(false);
      h.host.value = { place: { map_url: "https://cdn/h.webp" } };
      h.hostPending.value = false;
      await nextTick();
      expect(w.find("[data-testid='plain']").exists()).toBe(true);
    });

    // Bug: a black screen instead of the painting for a window whose ancestor has no map any more.
    it("is no map once the ancestor has none", () => {
      at();
      const w = mountView();
      expect(w.find("[data-testid='picture']").exists()).toBe(true);
    });
  });

  it("explores this map while nothing is running", () => {
    const w = mountView();
    expect(w.find("[data-testid='explore']").exists()).toBe(true);
    expect(w.findComponent(Explore).props("placeId")).toBe("s1");
  });

  // A fight on another map must not take this screen over: the TV for the crypt stays on the crypt.
  it("stays exploring while the running fight is on a different map", () => {
    h.running.value = { encounter_id: "e1" };
    h.fightMap.value = "other-site";
    expect(mountView().find("[data-testid='fight']").exists()).toBe(false);
  });

  it("follows the running fight on this map, then returns to exploring when it ends, with no reload", async () => {
    const w = mountView();
    h.running.value = { encounter_id: "e1" };
    h.fightMap.value = "s1";
    await nextTick();
    expect(w.findComponent(Fight).props("encounterId")).toBe("e1");
    expect(w.find("[data-testid='explore']").exists()).toBe(false);
    h.running.value = null;
    await nextTick();
    expect(w.find("[data-testid='fight']").exists()).toBe(false);
    expect(w.find("[data-testid='explore']").exists()).toBe(true);
  });

  it("does not take a fight for this map when this place has no map of its own", () => {
    h.running.value = { encounter_id: "e1" };
    h.fightMap.value = "s1";
    h.thisMap.value = null;
    expect(mountView().find("[data-testid='fight']").exists()).toBe(false);
  });

  it("goes chromeless while open", () => {
    const w = mountView();
    expect(useAppUiStore().editorFocus).toBe(true);
    w.unmount();
    expect(useAppUiStore().editorFocus).toBe(false);
  });
});

describe("the Table screen routes", () => {
  // Epic #1133 decision 6: `/encounters/:id/table` goes; the map's screen is the only one.
  it("has one Table screen, per map, and none per fight", () => {
    const paths = routes.map((r) => r.path);
    expect(paths).toContain("/locations/:id/table");
    expect(paths).not.toContain("/encounters/:id/table");
    expect(routes.find((r) => r.path === "/locations/:id/table")?.name).toBe("map-table");
  });

  describe("what the DM presents (#1299)", () => {
    it("lies over the map when no fight runs", () => {
      expect(mountView().find("[data-testid='presented']").exists()).toBe(true);
    });

    // Bug: a presentation covered a live fight, and the room could not see the map or whose turn it was.
    it("never covers a live fight", () => {
      h.running.value = { encounter_id: "e1" };
      h.fightMap.value = "s1";
      const w = mountView();
      expect(w.find("[data-testid='fight']").exists()).toBe(true);
      expect(w.find("[data-testid='presented']").exists()).toBe(false);
    });
  });
});
