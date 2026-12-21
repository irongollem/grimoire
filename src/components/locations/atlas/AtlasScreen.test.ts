// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick, ref } from "vue";
import AtlasScreen from "./AtlasScreen.vue";
import { useLocationsUiStore } from "@/stores/ui/locations";

const m = vi.hoisted(() => ({ belowLg: false, select: vi.fn(), travelTo: vi.fn(), detail: null as { id: string } | null, tableId: "town" as string | null }));

vi.mock("vue-router", () => ({ useRoute: () => ({ query: { at: "town" } }) }));
vi.mock("@/stores/campaign", async () => {
  const { defineStore } = await import("pinia");
  const { ref: r } = await import("vue");
  return { useCampaignStore: defineStore("campaign-screen", () => ({ todayYear: r(1) })) };
});
vi.mock("@/composables/billing/useCreateGate", () => ({
  useCreateGate: () => ({ showPaywall: ref(false), handleNew: vi.fn() }),
}));
vi.mock("@/composables/locations/useAtlasSelection", () => ({
  useAtlasSelection: () => ({
    index: ref({ byId: new Map([["town", {}]]) }), isLoading: ref(false), isError: ref(false), at: ref("town"), tableId: ref(m.tableId), tablePlace: ref(null),
    detailPlace: ref(m.detail), detailLoading: ref(false), detailFailed: ref(false), select: m.select,
  }),
}));
vi.mock("@/composables/locations/useAtlasCards", async () => {
  const { ref: r } = await import("vue");
  return {
    useAtlasCards: () => ({
      belowLg: r(m.belowLg), chatTab: r(false), free: r({ top: 0, right: 0, bottom: 0, left: 0 }),
      openPlaces: vi.fn(), openDetails: vi.fn(),
    }),
  };
});

const stubs = {
  AtlasTable: { name: "AtlasTable", template: "<div />", methods: { travelTo: m.travelTo } },
  AtlasPlacesCard: { name: "AtlasPlacesCard", emits: ["select"], template: "<div />" },
  AtlasDetailsCard: { name: "AtlasDetailsCard", emits: ["select"], template: "<div />" },
};
const mountScreen = () => shallowMount(AtlasScreen, { global: { stubs } });

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  vi.clearAllMocks();
  m.belowLg = false;
  m.tableId = "town";
  m.detail = { id: "town" };
});

describe("AtlasScreen", () => {
  // Bug: a place picked in the list jumping there, with no travel zoom.
  it("travels to a place picked in the list, and only selects the one already on the table", () => {
    const list = mountScreen().findComponent({ name: "AtlasPlacesCard" });
    list.vm.$emit("select", "inn");
    expect(m.travelTo).toHaveBeenCalledWith("inn");
    list.vm.$emit("select", "town");
    expect(m.select).toHaveBeenCalledWith("town");
    expect(m.travelTo).toHaveBeenCalledTimes(1);
  });

  // Bug: on a phone a picked place staying hidden behind the list.
  it("puts the list away on a phone once a place is picked", async () => {
    m.belowLg = true;
    useLocationsUiStore().atlasPlacesOpen = true;
    const w = mountScreen();
    expect(w.findComponent({ name: "AtlasDetailsCard" }).exists()).toBe(false);
    w.findComponent({ name: "AtlasPlacesCard" }).vm.$emit("select", "inn");
    await nextTick();
    expect(useLocationsUiStore().atlasPlacesOpen).toBe(false);
    expect(w.findComponent({ name: "AtlasDetailsCard" }).exists()).toBe(true);
  });

  it("keeps the table and details beside the open list on a desk", () => {
    useLocationsUiStore().atlasPlacesOpen = true;
    const w = mountScreen();
    expect(w.findComponent({ name: "AtlasTable" }).exists()).toBe(true);
    expect(w.findComponent({ name: "AtlasDetailsCard" }).exists()).toBe(true);
  });

  // Bug: a campaign with no places showing an empty sheet of paper where a place's details go.
  it("draws no details card when there is no place to describe", () => {
    m.detail = null;
    expect(mountScreen().findComponent({ name: "AtlasDetailsCard" }).exists()).toBe(false);
  });

  // Bug: "No locations yet" flashing over a full Atlas, in the beat before the address has its place.
  it("does not call a campaign with places empty while the place to open on is still being chosen", () => {
    m.tableId = null;
    expect(mountScreen().findComponent({ name: "AtlasTable" }).attributes("loading")).toBe("true");
  });
});
