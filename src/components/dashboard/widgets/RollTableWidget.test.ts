import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RollTableWidget from "./RollTableWidget.vue";
import { useAskUiStore } from "@/stores/ui/ask";

const tables = ref<unknown[]>([]);
vi.mock("@/composables/dungeon-features/useRollTables", () => ({ useRollTables: () => ({ data: tables }) }));
vi.mock("@/composables/dungeon-features/useTableResolver", () => ({
  useTableResolver: () => ({ resolve: () => null, isLoading: ref(false) }),
}));
vi.mock("@/composables/tableQuestions/useTableQuestions", () => ({ useTableQuestions: () => ({ data: ref([]) }) }));
vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanOpenFamiliar: () => true }));

const stubs = { RouterLink: { template: "<a><slot /></a>" } };
const settings = { rollTableId: "c1" };

describe("RollTableWidget with a name culture in its settings", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug: a card pinned to a table before cultures left the picker rolled a single part ("gull").
  it("offers Build names, not Roll, and opens the Name card with that culture", async () => {
    tables.value = [{ id: "c1", name: "Coastal", dice: null, entries: [{ label: "gull", slot: "start", concept: "bird" }], name_patterns: ["family"] }];
    const w = mount(RollTableWidget, { props: { settings }, global: { stubs } });
    expect(w.text()).toContain("name culture");
    expect(w.findAll("button").some((b) => b.text() === "Roll")).toBe(false);
    const opened = vi.spyOn(useAskUiStore(), "openNames");
    await w.get("[data-testid=roll-card-build-names]").trigger("click");
    expect(opened).toHaveBeenCalledWith("c1");
  });

  it("an ordinary table still rolls", () => {
    tables.value = [{ id: "c1", name: "Rumours", dice: "1d6", entries: [{ min: 1, max: 6, label: "x" }], name_patterns: null }];
    const w = mount(RollTableWidget, { props: { settings }, global: { stubs } });
    expect(w.find("[data-testid=roll-card-culture]").exists()).toBe(false);
    expect(w.text()).toContain("Roll 1d6");
  });
});
