// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { computed, ref, shallowRef } from "vue";
import { useAskUiStore } from "@/stores/ui/ask";

const own = shallowRef<{ id: string; name: string }[]>([]);
const library = shallowRef<{ id: string; name: string; source: string }[]>([]);
const stats = ref(true);
vi.mock("@/composables/ask/useFamiliarTables", () => ({
  useFamiliarTables: () => ({ own: computed(() => own.value), library: computed(() => library.value), loaded: ref(true), failed: ref(false) }),
}));
vi.mock("@/composables/library/useSourceTitles", () => ({ useSourceTitles: () => ({ labelFor: (source: string) => `Book of ${source}` }) }));
vi.mock("@/composables/rules/useGameSystem", () => ({ useGameSystem: () => ({ offers: () => stats.value }) }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({ ...(await importOriginal<object>()), useIsMobile: () => ref(false) }));

import FamiliarShelf from "./FamiliarShelf.vue";

const shelf = (words: boolean) => mount(FamiliarShelf, { props: { words }, global: { stubs: { RouterLink: { template: "<a><slot /></a>" } } } });
const tableNames = (w: ReturnType<typeof shelf>) => w.findAll('[data-testid="shelf-table"]').map((r) => r.text());
const makeIds = (w: ReturnType<typeof shelf>) => w.findAll('[data-testid^="shelf-row-"]').map((r) => r.attributes("data-testid")!.replace("shelf-row-", ""));

describe("FamiliarShelf", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    stats.value = true;
    own.value = [{ id: "0b8f2c1e-6a53-4c0e-9a1d-7c1d2f3a4b5c", name: "Street names" }];
    library.value = [
      { id: "lib_rumours", name: "Rumours", source: "gt" },
      { id: "lib_streets", name: "Street Names", source: "gt" },
    ];
  });

  // Bug caught: an AI generator offered to a campaign that may not ask a model.
  it("offers no AI rows without words, only Names and the tables", () => {
    const w = shelf(false);
    expect(makeIds(w)).toEqual(["names"]);
    expect(w.find('[data-testid="shelf-ai"]').exists()).toBe(false);
    expect(tableNames(w)).toHaveLength(2);
  });

  // Bug caught: the first set out of the design's order, unmarked, or the rest unreachable.
  it("shows a short marked set first, and the rest on request", async () => {
    const w = shelf(true);
    expect(makeIds(w)).toEqual(["names", "npc", "monster", "spell", "quest_hooks", "music_track"]);
    expect(w.findAll('[data-testid="shelf-ai"]')).toHaveLength(5);
    await w.get('[data-testid="shelf-more-make"]').trigger("click");
    expect(makeIds(w)).toContain("puzzle");
  });

  // Bug caught: the book's table listed beside the DM's copy of the same name, above the DM's own, or without its book.
  it("lists the DM's tables first as theirs, then the books' under their titles", () => {
    expect(tableNames(shelf(false))).toEqual(["Street names· yours", "Rumours· Book of gt"]);
  });

  it("rolls the table pressed, without asking for a text box", async () => {
    const w = shelf(false);
    await w.findAll('[data-testid="shelf-table"]')[1].trigger("click");
    const ui = useAskUiStore();
    expect(ui.pendingTable).toBe("lib_rumours");
    expect(ui.focusRequest).toBe(0);
  });

  // Bug caught: the Names row hidden at No AI, or opening a card that asks a model.
  it("opens a Name card from the Names row without a text box", async () => {
    await shelf(false).get('[data-testid="shelf-row-names"]').trigger("click");
    const ui = useAskUiStore();
    expect(ui.pendingNames).toBe(true);
    expect(ui.focusRequest).toBe(0);
  });

  it("opens a generator's card as its page's button does", async () => {
    await shelf(true).get('[data-testid="shelf-row-npc"]').trigger("click");
    expect(useAskUiStore().pendingGenerator).toEqual({ generatorId: "npc" });
  });

  // Bug caught: a search that only looks through the first screenful of tables.
  it("searches every table, past the ones shown", async () => {
    own.value = Array.from({ length: 12 }, (_, i) => ({ id: `0b8f2c1e-6a53-4c0e-9a1d-7c1d2f3a4b${10 + i}`, name: `Table ${10 + i}` }));
    library.value = [];
    const w = shelf(false);
    expect(tableNames(w)).toHaveLength(8);
    await w.get('[data-testid="shelf-table-search"]').setValue("Table 21");
    expect(tableNames(w)).toEqual(["Table 21· yours"]);
  });

  it("points at Dungeon Craft when there is nothing to roll", () => {
    own.value = [];
    library.value = [];
    const w = shelf(false);
    expect(w.get('[data-testid="shelf-no-tables"]').text()).toContain("No roll tables yet.");
    expect(w.find('[data-testid="shelf-table-search"]').exists()).toBe(false);
  });
});
