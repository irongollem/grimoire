import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushMicrotasks, useVirtualGridViewport } from "@/components/common/list/virtualGridTestViewport";
import { sourceLabel } from "@/lib/library/sourceLabel";
import DungeonCraftRollTablesTab from "./DungeonCraftRollTablesTab.vue";
import { useListLayout } from "@/composables/useListLayout";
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

const LibraryRollTableSheetStub = {
  props: ["tableId"],
  emits: ["done", "used"],
  template: `<div data-testid="library-sheet">{{ tableId }}</div>`,
};

const RollTableDetailViewStub = {
  props: ["inlineId", "inlineNew"],
  emits: ["done"],
  template: `<div data-testid="detail-view" />`,
};

// The tab always passes `copy-label="roll table"` to the grid (#598), so the
// grid always mounts CopyToCampaignDialog — even while closed — and its setup
// unconditionally calls useDmCampaigns(), which needs a real query client.
// Stubbed out here because this suite is about the inline-detail-swap
// interaction, not the copy dialog (that gets its own coverage in
// DungeonCraftEntityGrid.test.ts).
useVirtualGridViewport();

function mountTab() {
  return mount(DungeonCraftRollTablesTab, {
    global: { stubs: { RollTableDetailView: RollTableDetailViewStub, LibraryRollTableSheet: LibraryRollTableSheetStub, CopyToCampaignDialog: true } },
  });
}

function findExact(wrapper: ReturnType<typeof mountTab>, text: string) {
  return wrapper.findAll("button").find((b) => b.text() === text);
}

function findCardButton(wrapper: ReturnType<typeof mountTab>, name: string) {
  return wrapper.findAll("button").find((b) => b.text().includes(name));
}

describe("DungeonCraftRollTablesTab — bulk scope suppresses the inline detail swap (#875)", () => {
  beforeEach(() => {
    mocks.tables = [table()];
    mocks.library = [];
  });

  it("opens the inline detail view on a normal click when not selecting", async () => {
    const wrapper = mountTab();
    await flushMicrotasks();
    await findCardButton(wrapper, "Forest Encounters")!.trigger("click");
    expect(wrapper.find('[data-testid="detail-view"]').exists()).toBe(true);
  });

  it("does not open the inline detail view when the card is clicked while selecting", async () => {
    const wrapper = mountTab();

    await findExact(wrapper, "Select")!.trigger("click");
    await findCardButton(wrapper, "Forest Encounters")!.trigger("click");

    expect(wrapper.find('[data-testid="detail-view"]').exists()).toBe(false);
    expect(wrapper.text()).toContain("1 selected");
  });
});

describe("DungeonCraftRollTablesTab — library tables (#1060)", () => {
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

  it("lists library tables badged with their book and opens one in the read-only sheet", async () => {
    const wrapper = mountTab();
    await flushMicrotasks();
    expect(wrapper.text()).toContain("Grimoire Dungeon Craft");
    await findCardButton(wrapper, "Forest Road")!.trigger("click");
    expect(wrapper.find('[data-testid="library-sheet"]').text()).toBe("grimoire_forest_road");
    expect(wrapper.find('[data-testid="detail-view"]').exists()).toBe(false);
  });

  it("selects the own copy once the sheet reports it used", async () => {
    const wrapper = mountTab();
    await flushMicrotasks();
    await findCardButton(wrapper, "Forest Road")!.trigger("click");
    wrapper.findComponent(LibraryRollTableSheetStub).vm.$emit("used", "11111111-1111-4111-8111-111111111111");
    await wrapper.vm.$nextTick();
    expect(wrapper.find('[data-testid="library-sheet"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="detail-view"]').exists()).toBe(true);
  });

  it("hides a library table shadowed by an own table of the same name", async () => {
    mocks.tables = [table({ name: "forest road" })];
    const wrapper = mountTab();
    await flushMicrotasks();
    expect(wrapper.text()).not.toContain("Grimoire Dungeon Craft");
  });
});

describe("DungeonCraftRollTablesTab — rolling from the list (#1449)", () => {
  beforeEach(() => {
    mocks.tables = [table()];
    mocks.library = [];
    mocks.openTable.mockClear();
    localStorage.clear();
  });
  const roll = (wrapper: ReturnType<typeof mountTab>) => wrapper.find('button[aria-label="Roll Forest Encounters"]');

  it.each(["grid", "rows"] as const)("rolls the table in the Familiar without opening the editor (%s)", async (layout) => {
    useListLayout("roll-tables", "grid").value = layout;
    const wrapper = mountTab();
    await flushMicrotasks();
    expect(roll(wrapper).element.parentElement?.closest("button")).toBeNull();
    await roll(wrapper).trigger("click");
    expect(mocks.openTable).toHaveBeenCalledWith(mocks.tables[0].id);
    expect(wrapper.find('[data-testid="detail-view"]').exists()).toBe(false);
  });

  it.each(["grid", "rows"] as const)("puts no Roll on a table that a click is selecting (%s)", async (layout) => {
    useListLayout("roll-tables", "grid").value = layout;
    const wrapper = mountTab();
    await flushMicrotasks();
    await findExact(wrapper, "Select")!.trigger("click");
    expect(roll(wrapper).exists()).toBe(false);
  });
});

describe("DungeonCraftRollTablesTab — finding a table", () => {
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
