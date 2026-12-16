import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount } from "@vue/test-utils";
import { reactive } from "vue";
import VaultTabs from "./VaultTabs.vue";

const state = reactive({ path: "/vault", vault: true });
const push = vi.fn();
vi.mock("vue-router", () => ({ useRoute: () => state, useRouter: () => ({ push }) }));
vi.mock("@/composables/rules/useGameSystem", () => ({
  useGameSystem: () => ({ offers: (f: string) => (f === "item-vault" ? state.vault : true) }),
}));

const tab = (w: ReturnType<typeof mount>, label: string) => w.findAll("button").find((b) => b.text() === label);

describe("VaultTabs", () => {
  beforeEach(() => {
    state.path = "/vault";
    state.vault = true;
    push.mockClear();
  });

  // Bug caught: the strip drawn in Generic, pointing at a Vault that system does not have.
  it("draws nothing where the Vault is not offered", () => {
    state.vault = false;
    expect(mount(VaultTabs).findAll("button")).toHaveLength(0);
  });

  // Bug caught: Loot tables tab navigating nowhere (or to the removed ?tab= query).
  it("goes to /loot-tables and back to /vault", async () => {
    await tab(mount(VaultTabs), "Loot tables")!.trigger("click");
    expect(push).toHaveBeenCalledWith("/loot-tables");
    state.path = "/loot-tables";
    push.mockClear();
    await tab(mount(VaultTabs), "Items")!.trigger("click");
    expect(push).toHaveBeenCalledWith("/vault");
  });
});
