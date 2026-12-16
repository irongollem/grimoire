// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { computed, ref, shallowRef } from "vue";
import { useAskUiStore } from "@/stores/ui/ask";

const own = shallowRef<{ id: string; name: string; name_patterns?: string[] | null }[]>([]);
const library = shallowRef<{ id: string; name: string; source: string; name_patterns?: string[] | null }[]>([]);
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
const makeIds = (w: ReturnType<typeof shelf>) => w.findAll('[data-testid^="shelf-row-"]').map((r) => r.attributes("data-testid")!.replace("shelf-row-", "")).filter((id) => !id.startsWith("advise-"));
const adviseIds = (w: ReturnType<typeof shelf>) => w.findAll('[data-testid^="shelf-row-advise-"]').map((r) => r.attributes("data-testid")!.replace("shelf-row-advise-", ""));

describe("FamiliarShelf", () => {
  // Bug caught: the Advise group missing at No AI, or a row asking the panel for the wrong advisor.
  it("draws the Advise group at every stop, and a row asks for its advisor", async () => {
    for (const words of [false, true]) expect(adviseIds(shelf(words))).toEqual(["spell-level", "monster-cr", "encounter-difficulty", "item-price", "treasure-budget"]);
    const w = shelf(false);
    await w.get('[data-testid="shelf-row-advise-monster-cr"]').trigger("click");
    expect(useAskUiStore().pendingAdvisor).toEqual({ advisor: "monster-cr", target: null });
  });

  beforeEach(() => {
    setActivePinia(createPinia());
    stats.value = true;
    own.value = [{ id: "0b8f2c1e-6a53-4c0e-9a1d-7c1d2f3a4b5c", name: "Street names" }];
    library.value = [
      { id: "lib_rumours", name: "Rumours", source: "gt" },
      { id: "lib_streets", name: "Street Names", source: "gt" },
    ];
  });

  // Bug caught: an AI generator offered to a campaign that may not ask a model, or the analog rows hidden at No AI.
  it("offers no AI rows without words, only the analog rows and the tables", () => {
    const w = shelf(false);
    expect(makeIds(w)).toEqual(["names", "npc", "tavern", "shop", "hoard", "rumour", "trinket", "weather", "wilderness"]);
    expect(w.find('[data-testid="shelf-ai"]').exists()).toBe(false);
    expect(tableNames(w)).toHaveLength(2);
  });

  // Bug caught: the first set out of the design's order, unmarked, or the rest unreachable.
  it("shows a short marked set first, and the rest on request", async () => {
    const w = shelf(true);
    expect(makeIds(w)).toEqual(["names", "npc", "tavern", "shop", "hoard", "rumour", "trinket", "weather", "wilderness", "monster", "spell", "quest_hooks", "music_track", "item"]);
    expect(w.findAll('[data-testid="shelf-ai"]')).toHaveLength(5);
    expect(makeIds(w).filter((id) => id === "npc")).toHaveLength(1);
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
    expect(ui.pendingNames).toEqual({ cultureId: null });
    expect(ui.focusRequest).toBe(0);
  });

  // Bug caught: Rumour or Trinket opening nothing, or a card that needs a text box; Weather asking for one.
  // Bug caught: a new analog row (Tavern, Shop, Hoard, Wilderness encounter) opening nothing, or needing a text box, at No AI.
  it.each(["tavern", "shop", "hoard", "wilderness"])("opens the %s card from its unmarked row at No AI", async (id) => {
    const w = shelf(false);
    await w.get(`[data-testid="shelf-row-${id}"]`).trigger("click");
    expect(useAskUiStore().pendingGenerator).toEqual({ generatorId: id });
    expect(w.get(`[data-testid="shelf-row-${id}"]`).find('[data-testid="shelf-ai"]').exists()).toBe(false);
  });

  it.each([["rumour", "rumour"], ["trinket", "trinket"]] as const)("opens %s straight on its rolled card", async (row, id) => {
    await shelf(false).get(`[data-testid="shelf-row-${row}"]`).trigger("click");
    const ui = useAskUiStore();
    expect(ui.pendingRoller).toBe(id);
    expect(ui.focusRequest).toBe(0);
  });

  it("opens the Weather card without a text box", async () => {
    await shelf(false).get('[data-testid="shelf-row-weather"]').trigger("click");
    const ui = useAskUiStore();
    expect(ui.pendingWeather).toBe(true);
    expect(ui.focusRequest).toBe(0);
  });

  // Bug caught: the NPC row gated on words, so No AI had no way to the Roll route.
  it("opens the NPC card from the unmarked NPC row at No AI", async () => {
    const w = shelf(false);
    await w.get('[data-testid="shelf-row-npc"]').trigger("click");
    expect(useAskUiStore().pendingGenerator).toEqual({ generatorId: "npc" });
    expect(w.get('[data-testid="shelf-row-npc"]').find('[data-testid="shelf-ai"]').exists()).toBe(false);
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

  // Bug caught: a culture listed as an ordinary table, its row rolling "gull" as if a part were an entry.
  it("keeps a culture out of the roll list and finds it by search as a Names row", async () => {
    library.value = [...library.value, { id: "grimoire_names_coastal", name: "Coastal", source: "gn", name_patterns: ["family"] }];
    const w = shelf(false);
    expect(tableNames(w).join()).not.toContain("Coastal");
    expect(w.find('[data-testid="shelf-culture"]').exists()).toBe(false);
    await w.get('[data-testid="shelf-table-search"]').setValue("coast");
    const row = w.get('[data-testid="shelf-culture"]');
    expect(row.text()).toContain("Coastal");
    expect(row.get('[data-testid="shelf-culture-hint"]').text()).toBe("Names");
    expect(tableNames(w)).toEqual([]);
    expect(w.text()).not.toContain("No table matches");
  });

  // Bug caught: the culture row rolling or opening an empty Name card instead of the card with this culture picked.
  it("opens the Name card with the culture pressed picked", async () => {
    library.value = [{ id: "grimoire_names_coastal", name: "Coastal", source: "gn", name_patterns: ["family"] }];
    own.value = [{ id: "0b8f2c1e-6a53-4c0e-9a1d-7c1d2f3a4b5c", name: "Street names" }];
    const w = shelf(false);
    await w.get('[data-testid="shelf-table-search"]').setValue("Coastal");
    await w.get('[data-testid="shelf-culture"]').trigger("click");
    const ui = useAskUiStore();
    expect(ui.pendingNames).toEqual({ cultureId: "grimoire_names_coastal" });
    expect(ui.pendingTable).toBeNull();
  });

  // Bug caught: a campaign whose only tables are cultures (Grimoire Names on, none of its own) having no search, so a culture
  // could not be found by name.
  it("still searches when every table is a culture, saying there is nothing to roll", async () => {
    own.value = [];
    library.value = [{ id: "grimoire_names_coastal", name: "Coastal", source: "gn", name_patterns: ["family"] }];
    const w = shelf(false);
    expect(w.get('[data-testid="shelf-no-tables"]').text()).toContain("No roll tables yet.");
    await w.get('[data-testid="shelf-table-search"]').setValue("coast");
    expect(w.find('[data-testid="shelf-culture"]').exists()).toBe(true);
    expect(w.find('[data-testid="shelf-no-tables"]').exists()).toBe(false);
  });

  // Bugs caught: a book's table offered to a player under Roll a table (the DM shares nothing by switching a book on); a
  // DM row (NPC, Weather, an AI generator, an advisor) turning up on the player's shelf.
  it("offers a player three things to make and only the tables the DM shares", () => {
    const w = mount(FamiliarShelf, { props: { words: false, audience: "player" }, global: { stubs: { RouterLink: true } } });
    expect(w.findAll('[data-testid^="shelf-row-"]').map((r) => r.attributes("data-testid"))).toEqual(["shelf-row-names", "shelf-row-trinket", "shelf-row-backstory"]);
    expect(tableNames(w)).toEqual(["Street names· shared by your DM"]);
    expect(w.find('[data-testid="shelf-ai"]').exists()).toBe(false);
    expect(w.text()).not.toContain("Advise");
    expect(w.get('[data-testid="shelf-dm-chooses"]').text()).toBe("Your DM chooses which tables you can roll.");
  });

  // Bugs caught: a player's Trinket or Backstory hook opening the DM's roller (which offers Add as item), or nothing.
  it.each(["trinket", "backstory"] as const)("asks for the player's %s roll", async (id) => {
    const w = mount(FamiliarShelf, { props: { words: false, audience: "player" } });
    await w.get(`[data-testid="shelf-row-${id}"]`).trigger("click");
    const ui = useAskUiStore();
    expect([ui.pendingPlayerRoller, ui.pendingRoller]).toEqual([id, null]);
  });

  // Bugs caught: a book's culture found by a player's search; a player with nothing shared sent to Dungeon Craft.
  it("searches only shared cultures, and says when the DM has shared nothing", async () => {
    own.value = [];
    library.value = [{ id: "grimoire_names_coastal", name: "Coastal", source: "gn", name_patterns: ["family"] }];
    const w = mount(FamiliarShelf, { props: { words: false, audience: "player" } });
    expect(w.get('[data-testid="shelf-no-tables"]').text()).toBe("Your DM hasn't shared any tables with you yet.");
    expect(w.html()).not.toContain("dungeon-craft");
    expect(w.find('[data-testid="shelf-table-search"]').exists()).toBe(false);
  });
});
