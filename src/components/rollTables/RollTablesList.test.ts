import { createRouter, createMemoryHistory, RouterLink } from "vue-router";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushMicrotasks, useVirtualGridViewport } from "@/components/common/list/virtualGridTestViewport";
import { sourceLabel } from "@/lib/library/sourceLabel";
import { useListLayout } from "@/composables/useListLayout";
import { useRollTablesUiStore } from "@/stores/ui/rollTables";
import RollTablesList from "./RollTablesList.vue";
import type { LibraryRollTable, RollTable } from "@/types/rollTable.types";

function table(overrides: Partial<RollTable> = {}): RollTable {
  return {
    id: "00000000-0000-4000-8000-0000000000a1",
    user_id: "",
    campaign_id: null,
    name: "Forest Encounters",
    description: null,
    dice: "1d20",
    entries: [],
    tags: [],
    players_can_roll: false,
    notes: null,
    created_at: "",
    updated_at: "",
    ...overrides,
  };
}

const mocks = vi.hoisted(() => ({
  tables: [] as ReturnType<typeof table>[],
  library: [] as LibraryRollTable[] | undefined,
  libraryLoading: false,
  openTable: vi.fn(),
}));

const familiar = vi.hoisted(() => ({ open: true }));
vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanOpenFamiliar: () => ref(familiar.open) }));
vi.mock("@/stores/ui/ask", () => ({ useAskUiStore: () => ({ openTable: mocks.openTable }) }));

// The empty-state copy asks whether the library has books on offer (#1060).
vi.mock("@/composables/library/useSourceTitles", () => ({
  useSourceTitles: () => ({
    labelFor: (s: string | null | undefined, t?: string | null) =>
      sourceLabel(s, t, new Map([["grimoire-dungeon-craft", "Grimoire Dungeon Craft"]])),
  }),
}));
vi.mock("@/composables/library/useEnabledSources", () => ({
  useDungeonCraftBooksOffered: () => ref(false),
}));
vi.mock("@/composables/dungeon-features/useRollTables", () => ({
  useRollTables: () => ({ data: ref(mocks.tables), isLoading: ref(false) }),
  useLibraryRollTables: () => ({ data: ref(mocks.library), isLoading: ref(mocks.libraryLoading) }),
}));
vi.mock("@/composables/campaign/useBulkCampaignScope", () => ({
  useBulkCampaignScope: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
}));
vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => ({ activeCampaign: null, activeCampaignId: null }),
}));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), fromError: (e: unknown) => String(e) }),
}));

// The tab always passes `copy-label="roll table"` to the grid (#598), so the
// grid always mounts CopyToCampaignDialog — even while closed — and its setup
// unconditionally calls useDmCampaigns(), which needs a real query client.
// Stubbed out here because this suite is about the inline-detail-swap
// interaction, not the copy dialog (that gets its own coverage in
// DungeonCraftEntityGrid.test.ts).
useVirtualGridViewport();

const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:rest(.*)*", component: { template: "<div />" } }] });
let pinia = createPinia();
beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
});

function mountTab() {
  return mount(RollTablesList, {
    global: { plugins: [pinia, router], stubs: { CopyToCampaignDialog: true } },
  });
}

function findExact(wrapper: ReturnType<typeof mountTab>, text: string) {
  return wrapper.findAll("button").find((b) => b.text() === text);
}

describe("RollTablesList — rows are links, bulk scope stays (#875)", () => {
  beforeEach(() => {
    mocks.tables = [table()];
    mocks.library = [];
  });

  it("links a card to its own page instead of opening anything inline", async () => {
    const wrapper = mountTab();
    await flushMicrotasks();
    const link = wrapper.findAllComponents(RouterLink).find((l) => l.text().includes("Forest Encounters"));
    expect(link?.props("to")).toBe("/roll-tables/00000000-0000-4000-8000-0000000000a1");
  });

  it("selects the card instead of following it while selecting", async () => {
    const wrapper = mountTab();
    await flushMicrotasks();
    await findExact(wrapper, "Select")!.trigger("click");
    await wrapper.findAll("a").find((b) => b.text().includes("Forest Encounters"))!.trigger("click");
    expect(wrapper.text()).toContain("1 selected");
  });
});

describe("RollTablesList — library tables (#1060)", () => {
  const libraryTable = (overrides: Partial<LibraryRollTable> = {}): LibraryRollTable => ({
    id: "grimoire_forest_road",
    name: "Forest Road",
    description: null,
    dice: "1d6",
    entries: [],
    tags: [],
    notes: null,
    source: "grimoire-dungeon-craft",
    created_at: "",
    updated_at: "",
    ...overrides,
  });

  beforeEach(() => {
    mocks.tables = [table()];
    mocks.library = [libraryTable()];
  });

  it("lists library tables badged with their book and links one to its slug page", async () => {
    const wrapper = mountTab();
    await flushMicrotasks();
    expect(wrapper.text()).toContain("Grimoire Dungeon Craft");
    const link = wrapper.findAllComponents(RouterLink).find((l) => l.text().includes("Forest Road"));
    expect(link?.props("to")).toBe("/roll-tables/grimoire_forest_road");
  });

  it("hides a library table shadowed by an own table of the same name", async () => {
    mocks.tables = [table({ name: "forest road" })];
    const wrapper = mountTab();
    await flushMicrotasks();
    expect(wrapper.text()).not.toContain("Grimoire Dungeon Craft");
  });
});

describe("RollTablesList — rolling from the list (#1449)", () => {
  beforeEach(() => {
    mocks.tables = [table()];
    mocks.library = [];
    mocks.openTable.mockClear();
    localStorage.clear();
  });
  const roll = (wrapper: ReturnType<typeof mountTab>) => wrapper.find('button[aria-label="Roll: Forest Encounters"]');

  it.each(["grid", "rows"] as const)("rolls the table in the Familiar without opening its page (%s)", async (layout) => {
    useListLayout("roll-tables", "grid").value = layout;
    const wrapper = mountTab();
    await flushMicrotasks();
    // A sibling of the card's link, never inside it: a click on Roll must not also follow the link.
    expect(roll(wrapper).element.parentElement?.closest("a, button")).toBeNull();
    await roll(wrapper).trigger("click");
    expect(mocks.openTable).toHaveBeenCalledWith(mocks.tables[0].id);
  });

  // Bug caught: a name culture's button said Roll, though pressing it builds names (the dashboard card says Build names).
  it.each(["grid", "rows"] as const)("says Build names on a name culture, and opens it the same way (%s)", async (layout) => {
    useListLayout("roll-tables", "grid").value = layout;
    mocks.tables = [table({ name: "Harbour Names", name_patterns: ["given family"] })];
    const wrapper = mountTab();
    await flushMicrotasks();
    const build = wrapper.find('button[aria-label="Build names: Harbour Names"]');
    expect(build.exists()).toBe(true);
    expect(wrapper.find('button[aria-label="Roll: Harbour Names"]').exists()).toBe(false);
    await build.trigger("click");
    expect(mocks.openTable).toHaveBeenCalledWith(mocks.tables[0].id);
  });

  it.each(["grid", "rows"] as const)("puts no Roll on a table that a click is selecting (%s)", async (layout) => {
    useListLayout("roll-tables", "grid").value = layout;
    const wrapper = mountTab();
    await flushMicrotasks();
    await findExact(wrapper, "Select")!.trigger("click");
    expect(roll(wrapper).exists()).toBe(false);
  });
});

describe("RollTablesList — finding a table", () => {
  const tbl = (n: number, over: Partial<RollTable>) => table({ id: `00000000-0000-4000-8000-0000000000d${n}`, ...over });
  beforeEach(() => {
    mocks.library = [];
    mocks.tables = [
      tbl(1, { name: "Forest Encounters", dice: "1d20", description: "Wolves and worse", tags: ["wild"], entries: [{}] as RollTable["entries"] }),
      tbl(2, { name: "Tavern Rumours", dice: "1d6", description: null, tags: [], entries: [{}, {}] as RollTable["entries"] }),
    ];
  });
  const search = async (wrapper: ReturnType<typeof mountTab>, q: string) => {
    await wrapper.get('input[type="search"]').setValue(q);
    await flushMicrotasks();
  };

  it("searches name, description and tags with surrounding spaces ignored", async () => {
    const wrapper = mountTab();
    await flushMicrotasks();
    for (const [q, shown, hidden] of [
      ["  tavern ", "Tavern Rumours", "Forest Encounters"],
      ["WOLVES", "Forest Encounters", "Tavern Rumours"],
      [" wild ", "Forest Encounters", "Tavern Rumours"],
    ]) {
      await search(wrapper, q);
      expect(wrapper.text()).toContain(shown);
      expect(wrapper.text()).not.toContain(hidden);
    }
  });

  it("filters by die", async () => {
    const wrapper = mountTab();
    await flushMicrotasks();
    await wrapper.get("select").setValue("1d6");
    await flushMicrotasks();
    expect(wrapper.text()).toContain("Tavern Rumours");
    expect(wrapper.text()).not.toContain("Forest Encounters");
  });

  it("shows the loading skeleton while only the library list is still loading", async () => {
    mocks.libraryLoading = true;
    try {
      const wrapper = mountTab();
      await flushMicrotasks();
      expect(wrapper.findComponent({ name: "ListSkeleton" }).exists()).toBe(true);
    } finally {
      mocks.libraryLoading = false;
    }
  });

  it("says 1 entry or N entries correctly", async () => {
    const wrapper = mountTab();
    await flushMicrotasks();
    expect(wrapper.text()).toContain("1 entry");
    expect(wrapper.text()).toContain("2 entries");
  });

  it("waits for both lists rather than showing the DM's own tables alone", async () => {
    mocks.library = undefined;
    const wrapper = mountTab();
    await flushMicrotasks();
    expect(wrapper.text()).not.toContain("Forest Encounters");
  });
});

describe("RollTablesList — filter state lives in the store", () => {
  beforeEach(() => {
    mocks.library = [];
    mocks.tables = [
      table({ id: "00000000-0000-4000-8000-0000000000d1", name: "Forest Encounters", dice: "1d20" }),
      table({ id: "00000000-0000-4000-8000-0000000000d2", name: "Tavern Rumours", dice: "1d6" }),
    ];
  });

  it("keeps a search across a remount and Clear resets it", async () => {
    const first = mountTab();
    await flushMicrotasks();
    await first.get('input[type="search"]').setValue("tavern");
    first.unmount();

    const second = mountTab();
    await flushMicrotasks();
    expect(second.text()).not.toContain("Forest Encounters");
    await second.findAll("button").find((b) => b.text() === "Clear")!.trigger("click");
    await flushMicrotasks();
    expect(second.text()).toContain("Forest Encounters");
    expect(useRollTablesUiStore().rollTablesHasActiveFilters).toBe(false);
  });
});
