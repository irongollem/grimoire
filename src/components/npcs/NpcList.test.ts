import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { useVirtualGridViewport } from "@/components/common/list/virtualGridTestViewport";
import { reactive, ref, defineComponent, h } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLowArt } from "@/composables/useLowArt";
import NpcList from "./NpcList.vue";
import BulkSelectableCard from "@/components/common/list/BulkSelectableCard.vue";
import { useNpcListLayout } from "@/composables/npcs/useNpcListLayout";
import { useAppUiStore } from "@/stores/ui/app";
import type { Npc } from "@/types/npc.types";

// The Open Book pair in the bulk bar reads the book through TanStack Query; these tests mount without a client.
vi.mock("@/composables/openBook/useBulkOpenBook", () => ({
  useBulkOpenBook: () => ({ available: ref(false), busy: ref(false), add: vi.fn(), remove: vi.fn() }),
}));
vi.mock("@/composables/openBook/useNpcBookRule", () => ({
  useNpcBookRule: () => ({ partyIds: ref([]), sharedPlaceIds: ref(new Set<string>()), blockFor: () => "party" }),
}));


function npc(overrides: Partial<Npc> = {}): Npc {
  return {
    id: `n-${Math.random().toString(36).slice(2)}`,
    user_id: "u1",
    campaign_id: null,
    name: "Elowen Vance",
    race: "Half-Elf",
    alignment: "neutral good",
    age: "34",
    occupation: "Innkeeper",
    location_id: null,
    appearance: null,
    personality: null,
    backstory: null,
    notes: null,
    status: "alive",
    relationship: "friendly",
    portrait_url: null,
    disguise_name: null,
    disguise_portrait_url: null,
    is_revealed: true,
    tags: [],
    stat_block: null,
    linked_monster_id: null,
    scriptorium_doc_id: null,
    audience: "nobody", audience_members: [],
    player_visible_fields: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  } as Npc;
}

// ── Mocks ────────────────────────────────────────────────────────────────────
//
// One ref answers every media query: false is a wide screen (the desktop grid,
// which most of this file tests), true is a phone.
const phone = ref(false);
// FocalImage mounts the AI chip, whose module reads `useStorage`: keep the real exports.
vi.mock("@vueuse/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vueuse/core")>()),
  useMediaQuery: () => phone,
}));

const npcsData = ref<Npc[]>([]);
vi.mock("@/composables/npcs/useNpcs", () => ({
  useNpcs: () => ({ data: npcsData, isLoading: ref(false) }),
}));

// The intent directive needs a router and a query client the grid tests do not mount.
vi.mock("@/composables/usePrefetchOnIntent", () => ({ usePrefetchOnIntent: () => ({}) }));

// The filter tests below set these; the bulk tests leave them empty.
const linkEnds = ref<{ from_kind: string; from_id: string; to_kind: string; to_id: string }[]>([]);
const allLocations = ref<{ id: string; name: string }[]>([]);
const treeOptions = ref<{ id: string; name: string }[]>([]);
const descendants = new Map<string, Set<string>>();
const npcQuota = ref<{ unlimited: boolean; current: number; limit: number } | null>(null);

vi.mock("@/composables/connections/useConnections", () => ({
  useCampaignLinkEnds: () => ({ data: linkEnds }),
}));

vi.mock("@/composables/locations/useLocations", () => ({
  useAllLocations: () => ({ data: allLocations }),
  useLocationTree: () => ({
    locationOptions: treeOptions,
    getDescendantIds: (id: string) => descendants.get(id) ?? new Set([id]),
  }),
}));

vi.mock("@/composables/billing/useQuota", () => ({
  useQuota: () => ({ canCreate: ref(true), quota: npcQuota }),
}));


vi.mock("@/stores/campaign", () => ({
  // Wrapped in `reactive()`, exactly like a real Pinia store: `storeToRefs`
  // (used by NpcList) needs `toRaw(store)` to still expose genuine refs for
  // `activeCampaign` — a bare object literal would silently drop it from the
  // destructure rather than error.
  useCampaignStore: () => reactive({
    activeCampaignId: ref("camp-1"),
    activeCampaign: ref({ id: "camp-1", name: "Neverwinter" }),
  }),
}));

const mutateAsync = vi.fn().mockResolvedValue({ moved: 0 });
vi.mock("@/composables/campaign/useBulkCampaignScope", () => ({
  useBulkCampaignScope: () => ({ mutateAsync, isPending: ref(false) }),
  // npc_inventory has a NOT NULL campaign_id (#885) — the real function
  // returns false for "npcs" for exactly this reason; pinned here rather
  // than re-derived so this file breaks if NpcList stops calling it.
  bulkScopeAllowsGeneral: (table: string) => table !== "npcs",
}));

const toastSuccess = vi.fn();
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({
    success: toastSuccess,
    error: vi.fn(),
    fromError: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  }),
}));

// The dialog's own picker/plan/confirm behaviour (composables hitting
// supabase) is CopyToCampaignDialog.test.ts's job — this stand-in only lets
// this file assert the props NpcList hands it and drive its `copied` /
// `quota-exceeded` events (#885).
vi.mock("@/components/common/overlays/CopyToCampaignDialog.vue", () => ({
  // The list loads it on first use, and only a module shaped as one is unwrapped.
  __esModule: true,
  default: defineComponent({
    name: "CopyToCampaignDialog",
    props: ["open", "table", "ids", "label"],
    emits: ["close", "copied", "quota-exceeded"],
    setup(props) {
      return () => (props.open ? h("div", { class: "copy-dialog-stub" }) : null);
    },
  }),
}));

vi.mock("@/composables/useScrollRestore", () => ({
  // A client list restores scroll position only; it reads nothing back.
  useScrollRestore: () => ({}),
}));

// jsdom has no layout; see the helper for what this stands in for.
useVirtualGridViewport();

const stubs = {
  NpcGridCard: { template: '<div class="stub-card" :data-id="npc.id" :data-locked="String(!!locked)" />', props: ["npc", "locationName", "locked"] },
  EntityMobileCard: { template: '<div class="stub-mobile-card" :data-to="to" :data-locked="String(!!locked)" />', props: ["to", "locked"] },
  RouterLink: true,
  // Unrelated to bulk selection; it independently needs a real VueQueryPlugin
  // context (`usePlan`), which this test does not set up.
  PaywallModal: true,
};

interface NpcListExposed {
  selecting: boolean;
  toggleSelectMode: () => void;
}

const requiredProps = {
  search: "",
  statusFilter: "all",
  relFilter: "all",
  locationFilter: "",
  partyMemberFilter: "",
  sortBy: "name" as const,
  sortDir: "asc" as const,
};

// Every test starts outside a session, on a wide screen, with no stored layout:
// the list reads the session flag from the app store.
beforeEach(() => {
  setActivePinia(createPinia());
  phone.value = false;
});

function mountList(props: Partial<typeof requiredProps> & Record<string, unknown> = {}) {
  return mount(NpcList, { props: { ...requiredProps, ...props }, global: { stubs } });
}

function exposed(wrapper: ReturnType<typeof mountList>): NpcListExposed {
  return wrapper.vm as unknown as NpcListExposed;
}

describe("NpcList — bulk selection (#885)", () => {
  beforeEach(() => {
    npcsData.value = [];
    mutateAsync.mockClear();
    mutateAsync.mockResolvedValue({ moved: 0 });
    toastSuccess.mockClear();
  });

  it("the Select toggle shows and hides the bulk scope bar", async () => {
    npcsData.value = [npc({ id: "n1" })];
    const wrapper = mountList();
    expect(wrapper.text()).not.toContain("selected");

    await exposed(wrapper).toggleSelectMode();
    expect(wrapper.text()).toContain("0 selected");

    await exposed(wrapper).toggleSelectMode();
    expect(wrapper.text()).not.toContain("selected");
  });

  it("select-all shown selects every filtered row, not only the mounted subset", async () => {
    npcsData.value = Array.from({ length: 60 }, (_, i) => npc({ id: `npc-${i}`, name: `NPC ${i}` }));
    const wrapper = mountList();
    await flushMicrotasks(); // VirtualGrid finds its scroller on mount, rows follow
    // Only the rows near the viewport are mounted, well under the 60 total.
    expect(wrapper.findAll(".stub-card").length).toBeGreaterThan(0);
    expect(wrapper.findAll(".stub-card").length).toBeLessThan(60);

    await exposed(wrapper).toggleSelectMode();
    const selectAllBtn = wrapper.findAll("button").find((b) => b.text() === "Select all shown");
    await selectAllBtn!.trigger("click");

    expect(wrapper.text()).toContain("60 selected");
  });

  it("clicking a card while selecting toggles it into the selection rather than navigating", async () => {
    npcsData.value = [npc({ id: "n1" }), npc({ id: "n2" }), npc({ id: "n3" })];
    const wrapper = mountList();
    await exposed(wrapper).toggleSelectMode();
    expect(wrapper.text()).toContain("0 selected");

    // BulkSelectableCard's wrapping div intercepts the click with a capturing
    // listener (`@click.capture.prevent.stop`), so a click anywhere on the
    // card — here, on the stubbed card body itself — toggles the selection
    // instead of reaching a RouterLink underneath.
    await wrapper.find(".stub-card").trigger("click");

    expect(wrapper.text()).toContain("1 selected");
  });

  it("every NPC row is selectable — no shared/library concept for NPCs", async () => {
    npcsData.value = [npc({ id: "n1" }), npc({ id: "n2" }), npc({ id: "n3" })];
    const wrapper = mountList();
    await exposed(wrapper).toggleSelectMode();

    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(3);
  });

  it("moving to the active campaign calls the mutation with the table, selected ids and campaign id", async () => {
    npcsData.value = [npc({ id: "n1" }), npc({ id: "n2" }), npc({ id: "n3" })];
    mutateAsync.mockResolvedValue({ moved: 2 });
    const wrapper = mountList();
    await exposed(wrapper).toggleSelectMode();

    const boxes = wrapper.findAll('input[type="checkbox"]');
    await boxes[0]!.trigger("click");
    await boxes[1]!.trigger("click");
    expect(wrapper.text()).toContain("2 selected");

    const moveBtn = wrapper.findAll("button").find((b) => b.text() === "Move to Neverwinter");
    await moveBtn!.trigger("click");
    await flushMicrotasks();

    expect(mutateAsync).toHaveBeenCalledTimes(1);
    const call = mutateAsync.mock.calls[0]![0] as { table: string; ids: string[]; campaignId: string | null };
    expect(call.table).toBe("npcs");
    expect(call.campaignId).toBe("camp-1");
    expect([...call.ids].sort()).toEqual(["n1", "n2"]);
  });

  it("drops a selected id when the underlying list changes (refetch/filter) (#875)", async () => {
    npcsData.value = [npc({ id: "n1" }), npc({ id: "n2" }), npc({ id: "n3" })];
    const wrapper = mountList();
    await exposed(wrapper).toggleSelectMode();

    const boxes = wrapper.findAll('input[type="checkbox"]');
    await boxes[0]!.trigger("click"); // n1
    await boxes[1]!.trigger("click"); // n2
    expect(wrapper.text()).toContain("2 selected");

    // A refetch (or a filter edit) drops n2 from the list entirely.
    npcsData.value = [npc({ id: "n1" }), npc({ id: "n3" })];
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toContain("1 selected");
  });

  // npc_inventory carries a NOT NULL campaign_id, so a general move can never
  // fully succeed for an NPC — bulkScopeAllowsGeneral("npcs") is false, and
  // NpcList wires that straight to BulkScopeBar's allowGeneralScope (#885).
  // "Make available in all campaigns" is therefore never offered here at
  // all, rather than being offered and left to fail against the database.
  it("never offers 'Make available in all campaigns' — an NPC's inventory can't follow it there", async () => {
    npcsData.value = [npc({ id: "n1" })];
    const wrapper = mountList();
    await exposed(wrapper).toggleSelectMode();

    const selectAllBtn = wrapper.findAll("button").find((b) => b.text() === "Select all shown");
    await selectAllBtn!.trigger("click");

    expect(wrapper.findAll("button").some((b) => b.text() === "Make available in all campaigns")).toBe(false);
    // Move to the active campaign is unaffected — only the general scope is suppressed.
    expect(wrapper.findAll("button").some((b) => b.text() === "Move to Neverwinter")).toBe(true);
  });
});

describe("NpcList — copy to campaign (#885)", () => {
  beforeEach(() => {
    npcsData.value = [];
    toastSuccess.mockClear();
  });

  it("opens the dialog with the pruned selection", async () => {
    npcsData.value = [npc({ id: "n1" }), npc({ id: "n2" })];
    const wrapper = mountList();
    await exposed(wrapper).toggleSelectMode();
    const selectAllBtn = wrapper.findAll("button").find((b) => b.text() === "Select all shown");
    await selectAllBtn!.trigger("click");

    const copyBtn = wrapper.findAll("button").find((b) => b.text() === "Copy to campaign…");
    await copyBtn!.trigger("click");
    await vi.dynamicImportSettled();

    const dialog = wrapper.findComponent({ name: "CopyToCampaignDialog" });
    expect(dialog.props("open")).toBe(true);
    expect(dialog.props("table")).toBe("npcs");
    expect([...(dialog.props("ids") as string[])].sort()).toEqual(["n1", "n2"]);
    expect(dialog.props("label")).toBe("NPC");
  });

  it("a copied event closes the dialog and ends selection", async () => {
    npcsData.value = [npc({ id: "n1" })];
    const wrapper = mountList();
    await exposed(wrapper).toggleSelectMode();
    const selectAllBtn = wrapper.findAll("button").find((b) => b.text() === "Select all shown");
    await selectAllBtn!.trigger("click");
    const copyBtn = wrapper.findAll("button").find((b) => b.text() === "Copy to campaign…");
    await copyBtn!.trigger("click");
    await vi.dynamicImportSettled();

    const dialog = wrapper.findComponent({ name: "CopyToCampaignDialog" });
    await dialog.vm.$emit("copied", { copied: 3, linked: 0, targetName: "Neverwinter" });

    expect(wrapper.findComponent({ name: "CopyToCampaignDialog" }).props("open")).toBe(false);
    expect(wrapper.text()).not.toContain("selected");
  });

  it("a quota-exceeded event closes the dialog and opens the paywall, reusing the existing modal", async () => {
    npcsData.value = [npc({ id: "n1" })];
    const wrapper = mountList();
    await exposed(wrapper).toggleSelectMode();
    const selectAllBtn = wrapper.findAll("button").find((b) => b.text() === "Select all shown");
    await selectAllBtn!.trigger("click");
    const copyBtn = wrapper.findAll("button").find((b) => b.text() === "Copy to campaign…");
    await copyBtn!.trigger("click");
    await vi.dynamicImportSettled();

    const dialog = wrapper.findComponent({ name: "CopyToCampaignDialog" });
    await dialog.vm.$emit("quota-exceeded");

    expect(wrapper.findComponent({ name: "CopyToCampaignDialog" }).props("open")).toBe(false);
    expect(wrapper.findComponent({ name: "PaywallModal" }).props("modelValue")).toBe(true);
    // Only one PaywallModal instance exists on this page — it's shared with
    // the create flow, not a second copy.
    expect(wrapper.findAllComponents({ name: "PaywallModal" })).toHaveLength(1);
  });
});

describe("NpcList — checkbox corner placement (#885)", () => {
  it("puts the checkbox chip bottom-right on the desktop grid, clear of the reveal chip and relationship badge", async () => {
    npcsData.value = [npc({ id: "n1" })];
    const wrapper = mountList();
    await exposed(wrapper).toggleSelectMode();
    expect(wrapper.findComponent(BulkSelectableCard).props("corner")).toBe("bottom-right");
  });
});

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
}

describe("NpcList: what the filters leave", () => {
  beforeEach(async () => {
    npcsData.value = [];
    linkEnds.value = [];
    allLocations.value = [];
    treeOptions.value = [];
    descendants.clear();
    npcQuota.value = null;
    await flushMicrotasks();
  });

  async function shown(props: Record<string, unknown> = {}) {
    const wrapper = mountList(props);
    await flushMicrotasks();
    return wrapper.findAll(".stub-card").map((c) => c.attributes("data-id"));
  }

  const roster = () => [
    npc({ id: "a", name: "Aldric", race: "Dwarf", occupation: "Smith", status: "alive", relationship: "friendly", tags: ["forge"], location_id: "town" }),
    npc({ id: "b", name: "Bryn", race: "Elf", occupation: "Scout", status: "dead", relationship: "hostile", disguise_name: "The Pilgrim" }),
    npc({ id: "c", name: "Cora", race: "Human", occupation: "Mayor", status: "alive", relationship: "hostile", location_id: "mill" }),
  ];

  it("sorts by name, and runs Z to A when the direction is reversed", async () => {
    npcsData.value = [roster()[2], roster()[0], roster()[1]];
    expect(await shown()).toEqual(["a", "b", "c"]);
    expect(await shown({ sortDir: "desc" })).toEqual(["c", "b", "a"]);
  });

  // Bug: a filter prop, or the place names or links behind one, never reaches the filter.
  it("hands every filter, the place names and the character's ties to the filter", async () => {
    npcsData.value = roster();
    allLocations.value = [{ id: "mill", name: "Old Mill" }];
    descendants.set("region", new Set(["region", "town"]));
    linkEnds.value = [{ from_kind: "party_member", from_id: "pc1", to_kind: "npc", to_id: "c" }];
    expect(await shown({ search: "old mill" })).toEqual(["c"]);
    expect(await shown({ statusFilter: "dead" })).toEqual(["b"]);
    expect(await shown({ relFilter: "hostile" })).toEqual(["b", "c"]);
    expect(await shown({ locationFilter: "region" })).toEqual(["a"]);
    expect(await shown({ partyMemberFilter: "pc1" })).toEqual(["c"]);
  });

  it("orders by place when asked, those without a place last, then by name", async () => {
    npcsData.value = [...roster(), npc({ id: "d", name: "Dax", location_id: "mill" })];
    treeOptions.value = [{ id: "mill", name: "Old Mill" }, { id: "town", name: "Brightwater" }];
    expect(await shown({ sortBy: "location" })).toEqual(["c", "d", "a", "b"]);
    // The Atlas's order has no reverse: a direction left over from a name sort changes nothing.
    expect(await shown({ sortBy: "location", sortDir: "desc" })).toEqual(["c", "d", "a", "b"]);
  });

  it("locks the newest NPCs over a free plan's limit, and none within it", async () => {
    npcsData.value = [
      npc({ id: "old", name: "Old", created_at: "2026-01-01T00:00:00Z" }),
      npc({ id: "mid", name: "Mid", created_at: "2026-02-01T00:00:00Z" }),
      npc({ id: "new", name: "New", created_at: "2026-03-01T00:00:00Z" }),
    ];
    const lockedIds = async (quota: typeof npcQuota.value) => {
      npcQuota.value = quota;
      const wrapper = mountList();
      await flushMicrotasks();
      return wrapper.findAll(".stub-card").filter((c) => c.attributes("data-locked") === "true").map((c) => c.attributes("data-id"));
    };
    expect(await lockedIds({ unlimited: false, current: 3, limit: 2 })).toEqual(["new"]);
    expect(await lockedIds({ unlimited: false, current: 3, limit: 3 })).toEqual([]);
    expect(await lockedIds({ unlimited: true, current: 30, limit: 2 })).toEqual([]);
  });
});

describe("NpcList at the table (#1437)", () => {
  beforeEach(() => {
    npcsData.value = [
      npc({ id: "a", name: "Aldric", occupation: "Smith", location_id: "town" }),
      npc({ id: "b", name: "Bryn", occupation: "Scout" }),
    ];
    allLocations.value = [{ id: "town", name: "Brightwater" }];
    linkEnds.value = [];
    npcQuota.value = null;
  });

  async function mounted(props: Record<string, unknown> = {}) {
    const wrapper = mountList(props);
    await flushMicrotasks();
    return wrapper;
  }

  // Bug: the phone, or a running session, still opens on the gallery.
  it.each([
    ["on a phone", () => { phone.value = true; }],
    ["during a session", () => { useAppUiStore().sessionRunning = true; }],
  ])("draws one line per NPC %s, with role, place and attitude", async (_, arrange) => {
    arrange();
    const wrapper = await mounted();
    expect(wrapper.find("[data-ledger-head]").exists()).toBe(true);
    expect(wrapper.find(".stub-card").exists()).toBe(false);
    expect(wrapper.find(".stub-mobile-card").exists()).toBe(false);
    expect(wrapper.text()).toContain("Smith");
    expect(wrapper.text()).toContain("Brightwater");
    expect(wrapper.text()).toContain("Friendly");
  });

  // Bug: a phone that chose the gallery at the table gets lines anyway, or the desktop's cards.
  it("draws the phone's own cards when the gallery is chosen at the table", async () => {
    phone.value = true;
    useNpcListLayout().value = "grid";
    const wrapper = await mounted();
    expect(wrapper.findAll(".stub-mobile-card")).toHaveLength(2);
    expect(wrapper.find("[data-ledger-head]").exists()).toBe(false);
    useNpcListLayout().value = "rows";
  });

  // Bug: the phone gallery opens an NPC the plan no longer covers.
  it("locks the phone gallery's cards as it locks the lines", async () => {
    phone.value = true;
    npcsData.value = [
      npc({ id: "old", name: "Old", created_at: "2026-01-01T00:00:00Z" }),
      npc({ id: "new", name: "New", created_at: "2026-03-01T00:00:00Z" }),
    ];
    npcQuota.value = { unlimited: false, current: 2, limit: 1 };
    useNpcListLayout().value = "grid";
    const wrapper = await mounted();
    const locked = wrapper.findAll(".stub-mobile-card").filter((c) => c.attributes("data-locked") === "true");
    expect(locked.map((c) => c.attributes("data-to"))).toEqual(["/npcs/new"]);
    useNpcListLayout().value = "rows";
  });

  // Bug: dead and alive can only be told apart by the diamond's colour.
  it("says each line's status in words", async () => {
    phone.value = true;
    npcsData.value = [npc({ id: "a", name: "Aldric", status: "dead" }), npc({ id: "b", name: "Bryn", status: "unknown" })];
    const wrapper = await mounted();
    expect(wrapper.text()).toContain("Dead");
    expect(wrapper.text()).toContain("Status unknown");
  });

  // Bug: the count sits under a long list, or is missing until a filter is on.
  it("counts the NPCs above the list, and says how many a filter left", async () => {
    const all = await mounted();
    expect(all.text()).toMatch(/^2 NPCs/);
    const narrowed = await mounted({ search: "smith" });
    expect(narrowed.text()).toMatch(/^1 of 2 NPCs/);
    const none = await mounted({ search: "zzz" });
    expect(none.text()).toMatch(/^0 of 2 NPCs/);
  });

  // Bug: a line at the table cannot be selected.
  it("selects a line at the table", async () => {
    useAppUiStore().sessionRunning = true;
    const wrapper = await mounted();
    await exposed(wrapper).toggleSelectMode();
    await wrapper.findAll('input[type="checkbox"]')[0]!.trigger("click");
    expect(wrapper.text()).toContain("1 selected");
  });
});

describe("NpcList in low art (#1179)", () => {
  const { setLowArt } = useLowArt();
  beforeEach(() => {
    npcsData.value = [];
    allLocations.value = [{ id: "inn", name: "The Gilded Bun" }];
  });
  afterEach(() => {
    setLowArt(false);
    allLocations.value = [];
  });

  const withPicture = () =>
    npc({
      id: "e1",
      name: "Elowen Vance",
      portrait_url: "https://cdn/elowen.webp",
      location_id: "inn",
      tags: ["baker", "rumours"],
    });

  // Bug: the NPC list still downloads portraits in low art.
  it("draws the ledger without a single image, the name and its columns on the line", async () => {
    npcsData.value = [withPicture()];
    setLowArt(true);
    const wrapper = mountList();
    await flushMicrotasks();
    expect(wrapper.find("img").exists()).toBe(false);
    expect(wrapper.find("[data-ledger-head]").text()).toContain("Occupation");
    const line = wrapper.text();
    expect(line).toContain("Elowen Vance");
    expect(line).toContain("Innkeeper");
    expect(line).toContain("The Gilded Bun");
    expect(line).toContain("Friendly");
    expect(line).toContain("baker · rumours");
  });

  // Bug: low art off must stay the picture list: no ledger head, the cards as before.
  it("keeps the picture grid with low art off", async () => {
    npcsData.value = [withPicture()];
    const wrapper = mountList();
    await flushMicrotasks();
    expect(wrapper.find("[data-ledger-head]").exists()).toBe(false);
    expect(wrapper.find(".stub-card").exists()).toBe(true);
  });
});
