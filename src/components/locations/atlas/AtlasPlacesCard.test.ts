// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick, ref } from "vue";
import { createPinia, setActivePinia } from "pinia";

const mocks = vi.hoisted(() => ({
  query: {} as Record<string, string>,
  replace: vi.fn(),
  push: vi.fn(),
  canCreate: true,
  places: [] as unknown[],
  failed: false,
  text: { term: null as string | null, ids: [] as string[] },
  barCreate: vi.fn(),
  phone: false,
}));

vi.mock("vue-router", () => ({
  useRoute: () => ({ query: mocks.query }),
  useRouter: () => ({ replace: mocks.replace, push: mocks.push }),
}));
vi.mock("@/stores/campaign", async () => {
  const { defineStore } = await import("pinia");
  const { ref: r } = await import("vue");
  return { useCampaignStore: defineStore("campaign-fake", () => ({ todayYear: r(1491), activeCampaignId: r("c1") })) };
});
vi.mock("@/composables/locations/useLocations", () => ({
  useAllLocations: () => ({ data: ref(mocks.places), isLoading: ref(false), isError: ref(mocks.failed) }),
  usePrefetchLocation: () => vi.fn(),
}));
vi.mock("@/composables/locations/useWindowPlaceIds", () => ({ useWindowPlaceIds: () => new Set<string>() }));
vi.mock("@/composables/locations/useLocationTextSearch", () => ({
  LOCATION_TEXT_SEARCH_MIN_LENGTH: 2,
  useLocationTextSearch: () => ({ matchedIds: ref(new Set(mocks.text.ids)), matchedTerm: ref(mocks.text.term) }),
}));
vi.mock("@/composables/billing/useCreateGate", () => ({
  useCreateGate: () => ({
    canCreate: ref(mocks.canCreate),
    showPaywall: ref(false),
    handleNew: vi.fn(),
    gateQuotaError: vi.fn(),
  }),
}));
vi.mock("@/composables/useBreakpoint", async (original) => ({
  ...(await original<typeof import("@/composables/useBreakpoint")>()),
  useBelow: () => (mocks.phone ? ref(true) : ref(false)),
}));
vi.mock("@/composables/useBarCreate", () => ({ useBarCreate: mocks.barCreate }));
vi.mock("@/components/common/overlays/PaywallModal.vue", () => ({ default: { render: () => null } }));
vi.mock("@/components/locations/NoticeBoardsList.vue", () => ({ default: { render: () => null, name: "NoticeBoardsList" } }));
vi.mock("@/components/locations/atlas/AtlasNewMenu.vue", () => ({
  default: { name: "AtlasNewMenu", emits: ["place-inside"], render: () => null },
}));
vi.mock("@/components/locations/atlas/AtlasTree.vue", () => ({ default: { name: "AtlasTree", render: () => null } }));

import AtlasPlacesCard from "./AtlasPlacesCard.vue";
import { useLocationsUiStore } from "@/stores/ui/locations";

const place = (id: string, name: string, parent_id: string | null = null) => ({
  id, name, parent_id, location_type: "town", tags: [], sort_order: null,
});

const stubs = { ManualHelpLink: true, ListCreateButton: true };
const mountCard = (open = true) => mount(AtlasPlacesCard, { props: { open }, attachTo: document.body, global: { stubs, directives: { "no-pwm": {} } } });

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  document.body.innerHTML = "";
  vi.clearAllMocks();
  mocks.query = {};
  mocks.canCreate = true;
  mocks.phone = false;
  mocks.failed = false;
  mocks.text = { term: null, ids: [] };
  mocks.places = [place("r", "Redbrook"), place("a", "Ashton", "r"), place("w", "Wynwell", "r")];
});

describe("AtlasPlacesCard search", () => {
  // Bug: an IME's composing Enter opening a place.
  it("opens the best match on Enter, but not on a composing Enter", async () => {
    useLocationsUiStore().locationsSearch = "ash";
    const w = mountCard();
    await w.get("input").trigger("keydown", { key: "Enter", isComposing: true });
    expect(w.emitted("select")).toBeUndefined();
    await w.get("input").trigger("keydown", { key: "Enter" });
    expect(w.emitted("select")).toEqual([["a"]]);
  });

  // Bug: a quick Enter after retyping opening a match of the previous term.
  it("opens nothing on the previous term's text matches", async () => {
    // The database still answers the term before this one, and its ids name Wynwell.
    mocks.text = { term: "wyn", ids: ["w"] };
    useLocationsUiStore().locationsSearch = "mill";
    const w = mountCard();
    await w.get("input").trigger("keydown", { key: "Enter" });
    expect(w.emitted("select")).toBeUndefined();
  });

  // Bug: a place found only by its description never opening on Enter.
  it("opens a text-only match once its term is the one answered", async () => {
    mocks.text = { term: "roof", ids: ["w"] };
    useLocationsUiStore().locationsSearch = "roof";
    const w = mountCard();
    await w.get("input").trigger("keydown", { key: "Enter" });
    expect(w.emitted("select")).toEqual([["w"]]);
  });
});

describe("AtlasPlacesCard tree", () => {
  // Bugs: a lone branch needing a click per level; closing one branch also closing what is inside it.
  it("opens the lone branch inside one the DM expands, and closes only the one clicked", () => {
    mocks.places = [place("moon", "Moon"), place("soth", "Sothery", "moon"), place("n", "North", "soth"), place("s", "South", "soth"), place("i", "Inn", "n"), place("m", "Mill", "s")];
    const tree = mountCard().getComponent({ name: "AtlasTree" });
    const ui = useLocationsUiStore();
    ui.collapseAllLocations();
    const expanded = () => [...ui.locationsExpanded].sort();
    tree.vm.$emit("toggle", "moon");
    expect(expanded()).toEqual(["moon", "soth"]);
    tree.vm.$emit("toggle", "soth");
    tree.vm.$emit("toggle", "moon");
    expect(expanded()).toEqual([]);
  });
});

describe("AtlasPlacesCard tabs", () => {
  it("shows the boards from ?tab=notice-boards and asks a folded card to open", () => {
    mocks.query = { tab: "notice-boards" };
    expect(mountCard().findComponent({ name: "NoticeBoardsList" }).exists()).toBe(true);
    expect(mountCard(false).emitted("unfold")).toHaveLength(1);
  });

  // Bug: a place link carrying a stale tab landing on the boards instead of the place.
  it("lets a place in the address win over the tab", () => {
    mocks.query = { tab: "notice-boards", at: "r" };
    const w = mountCard(false);
    expect(w.emitted("unfold")).toBeUndefined();
    expect(w.find('[role="tablist"]').exists()).toBe(false);
  });

  // Bug: the boards tab keeping `at`, so it never shows.
  it("switching to boards drops at and edit and keeps other keys; back to Places clears only the tab", async () => {
    mocks.query = { at: "r", edit: "true", q: "x" };
    const tabButton = (w: ReturnType<typeof mountCard>, name: string) => w.findAll('[role="tab"]').find((b) => b.text() === name)!;
    await tabButton(mountCard(), "Notice boards").trigger("click");
    expect(mocks.replace).toHaveBeenLastCalledWith({ query: { q: "x", tab: "notice-boards" } });
    mocks.query = { tab: "notice-boards", q: "x" };
    await tabButton(mountCard(), "Places").trigger("click");
    expect(mocks.replace).toHaveBeenLastCalledWith({ query: { q: "x" } });
  });

  // Bug: the bottom bar's "+" making a place while the boards are on screen.
  it("lends the bottom bar the create of the tab on screen", () => {
    mountCard();
    expect(mocks.barCreate.mock.lastCall![0]().label).toBe("New Location");
    mocks.query = { tab: "notice-boards" };
    mountCard();
    expect(mocks.barCreate.mock.lastCall![0]().label).toBe("New Notice Board");
  });
});

describe("AtlasPlacesCard", () => {
  // Bug: "Place inside" walking past the free-tier cap, or losing the parent.
  it("asks the table for a place inside the named one, and only under the cap", () => {
    const ui = useLocationsUiStore();
    mountCard().getComponent({ name: "AtlasNewMenu" }).vm.$emit("place-inside", "r");
    expect(ui.atlasNewPlace).toEqual({ parentId: "r" });
    expect(mocks.push).not.toHaveBeenCalled();
    ui.atlasNewPlace = null;
    mocks.canCreate = false;
    mountCard().getComponent({ name: "AtlasNewMenu" }).vm.$emit("place-inside", "r");
    expect(ui.atlasNewPlace).toBeNull();
  });

  // Bug: the search slip opening the card without putting the caret in the box.
  it("asks to unfold from the search slip and focuses the box once open", async () => {
    const w = mountCard(false);
    await w.get('[data-testid="atlas-places-search"]').trigger("click");
    expect(w.emitted("unfold")).toHaveLength(1);
    await w.setProps({ open: true });
    await nextTick();
    expect(document.activeElement).toBe(w.get("input").element);
  });

  // Bugs: the open place listed as "recently opened"; the whole history pushing the tree off the card.
  it("heads the card with three places opened before this one", () => {
    mocks.places = ["r", "a", "b", "c", "d"].map((id) => place(id, `Place ${id}`));
    const ui = useLocationsUiStore();
    for (const id of ["d", "c", "b", "a", "r"]) ui.rememberPlace("c1", id);
    ui.locationsSelectedId = "r";
    const rows = mountCard().findAll("li").map((li) => li.get("span.truncate").text());
    expect(rows).toEqual(["Place a", "Place b", "Place c"]);
  });

  // Bug: a failed read shown as a campaign with no places.
  it("does not claim there are no places when the read failed", () => {
    mocks.places = [];
    mocks.failed = true;
    const w = mountCard();
    expect(w.get('[role="alert"]').text()).toContain("could not be read");
    expect(w.text()).not.toContain("No locations yet");
  });
});

describe("AtlasPlacesCard on a phone (frame 19)", () => {
  // Bug: the nested tree still shown below lg, or the wide screens losing it.
  it("shows one level at a time below lg and the tree above it", () => {
    mocks.phone = true;
    const phone = mountCard();
    expect(phone.findComponent({ name: "AtlasTree" }).exists()).toBe(false);
    expect(phone.find('[data-testid="phone-list"]').exists()).toBe(true);
    mocks.phone = false;
    const wide = mountCard();
    expect(wide.findComponent({ name: "AtlasTree" }).exists()).toBe(true);
    expect(wide.find('[data-testid="phone-list"]').exists()).toBe(false);
  });

  // Bug: the close x doing nothing (it is the only way back to the map), or Recently opened lost from the phone.
  it("closes the list from the x and keeps Recently opened at the foot", async () => {
    mocks.phone = true;
    const ui = useLocationsUiStore();
    for (const id of ["w", "a"]) ui.rememberPlace("c1", id);
    ui.locationsSelectedId = "r";
    const w = mountCard();
    await w.get('[aria-label="Close places"]').trigger("click");
    expect(w.emitted("fold")).toHaveLength(1);
    expect(w.text()).toContain("Recently opened");
  });
});
