import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import LibraryRollTableSheet from "./LibraryRollTableSheet.vue";

const openTable = vi.fn();
const openNames = vi.fn();
const copy = vi.fn();

const familiar = vi.hoisted(() => ({ open: true }));
const culture = vi.hoisted(() => ({ on: false }));
vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanOpenFamiliar: () => ref(familiar.open) }));
vi.mock("@/stores/ui/ask", () => ({ useAskUiStore: () => ({ openTable, openNames }) }));
vi.mock("@/composables/dungeon-features/useRollTables", () => ({
  useLibraryRollTable: () => ({
    data: ref(culture.on
      ? {
          id: "grimoire_names_coastal", name: "Coastal", description: null, dice: null, source: "grimoire-names",
          name_patterns: ["family", "given_short"],
          entries: [
            { min: 1, max: 1, weight: 1, label: "Gull", notes: null, slot: "start", concept: "bird" },
            { min: 1, max: 1, weight: 1, label: "-wick", notes: null, slot: "end", concept: "village" },
          ],
          tags: [], notes: null, created_at: "", updated_at: "",
        }
      : {
          id: "grimoire_rumours", name: "Rumours", description: null, dice: null, source: "grimoire-tables",
          entries: [{ min: 1, max: 1, weight: 2, label: "A {{table:grimoire_names}} is missing", notes: null }],
          tags: [], notes: null, created_at: "", updated_at: "",
        }),
    isLoading: ref(false),
  }),
  useCopyLibraryRollTableToCampaign: () => ({ mutateAsync: copy, isPending: ref(false) }),
}));
vi.mock("@/composables/dungeon-features/useTableResolver", () => ({
  useTableResolver: () => ({ nameOf: () => "Names", isLoading: ref(false) }),
}));
vi.mock("@/stores/campaign", async () => {
  const { defineStore } = await import("pinia");
  return { useCampaignStore: defineStore("campaign-test", () => ({ activeCampaignId: ref("c1") })) };
});

describe("LibraryRollTableSheet (#1449)", () => {
  it("rolls a library table where it is, without copying it, and shows no token", async () => {
    const { createPinia } = await import("pinia");
    const w = mount(LibraryRollTableSheet, {
      props: { tableId: "grimoire_rumours" },
      global: { plugins: [createPinia()], stubs: { LibraryReadOnlyBanner: true } },
    });
    await w.findAll("button").find((b) => b.text() === "Roll in the Familiar")!.trigger("click");
    expect(openTable).toHaveBeenCalledWith("grimoire_rumours");
    expect(copy).not.toHaveBeenCalled();
    expect(w.text()).toContain("A @Names is missing");
    expect(w.text()).toContain("weight 2");
  });

  // Bug caught: "Roll in the Familiar" offered with no campaign, where the roll never arrives.
  it("offers no roll where the Familiar cannot open", async () => {
    const { createPinia } = await import("pinia");
    familiar.open = false;
    const w = mount(LibraryRollTableSheet, {
      props: { tableId: "grimoire_rumours" },
      global: { plugins: [createPinia()], stubs: { LibraryReadOnlyBanner: true } },
    });
    familiar.open = true;
    expect(w.text()).not.toContain("Roll in the Familiar");
  });

  // Bug caught: a library culture opened as a bare entry list (no Starts/Ends, no concepts), or with inputs a DM could type in
  // and think they were editing the book (frame 12: the copy is the editable one).
  it("shows a library culture as read-only starts and ends with their concepts", async () => {
    const { createPinia } = await import("pinia");
    culture.on = true;
    const w = mount(LibraryRollTableSheet, {
      props: { tableId: "grimoire_names_coastal" },
      global: { plugins: [createPinia()], stubs: { LibraryReadOnlyBanner: true } },
    });
    culture.on = false;
    expect(w.text()).toContain("Coastal · name parts");
    const [start, end] = w.findAll("[data-testid='culture-part']");
    expect(start.text()).toContain("Gull");
    expect(start.text()).toContain("bird");
    expect(end.text()).toContain("-wick");
    expect(end.text()).toContain("village");
    expect(w.find("input").exists()).toBe(false);
    expect(w.text()).not.toContain("Add a start");
    // The patterns are chips of the button primitive that take no press, not a hand-made span.
    const chips = w.findAll('[data-testid="culture-pattern-chip"]');
    expect(chips.map((c) => c.text())).toEqual(["Start + End · family", "Start · given, short"]);
    expect(chips.every((c) => c.element.tagName === "SPAN" && c.attributes("aria-pressed") === undefined)).toBe(true);
    // Frame 12's Defaults card: this library culture is the default for a coast human.
    expect(w.text()).toContain("Coast · every era");
  });

  // Bug caught: a library culture offering to roll its parts as a table instead of building names from it.
  it("builds names from a library culture, never rolls it", async () => {
    const { createPinia } = await import("pinia");
    culture.on = true;
    const w = mount(LibraryRollTableSheet, {
      props: { tableId: "grimoire_names_coastal" },
      global: { plugins: [createPinia()], stubs: { LibraryReadOnlyBanner: true } },
    });
    culture.on = false;
    expect(w.text()).not.toContain("Roll in the Familiar");
    await w.get('[data-testid="build-names"]').trigger("click");
    expect(openNames).toHaveBeenCalledWith("grimoire_names_coastal");
  });
});
