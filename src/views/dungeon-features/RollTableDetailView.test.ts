import { mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import RollTableDetailView from "./RollTableDetailView.vue";

const mocks = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), params: { id: "grimoire_forest_road" } as Record<string, string> }));
vi.mock("vue-router", () => ({
  useRoute: () => ({ params: mocks.params, name: "roll-table-detail", query: {} }),
  useRouter: () => ({ replace: mocks.replace, push: mocks.push }),
}));

const SheetStub = {
  props: ["tableId"],
  emits: ["done", "used"],
  template: `<div data-testid="sheet">{{ tableId }}</div>`,
};

// A library slug must never reach the own-table query: it would ask for a uuid column with a slug.
const idSeen = vi.hoisted(() => ({ value: "unset" as string }));
vi.mock("@/composables/dungeon-features/useRollTables", async (orig) => ({
  ...(await orig<object>()),
  useRollTable: (id: { value: string }) => { idSeen.value = id.value; return { data: ref(null), isLoading: ref(false) }; },
}));

describe("RollTableDetailView — library id", () => {
  it("renders the sheet, reads no own table, and moves to the copy on used", async () => {
    const wrapper = mount(RollTableDetailView, { global: { plugins: [createPinia(), [VueQueryPlugin, { queryClient: new QueryClient() }]], stubs: { LibraryRollTableSheet: SheetStub } } });
    expect(wrapper.get('[data-testid="sheet"]').text()).toBe("grimoire_forest_road");
    expect(idSeen.value).toBe("");
    wrapper.findComponent(SheetStub).vm.$emit("used", "11111111-1111-4111-8111-111111111111");
    expect(mocks.replace).toHaveBeenCalledWith("/roll-tables/11111111-1111-4111-8111-111111111111");
    wrapper.findComponent(SheetStub).vm.$emit("done");
    expect(mocks.push).toHaveBeenCalledWith("/roll-tables");
  });
});
