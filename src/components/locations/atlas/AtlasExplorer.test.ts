// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia, type Pinia } from "pinia";
import { nextTick, shallowRef } from "vue";
import { createMemoryHistory, createRouter, type Router } from "vue-router";
import AtlasExplorer from "./AtlasExplorer.vue";
import { useCampaignStore } from "@/stores/campaign";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { LocationSummary } from "@/types/location.types";

const data = vi.hoisted(() => ({
  rows: null as unknown as { value: unknown[] },
  matchedTerm: null as unknown as { value: string | null },
  matchedIds: null as unknown as { value: Set<string> },
}));

vi.mock("@/stores/campaign", async () => {
  const { defineStore } = await import("pinia");
  const { ref } = await import("vue");
  return {
    useCampaignStore: defineStore("campaign", () => ({
      todayYear: ref(1),
      activeCampaignId: ref("A"),
    })),
  };
});
vi.mock("@/composables/locations/useLocations", async () => {
  const { ref } = await import("vue");
  return {
    useAllLocations: () => ({ data: data.rows, isLoading: ref(false) }),
    useLocation: () => ({ data: ref(null), isPending: ref(false), isError: ref(false) }),
  };
});
vi.mock("@/composables/locations/useLocationTextSearch", async () => {
  return {
    LOCATION_TEXT_SEARCH_MIN_LENGTH: 2,
    useLocationTextSearch: () => ({ matchedIds: data.matchedIds, matchedTerm: data.matchedTerm }),
  };
});
vi.mock("@/components/locations/atlas/AtlasTree.vue", () => ({
  default: { name: "AtlasTree", emits: ["toggle"], render: () => null },
}));
vi.mock("@/components/locations/atlas/AtlasPlacePane.vue", () => ({
  default: { name: "AtlasPlacePane", render: () => null },
}));
vi.mock("@/components/notes/DmNoteBox.vue", () => ({ default: { render: () => null } }));
vi.mock("@/components/locations/place/LocationEditor.vue", () => ({ default: { render: () => null } }));

function place(id: string, parent_id: string | null = null, name = id): LocationSummary {
  return { id, name, parent_id, location_type: "region", tags: [], sort_order: null } as unknown as LocationSummary;
}

// One root with one branch (moon > sothery), and a fork below it.
const WORLD = [
  place("moon"),
  place("sothery", "moon"),
  place("north", "sothery", "Tea Vale"),
  place("south", "sothery", "Dawn Tea"),
  place("inn", "north"),
  place("mill", "south"),
];
const OTHER = [place("isle"), place("cove", "isle")];

let pinia: Pinia;
let router: Router;

async function visit(path = "/locations") {
  await router.push(path);
  const wrapper = mount(AtlasExplorer, { global: { plugins: [pinia, router] } });
  await flushPromises();
  return wrapper;
}
const at = () => router.currentRoute.value.query.at;
const expanded = () => [...useLocationsUiStore().locationsExpanded].sort();

beforeEach(() => {
  localStorage.clear();
  pinia = createPinia();
  setActivePinia(pinia);
  router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/locations", component: { render: () => null } }],
  });
  data.rows = shallowRef<LocationSummary[]>(WORLD);
  data.matchedTerm = shallowRef<string | null>(null);
  data.matchedIds = shallowRef(new Set<string>());
});

describe("AtlasExplorer last place", () => {
  it("reopens the last place, and stays on All places once the DM chose it", async () => {
    (await visit("/locations?at=inn")).unmount();
    const back = await visit();
    expect(at()).toBe("inn");

    const allPlaces = back
      .findAllComponents({ name: "AppButton" })
      .find((button) => button.props("label") === "All places");
    await allPlaces?.trigger("click");
    await flushPromises();
    back.unmount();
    await visit();
    expect(at()).toBeUndefined();
  });

  it("keeps each campaign's place through a switch and back", async () => {
    (await visit("/locations?at=inn")).unmount();

    useCampaignStore().activeCampaignId = "B";
    data.rows.value = OTHER;
    (await visit()).unmount();
    expect(at()).toBeUndefined();

    useCampaignStore().activeCampaignId = "A";
    data.rows.value = WORLD;
    await visit();
    expect(at()).toBe("inn");
  });

  it("restores the other campaign's place when switched while the Atlas is open", async () => {
    useLocationsUiStore().rememberPlace("B", "cove");
    await visit();

    useCampaignStore().activeCampaignId = "B";
    data.rows.value = OTHER;
    await flushPromises();
    expect(at()).toBe("cove");
  });

  it("leaves the old campaign's place behind when switched with it open", async () => {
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

  it("does not navigate to a remembered place that is gone", async () => {
    useLocationsUiStore().rememberPlace("A", "burned-down");
    await visit();
    expect(at()).toBeUndefined();
  });
});

describe("AtlasExplorer lone branches", () => {
  it("opens down the single branch of a tree nobody has opened", async () => {
    await visit();
    expect(expanded()).toEqual(["moon", "sothery"]);
  });

  it("leaves a tree the DM has opened as it was", async () => {
    useLocationsUiStore().toggleLocationExpanded("moon");
    await visit();
    expect(expanded()).toEqual(["moon"]);
  });

  it("does not undo Collapse all when the list is read again", async () => {
    await visit();
    useLocationsUiStore().collapseAllLocations();
    data.rows.value = [...WORLD];
    await nextTick();
    expect(expanded()).toEqual([]);
  });

  it("opens nothing when the top level has two branches", async () => {
    data.rows.value = [...WORLD, ...OTHER];
    await visit();
    expect(expanded()).toEqual([]);
  });

  it("opens the lone branch inside one the DM expands, and closes only the one clicked", async () => {
    const wrapper = await visit();
    useLocationsUiStore().collapseAllLocations();
    const tree = wrapper.findComponent({ name: "AtlasTree" });

    tree.vm.$emit("toggle", "moon");
    expect(expanded()).toEqual(["moon", "sothery"]);
    tree.vm.$emit("toggle", "sothery");
    tree.vm.$emit("toggle", "moon");
    expect(expanded()).toEqual([]);
  });
});

describe("AtlasExplorer search", () => {
  it("opens the best match, not the first in the tree", async () => {
    const wrapper = await visit();
    useLocationsUiStore().locationsSearch = "tea";
    await nextTick();

    (wrapper.vm as unknown as { openFirstMatch: () => void }).openFirstMatch();
    await flushPromises();
    expect(at()).toBe("north");
  });
});

describe("AtlasExplorer Enter while the text answer is behind", () => {
  async function enter(search: string, answered: string, ids: string[] = []) {
    const wrapper = await visit();
    useLocationsUiStore().locationsSearch = search;
    data.matchedTerm.value = answered;
    data.matchedIds.value = new Set(ids);
    (wrapper.vm as unknown as { openFirstMatch: () => void }).openFirstMatch();
    await flushPromises();
  }

  it("opens a match of what is typed now, not of the term last answered", async () => {
    await enter("mill", "tea", ["north"]);
    expect(at()).toBe("mill");
  });

  it("does not open a place for its text when that text matched another term", async () => {
    await enter("zzz", "tea", ["inn"]);
    expect(at()).toBeUndefined();
  });

  it("opens a text-only match once its term is the one answered", async () => {
    await enter("roof", "roof", ["inn"]);
    expect(at()).toBe("inn");
  });
});
