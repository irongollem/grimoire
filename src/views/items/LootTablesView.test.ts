import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { defineComponent, h, reactive } from "vue";
import LootTablesView from "./LootTablesView.vue";

const state = reactive({ path: "/loot-tables", vault: true });
vi.mock("vue-router", () => ({
  useRoute: () => state,
  useRouter: () => ({ push: vi.fn() }),
  RouterLink: defineComponent({ props: ["to"], setup: (_p, { slots }) => () => h("a", slots.default?.()) }),
}));
vi.mock("@/composables/rules/useGameSystem", () => ({
  useGameSystem: () => ({ offers: (f: string) => (f === "item-vault" ? state.vault : true) }),
}));
vi.mock("@/components/items/LootTablesList.vue", () => ({
  default: defineComponent({ name: "LootTablesList", setup: () => () => h("div", { class: "loot-list-stub" }) }),
}));

const mountView = () =>
  mount(LootTablesView, { global: { plugins: [createPinia()], stubs: { RouterLink: true } } });

describe("LootTablesView", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    state.vault = true;
  });

  // Bug caught: Generic (no Vault) shows a tab strip to a page that does not exist, or titles the page "Vault".
  it("is a plain Loot tables page with no tab strip where the Vault is not offered", () => {
    state.vault = false;
    const w = mountView();
    expect(w.find("h1").text()).toBe("Loot tables");
    expect(w.findAll("button").some((b) => b.text() === "Items")).toBe(false);
    expect(w.find(".loot-list-stub").exists()).toBe(true);
  });

  // Bug caught: Vault systems lose the Items | Loot tables strip on the loot page.
  it("is titled Vault with the strip where the Vault is offered", () => {
    const w = mountView();
    expect(w.find("h1").text()).toBe("Vault");
    expect(w.findAll("button").some((b) => b.text() === "Items")).toBe(true);
  });
});
