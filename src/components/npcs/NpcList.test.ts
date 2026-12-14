import { mount } from "@vue/test-utils";
import { useVirtualGridViewport } from "@/components/common/list/virtualGridTestViewport";
import { reactive, ref, defineComponent, h } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLowArt } from "@/composables/useLowArt";
import NpcList from "./NpcList.vue";
import BulkSelectableCard from "@/components/common/list/BulkSelectableCard.vue";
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
// `useMediaQuery` returns a plain `false` (not a ref) — the component's
// template only ever reads `isMobile` directly (never `.value`), so a bare
// boolean unwraps correctly and reliably forces the desktop grid branch,
// which is the one under test here (NpcGridCard/EntityMobileCard belong to
// other files and are stubbed away below).
// FocalImage mounts the AI chip, whose module reads `useStorage`: keep the real exports.
vi.mock("@vueuse/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vueuse/core")>()),
  useMediaQuery: () => false,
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
  EntityMobileCard: true,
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

  it("searches name, disguise, race, occupation, tag and place, and finds nothing for a stranger", async () => {
    npcsData.value = roster();
    allLocations.value = [{ id: "town", name: "Brightwater" }, { id: "mill", name: "Old Mill" }];
    expect(await shown({ search: "pilgrim" })).toEqual(["b"]);
    expect(await shown({ search: "dwarf" })).toEqual(["a"]);
    expect(await shown({ search: "mayor" })).toEqual(["c"]);
    expect(await shown({ search: "forge" })).toEqual(["a"]);
    expect(await shown({ search: "old mill" })).toEqual(["c"]);
    expect(await shown({ search: "  ALDRIC " })).toEqual(["a"]);
    expect(await shown({ search: "zzz" })).toEqual([]);
  });

  it("narrows by status and by relationship, each only when set", async () => {
    npcsData.value = roster();
    expect(await shown({ statusFilter: "dead" })).toEqual(["b"]);
    expect(await shown({ relFilter: "hostile" })).toEqual(["b", "c"]);
    expect(await shown({ statusFilter: "alive", relFilter: "hostile" })).toEqual(["c"]);
  });

  it("keeps the NPCs in a place and all the places inside it, and never one with no place", async () => {
    npcsData.value = roster();
    descendants.set("region", new Set(["region", "town"]));
    expect(await shown({ locationFilter: "region" })).toEqual(["a"]);
    expect(await shown({ locationFilter: "mill" })).toEqual(["c"]);
  });

  it("keeps the NPCs tied to a chosen character, in either direction of the tie", async () => {
    npcsData.value = roster();
    linkEnds.value = [
      { from_kind: "npc", from_id: "a", to_kind: "party_member", to_id: "pc1" },
      { from_kind: "party_member", from_id: "pc1", to_kind: "npc", to_id: "c" },
      { from_kind: "npc", from_id: "b", to_kind: "party_member", to_id: "pc2" },
    ];
    expect(await shown({ partyMemberFilter: "pc1" })).toEqual(["a", "c"]);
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
    expect(line).toContain("friendly");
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
