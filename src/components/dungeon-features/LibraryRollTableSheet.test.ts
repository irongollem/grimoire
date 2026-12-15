import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import LibraryRollTableSheet from "./LibraryRollTableSheet.vue";

const openTable = vi.fn();
const copy = vi.fn();

const familiar = vi.hoisted(() => ({ open: true }));
vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanOpenFamiliar: () => ref(familiar.open) }));
vi.mock("@/stores/ui/ask", () => ({ useAskUiStore: () => ({ openTable }) }));
vi.mock("@/composables/dungeon-features/useRollTables", () => ({
  useLibraryRollTable: () => ({
    data: ref({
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
});
