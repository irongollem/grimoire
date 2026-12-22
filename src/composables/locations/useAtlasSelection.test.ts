// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia, type Pinia } from "pinia";
import { defineComponent, h, nextTick, shallowRef } from "vue";
import { createMemoryHistory, createRouter, type Router } from "vue-router";
import { useAtlasSelection } from "./useAtlasSelection";
import { useCampaignStore } from "@/stores/campaign";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { LocationSummary } from "@/types/location.types";

const data = vi.hoisted(() => ({ rows: null as unknown as { value: unknown[] } }));

vi.mock("@/stores/campaign", async () => {
  const { defineStore } = await import("pinia");
  const { ref } = await import("vue");
  return { useCampaignStore: defineStore("campaign", () => ({ activeCampaignId: ref("A") })) };
});
vi.mock("@/composables/locations/useLocations", async () => {
  const { computed, ref, toValue } = await import("vue");
  return {
    useAllLocations: () => ({ data: data.rows, isLoading: ref(false), isError: ref(false) }),
    // A row is read by id; one that is in no list reads as a failure, like `.single()`.
    useLocation: (id: unknown) => {
      const row = computed(() => (data.rows.value as { id: string }[]).find((r) => r.id === toValue(id as never)) ?? null);
      return { data: row, isError: computed(() => !!toValue(id as never) && !row.value) };
    },
  };
});

function place(id: string, parent_id: string | null = null): LocationSummary {
  return { id, name: id, parent_id, location_type: "region", tags: [], sort_order: null } as unknown as LocationSummary;
}

// One root with one branch (moon > sothery), and a fork below it.
const WORLD = [
  place("moon"), place("sothery", "moon"), place("north", "sothery"), place("south", "sothery"),
  place("inn", "north"), place("mill", "south"),
];
const OTHER = [place("isle"), place("cove", "isle")];

let pinia: Pinia;
let router: Router;
let selection: ReturnType<typeof useAtlasSelection>;

// A host left mounted keeps watching on its own test's pinia and takes the active one with it.
enableAutoUnmount(afterEach);

const Host = defineComponent({
  setup() {
    selection = useAtlasSelection();
    return () => h("div");
  },
});
async function visit(path = "/locations") {
  await router.push(path);
  const wrapper = mount(Host, { global: { plugins: [pinia, router] } });
  await flushPromises();
  return wrapper;
}
const at = () => router.currentRoute.value.query.at;
const expanded = () => [...useLocationsUiStore().locationsExpanded].sort();

beforeEach(() => {
  localStorage.clear();
  pinia = createPinia();
  setActivePinia(pinia);
  const page = { render: () => null };
  router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/locations", component: page }, { path: "/npcs", component: page }],
  });
  data.rows = shallowRef<LocationSummary[]>(WORLD);
});

describe("useAtlasSelection: the place a bare Atlas opens on", () => {
  // Bug: a map screen with nothing on it, though the campaign has places.
  it("is the first at the top of the tree for a DM who has opened none", async () => {
    await visit();
    expect(at()).toBe("moon");
  });

  it("is the last one opened", async () => {
    (await visit("/locations?at=inn")).unmount();
    await visit();
    expect(at()).toBe("inn");
  });

  it("is each campaign's own through a switch with the Atlas open, and back", async () => {
    useLocationsUiStore().rememberPlace("B", "cove");
    await visit("/locations?at=inn");

    useCampaignStore().activeCampaignId = "B";
    data.rows.value = OTHER;
    await flushPromises();
    expect(at()).toBe("cove");

    useCampaignStore().activeCampaignId = "A";
    data.rows.value = WORLD;
    await flushPromises();
    expect(at()).toBe("inn");
  });

  it("skips a remembered place that is gone", async () => {
    useLocationsUiStore().rememberPlace("A", "burned-down");
    await visit();
    expect(at()).toBe("moon");
  });

  // Bug: a place deleted under the DM leaving "Could not open this place" on the table.
  it("replaces a place that leaves the list", async () => {
    await visit("/locations?at=mill");
    data.rows.value = WORLD.filter((p) => p.id !== "mill");
    await flushPromises();
    expect(at()).toBe("moon");
  });

  it("replaces a place in the address that cannot be read", async () => {
    await visit("/locations?at=nowhere");
    expect(at()).toBe("moon");
  });

  // Bug: opening on a place pushed as history, so Back bounces between the bare Atlas and it.
  it("leaves no history entry behind", async () => {
    await router.push("/npcs");
    await visit();
    router.back();
    await flushPromises();
    expect(router.currentRoute.value.path).toBe("/npcs");
  });

  // Bug: the boards opened cold reading as a campaign with no places, beside an empty details sheet.
  it("keeps the last place on the table beside the notice boards", async () => {
    useLocationsUiStore().rememberPlace("A", "inn");
    await visit("/locations?tab=notice-boards");
    expect(selection.tableId.value).toBe("inn");
    expect(selection.detailPlace.value?.id).toBe("inn");
    expect(at()).toBeUndefined();
  });

  // Bug: the notice boards tab, which drops `at`, bounced straight back to a place.
  it("writes nothing while the notice boards are up", async () => {
    await visit("/locations?tab=notice-boards");
    expect(at()).toBeUndefined();
  });

  // Bug: leaving the Atlas by the sidebar pulled back, because the next page's address has no `at` either.
  it("does not navigate once the DM has left the Atlas", async () => {
    await visit("/locations?at=inn");
    await router.push("/npcs");
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe("/npcs");
  });
});

describe("useAtlasSelection: the pin picked on the map", () => {
  // Bug: the details card still reading a pin of the last map after travelling.
  it("is what the details read, until the table changes", async () => {
    await visit("/locations?at=north");
    useLocationsUiStore().atlasPinSelectedId = "inn";
    await flushPromises();
    expect([selection.tablePlace.value?.id, selection.detailPlace.value?.id]).toEqual(["north", "inn"]);

    selection.select("south");
    await flushPromises();
    expect(useLocationsUiStore().atlasPinSelectedId).toBeNull();
    expect(selection.detailPlace.value?.id).toBe("south");
  });

  it("is dropped when the place already on the table is picked from the list", async () => {
    await visit("/locations?at=north");
    useLocationsUiStore().atlasPinSelectedId = "inn";
    selection.select("north");
    expect(useLocationsUiStore().atlasPinSelectedId).toBeNull();
  });

  // Bug: a drawer opened on one place left open (and filtered) on the next.
  it("starts the drawers afresh for another place", async () => {
    await visit("/locations?at=north");
    const ui = useLocationsUiStore();
    ui.placeDrawerFilter = { people: "ale" };
    selection.select("south");
    await flushPromises();
    expect(ui.placeDrawerFilter).toEqual({});
  });
});

describe("useAtlasSelection: lone branches", () => {
  it("opens down the single branch of a tree nobody has opened", async () => {
    await visit("/locations?at=moon");
    expect(expanded()).toEqual(["moon", "sothery"]);
  });

  it("leaves a tree the DM has opened as it was", async () => {
    useLocationsUiStore().toggleLocationExpanded("moon");
    await visit("/locations?at=moon");
    expect(expanded()).toEqual(["moon"]);
  });

  it("does not undo Collapse all when the list is read again", async () => {
    await visit("/locations?at=moon");
    useLocationsUiStore().collapseAllLocations();
    data.rows.value = [...WORLD];
    await nextTick();
    expect(expanded()).toEqual([]);
  });

  it("opens nothing when the top level has two branches", async () => {
    data.rows.value = [...WORLD, ...OTHER];
    await visit("/locations?at=moon");
    expect(expanded()).toEqual([]);
  });
});

describe("useAtlasSelection: places that go away", () => {
  // Bug (A4 review): the DM hid the only revealed place and its card stayed, failed, under an address still naming it.
  it("has no place on the table or the card once the reader has none left", async () => {
    await visit("/locations?at=moon");
    expect(selection.tablePlace.value?.id).toBe("moon");
    data.rows.value = [];
    await flushPromises();
    expect(selection.tableId.value).toBeNull();
    expect([selection.tablePlace.value, selection.detailPlace.value]).toEqual([null, null]);
    expect([selection.detailFailed.value, selection.detailLoading.value]).toEqual([false, false]);
  });

  // Bug: the card left reading the picked pin's place after that place was hidden.
  it("drops the picked pin when its place goes", async () => {
    await visit("/locations?at=north");
    useLocationsUiStore().atlasPinSelectedId = "inn";
    await nextTick();
    data.rows.value = WORLD.filter((row) => row.id !== "inn");
    await flushPromises();
    expect(useLocationsUiStore().atlasPinSelectedId).toBeNull();
    expect(selection.detailPlace.value?.id).toBe("north");
  });
});
