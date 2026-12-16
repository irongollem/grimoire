import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useVirtualGridViewport } from "@/components/common/list/virtualGridTestViewport";
import { flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import { ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import SpellList from "./SpellList.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import BulkSelectableCard from "@/components/common/list/BulkSelectableCard.vue";
import type { SpellBrowseRow } from "@/types/spell.types";
import { useLowArt } from "@/composables/useLowArt";
import { useListLayout } from "@/composables/useListLayout";

/** happy-dom ships no IntersectionObserver; the sentinel is not under test. */
class IntersectionObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("IntersectionObserver", IntersectionObserverStub);

// vi.hoisted runs before "vue" is bound, so the rows live in a plain array and
// the mocked composable wraps them in refs at call time. The filters it was
// called with are recorded: the server does the filtering now.
const mocks = vi.hoisted(() => ({
  rows: [] as SpellBrowseRow[],
  filters: [] as Array<Record<string, string>>,
  add: vi.fn(),
  remove: vi.fn(),
  toastError: vi.fn(),
  mobile: false,
  counts: null as { total: number; scopeTotal: number } | null,
}));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/useBreakpoint")>()),
  useIsMobile: () => ref(mocks.mobile),
}));
vi.mock("@/composables/library/useSourceTitles", () => ({
  useSourceTitles: () => ({
    labelFor: (source: string | null | undefined, title?: string | null) => (source ? (title ?? source) : null),
  }),
}));

vi.mock("@/composables/spells/useSpellBrowse", () => ({
  useSpellBrowse: (filters: () => Record<string, string>) => {
    mocks.filters.push(filters());
    return {
      rows: ref(mocks.rows),
      total: ref(mocks.counts?.total ?? mocks.rows.length),
      scopeTotal: ref(mocks.counts?.scopeTotal ?? mocks.rows.length),
      selectableIds: ref(mocks.rows.filter((r) => r.is_own && !r.is_shared).map((r) => r.id)),
      ready: ref(true),
      hasNextPage: ref(false),
      isFetchingNextPage: ref(false),
      fetchNextPage: vi.fn(),
      isLoading: ref(false),
      error: ref(null),
    };
  },
}));
vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ prefetchQuery: vi.fn() }) }));
vi.mock("@/composables/spells/useSpells", () => ({
  fetchResolvedSpell: vi.fn(),
  resolvedSpellKey: (id: string) => ["resolved-spell", id],
}));
// Sidesteps useScrollRestore's onBeforeRouteLeave, which needs an installed
// router — irrelevant to the bulk-selection wiring under test here.
vi.mock("@/composables/useScrollRestore", () => ({
  useScrollRestore: () => ({ savedCount: undefined, linkCount: vi.fn() }),
}));
vi.mock("@/composables/party/useCharacterSpells", () => ({
  useAddCharacterSpell: () => ({ mutateAsync: mocks.add, isPending: ref(false) }),
  useChangePreparedSpell: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
  useRemoveCharacterSpell: () => ({ mutate: mocks.remove, isPending: ref(false) }),
}));
vi.mock("@/composables/party/useSpellReplacement", () => ({
  useSpellReplacement: () => ({ candidate: ref(null), clear: vi.fn() }),
}));
vi.mock("@/composables/rules/useRuleset", () => ({
  useRuleset: () => ({ ruleset: ref("2014") }),
}));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ error: mocks.toastError, success: vi.fn(), info: vi.fn(), fromError: (e: unknown) => String(e) }),
}));

function makeSpell(overrides: Partial<SpellBrowseRow> = {}): SpellBrowseRow {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Test Spell",
    level: 1,
    school: "evocation",
    ritual: false,
    casting_time: "1 action",
    range: "60 feet",
    components: ["V", "S"],
    concentration: false,
    classes: [],
    tags: [],
    source: null,
    source_title: null,
    source_url: null,
    image_url: null,
    image_focal_point: null,
    is_shared: false,
    is_own: true,
    ...overrides,
  };
}

beforeEach(() => setActivePinia(createPinia()));

// EntityGridCard draws the AI chip itself (it reads provenance through TanStack Query,
// which these tests mount without).
const globalStubs = { stubs: { RouterLink: RouterLinkStub, AiImageBadge: true } };

// jsdom has no layout; see the helper for what this stands in for.
useVirtualGridViewport({ viewportPx: 1000000, itemPx: 200 });

async function mountList(
  props: Partial<{ selecting: boolean; selectedIds: ReadonlySet<string>; sourceFilter: string }> = {},
) {
  const wrapper = mount(SpellList, {
    props: {
      search: "",
      levelFilter: "",
      schoolFilter: "",
      classFilter: "",
      sourceFilter: "all",
      ...props,
    },
    global: globalStubs,
  });
  await flushPromises(); // VirtualGrid finds its scroller on mount, rows follow
  return wrapper;
}

describe("SpellList — bulk selection (#875)", () => {
  beforeEach(() => {
    mocks.rows = [];
    mocks.filters = [];
  });

  it("excludes a shared/library row (source_record_key set) from selectableIds", async () => {
    mocks.rows = [
      makeSpell({ id: "11111111-1111-4111-8111-111111111111", name: "Homebrew Bolt" }),
      makeSpell({ id: "22222222-2222-4222-8222-222222222222", name: "Fireball", is_shared: true }),
    ];
    const wrapper = await mountList();
    expect(wrapper.vm.selectableIds).toEqual(["11111111-1111-4111-8111-111111111111"]);
  });

  it("selectableIds is the server's whole answer, not the loaded rows", async () => {
    mocks.rows = [makeSpell(), makeSpell({ id: "22222222-2222-4222-8222-222222222222" })];
    const wrapper = await mountList();
    expect(wrapper.vm.selectableIds).toHaveLength(2);
    expect(wrapper.vm.selectableReady).toBe(true);
    expect(wrapper.findAllComponents(BulkSelectableCard)).toHaveLength(2);
  });

  it("wraps a DM-owned row's card with selecting on, but a shared row's with selecting off", async () => {
    mocks.rows = [
      makeSpell({ id: "11111111-1111-4111-8111-111111111111", name: "Homebrew Bolt" }),
      makeSpell({ id: "22222222-2222-4222-8222-222222222222", name: "Fireball", is_shared: true }),
    ];
    const wrapper = await mountList({ selecting: true });
    const cards = wrapper.findAllComponents(BulkSelectableCard);
    expect(cards).toHaveLength(2);
    expect(cards[0].props("selecting")).toBe(true);
    expect(cards[1].props("selecting")).toBe(false);
  });

  it("does not enter selecting mode for any row when the list-wide flag is off", async () => {
    mocks.rows = [makeSpell({ id: "11111111-1111-4111-8111-111111111111" })];
    const wrapper = await mountList({ selecting: false });
    expect(wrapper.findComponent(BulkSelectableCard).props("selecting")).toBe(false);
  });

  it("reflects selectedIds onto the matching card's selected prop", async () => {
    mocks.rows = [
      makeSpell({ id: "11111111-1111-4111-8111-111111111111" }),
      makeSpell({ id: "22222222-2222-4222-8222-222222222222" }),
    ];
    const wrapper = await mountList({
      selecting: true,
      selectedIds: new Set(["22222222-2222-4222-8222-222222222222"]),
    });
    const cards = wrapper.findAllComponents(BulkSelectableCard);
    expect(cards[0].props("selected")).toBe(false);
    expect(cards[1].props("selected")).toBe(true);
  });

  it("toggling a card emits toggle-select with that row's id", async () => {
    mocks.rows = [makeSpell({ id: "11111111-1111-4111-8111-111111111111" })];
    const wrapper = await mountList({ selecting: true });
    await wrapper.findComponent(BulkSelectableCard).vm.$emit("toggle");
    expect(wrapper.emitted("toggle-select")).toEqual([["11111111-1111-4111-8111-111111111111"]]);
  });

  it("puts the checkbox chip in the top-right corner, clear of the Edit button at top-left", async () => {
    mocks.rows = [makeSpell({ id: "11111111-1111-4111-8111-111111111111" })];
    const wrapper = await mountList({ selecting: true });
    expect(wrapper.findComponent(BulkSelectableCard).props("corner")).toBe("top-right");
  });
});

describe("SpellList filters", () => {
  it("hands every filter to the server query, search passed raw (the composable settles it)", async () => {
    mocks.filters = [];
    mocks.rows = [];
    await mountList({ sourceFilter: "custom" });
    expect(mocks.filters[0]).toEqual({
      search: "", level: "", school: "", class: "", source: "custom",
    });
  });

  it("the Edit button is hidden for a shared row", async () => {
    mocks.rows = [
      makeSpell({ id: "11111111-1111-4111-8111-111111111111", name: "Homebrew Bolt" }),
      makeSpell({ id: "22222222-2222-4222-8222-222222222222", name: "Fireball", is_shared: true }),
    ];
    const wrapper = await mountList();
    const edits = wrapper.findAllComponents(AppButton).filter((b) => b.props("tooltip") === "Edit spell");
    expect(edits).toHaveLength(1);
  });

  it("a custom spell another member owns has no Edit button and is not selectable", async () => {
    mocks.rows = [
      makeSpell({ id: "11111111-1111-4111-8111-111111111111", name: "Homebrew Bolt" }),
      makeSpell({ id: "33333333-3333-4333-8333-333333333333", name: "Player Spell", is_own: false }),
    ];
    const wrapper = await mountList({ selecting: true });
    const edits = wrapper.findAllComponents(AppButton).filter((b) => b.props("tooltip") === "Edit spell");
    expect(edits).toHaveLength(1);
    const cards = wrapper.findAllComponents(BulkSelectableCard);
    expect(cards[0].props("selecting")).toBe(true);
    expect(cards[1].props("selecting")).toBe(false);
  });
});

describe("SpellList cards", () => {
  it("a DM card links to the spell, which opens over the grid", async () => {
    mocks.rows = [makeSpell({ id: "11111111-1111-4111-8111-111111111111" })];
    const wrapper = await mountList();
    const link = wrapper.findComponent(RouterLinkStub);
    expect(link.props("to")).toBe("/spells/11111111-1111-4111-8111-111111111111");
  });

  it("a player card is a button that emits spell-click instead of navigating", async () => {
    const spell = makeSpell({ id: "11111111-1111-4111-8111-111111111111" });
    mocks.rows = [spell];
    const wrapper = mount(SpellList, {
      props: {
        search: "", levelFilter: "", schoolFilter: "", classFilter: "", sourceFilter: "all",
        playerMemberId: "member-1",
      },
      global: globalStubs,
    });
    await flushPromises();
    expect(wrapper.findComponent(RouterLinkStub).exists()).toBe(false);
    await wrapper.find("button[aria-label='Test Spell']").trigger("click");
    expect(wrapper.emitted("spell-click")).toEqual([[spell]]);
  });

  it("shows the level on the art and the source on a library row", async () => {
    mocks.rows = [makeSpell({ level: 3, is_shared: true, source: "deep-magic", source_title: "Deep Magic" })];
    const wrapper = await mountList();
    expect(wrapper.text()).toContain("3rd");
    expect(wrapper.text()).toContain("Deep Magic");
  });
});

describe("SpellList learning a spell", () => {
  const SPELL = "11111111-1111-4111-8111-111111111111";
  beforeEach(() => {
    mocks.add.mockReset().mockResolvedValue(undefined);
    mocks.remove.mockReset();
    mocks.toastError.mockReset();
    mocks.rows = [makeSpell({ id: SPELL, level: 1 })];
  });

  async function playerList(extra: Record<string, unknown>) {
    const wrapper = mount(SpellList, {
      props: {
        search: "", levelFilter: "", schoolFilter: "", classFilter: "", sourceFilter: "all",
        playerMemberId: "member-1", sourceClassId: "class-1", ...extra,
      },
      global: globalStubs,
    });
    await flushPromises();
    return wrapper;
  }
  const overlayButton = (w: Awaited<ReturnType<typeof playerList>>) =>
    w.findAll("button").find((b) => ["Learn", "Prepare", "Add", "Learned", "Prepared", "Added"].includes(b.text()))!;

  it.each([
    ["known", "Learn", false],
    ["prepared", "Prepare", true],
    ["spellbook", "Add", false],
  ] as const)("a %s caster's button reads %s and adds the spell with isPrepared=%s", async (casterType, label, isPrepared) => {
    const w = await playerList({ casterType });
    expect(overlayButton(w).text()).toBe(label);
    await overlayButton(w).trigger("click");
    expect(mocks.add).toHaveBeenCalledWith({ partyMemberId: "member-1", spellId: SPELL, isPrepared, sourceClassId: "class-1" });
  });

  it("adds nothing when no class is chosen in the browse filter", async () => {
    const w = await playerList({ casterType: "known", sourceClassId: null });
    await overlayButton(w).trigger("click");
    expect(mocks.add).not.toHaveBeenCalled();
  });

  it("offers no learn button to a non-caster or outside the player portal", async () => {
    expect((await playerList({ casterType: "none" })).findAll("button").some((b) => b.text() === "Learn")).toBe(false);
    expect((await mountList()).findAll("button").some((b) => ["Learn", "Prepare", "Add"].includes(b.text()))).toBe(false);
  });

  it("a prepared caster sees a spell as prepared only when it is prepared, not merely known", async () => {
    const known = await playerList({ casterType: "prepared", knownSpellIds: [SPELL], preparedSpellIds: [] });
    expect(overlayButton(known).text()).toBe("Prepare");
    const prepared = await playerList({ casterType: "prepared", knownSpellIds: [SPELL], preparedSpellIds: [SPELL] });
    expect(overlayButton(prepared).text()).toBe("Prepared");
  });

  it("clicking a learned spell removes it from this class", async () => {
    const w = await playerList({ casterType: "known", knownSpellIds: [SPELL] });
    expect(overlayButton(w).text()).toBe("Learned");
    await overlayButton(w).trigger("click");
    expect(mocks.remove).toHaveBeenCalledWith({ partyMemberId: "member-1", spellId: SPELL, sourceClassId: "class-1" });
  });

  it("reports a refused add as an error instead of failing silently", async () => {
    mocks.add.mockRejectedValue(new Error("Cleric spell limit of 10 reached"));
    const w = await playerList({ casterType: "known" });
    await overlayButton(w).trigger("click");
    await flushPromises();
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("limit of 10"));
  });
});

describe("SpellList in low art (#1179)", () => {
  const { setLowArt } = useLowArt();
  const layout = useListLayout("spells", "grid");
  const settled = async () => {
    for (let i = 0; i < 4; i += 1) await flushPromises();
  };
  beforeEach(() => {
    setLowArt(true);
    layout.value = "grid";
    mocks.rows = [makeSpell({ name: "Fire Bolt", level: 0, concentration: true, image_url: "https://cdn.test/fire-bolt.webp" })];
  });
  afterEach(() => {
    setLowArt(false);
    layout.value = "grid";
  });

  it("the spell grid still downloads art in low art: a spell with art renders no img and the name still shows", async () => {
    const w = await mountList();
    expect(w.find("img").exists()).toBe(false);
    expect(w.text()).toContain("Fire Bolt");
  });

  it("a card carries the school as its eyebrow and a cantrip's level as the letter C, not 0", async () => {
    const w = await mountList();
    const card = w.find('[data-art-free="true"]');
    expect(card.text().toLowerCase()).toContain("evocation");
    expect(card.text()).toContain("1 action · 60 feet");
    expect(card.findAll(".sr-only").some((e) => e.text() === "Spell level C")).toBe(true);
  });

  it("the ledger rows draw no picture and fill the level, school, casting time and range columns", async () => {
    layout.value = "rows";
    const w = await mountList();
    await settled();
    expect(w.find("img").exists()).toBe(false);
    expect(w.find("[data-ledger-head]").text()).toContain("Casting time");
    const line = w.text();
    expect(line).toContain("Fire Bolt");
    expect(line).toContain("60 feet");
  });

  it("the player's Learn button stays reachable in the card foot", async () => {
    const w = mount(SpellList, {
      props: {
        search: "", levelFilter: "", schoolFilter: "", classFilter: "", sourceFilter: "all",
        playerMemberId: "member-1", sourceClassId: "class-1", casterType: "known",
      },
      global: globalStubs,
    });
    await flushPromises();
    expect(w.findAll("button").some((b) => b.text() === "Learn")).toBe(true);
  });

  it("with low art off the same row still paints its art", async () => {
    setLowArt(false);
    const w = await mountList();
    expect(w.find("img").exists()).toBe(true);
  });
});

describe("SpellList — phone count", () => {
  afterEach(() => {
    mocks.mobile = false;
    mocks.counts = null;
  });

  it("counts the matches out of every spell, not the pages loaded so far", async () => {
    mocks.rows = [makeSpell()];
    mocks.mobile = true;
    mocks.counts = { total: 120, scopeTotal: 400 };
    const wrapper = await mountList();
    expect(wrapper.text()).toContain("120 of 400 spells");
  });
});
