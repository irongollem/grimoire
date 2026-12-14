import { mount, RouterLinkStub } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import DashboardName from "./DashboardName.vue";
import type { SearchKind } from "@/lib/search/searchRoute";

const show = vi.fn();
vi.mock("@/stores/ui/lookup", () => ({ useLookupUiStore: () => ({ show }) }));

const name = (kind: SearchKind, id: string | null) =>
  mount(DashboardName, { props: { kind, id, name: "Maera" }, global: { stubs: { RouterLink: RouterLinkStub } } });

describe("DashboardName", () => {
  // Bug: a record Look up can read navigates away from the dashboard.
  it("peeks a kind Look up reads", async () => {
    const w = name("npc", "n1");
    await w.find("button").trigger("click");
    expect(show).toHaveBeenCalledWith({ kind: "npc", id: "n1", name: "Maera" });
    expect(w.findComponent(RouterLinkStub).exists()).toBe(false);
  });

  // Bug: a kind with no reader peeks an empty card instead of opening its page.
  it("links a kind Look up cannot read to its page", () => {
    expect(name("quest", "q1").findComponent(RouterLinkStub).props("to")).toBe("/quests/q1");
  });

  // Bug: a name with no record behind it looks clickable and goes to `/npcs/null`.
  it("is plain text with no id", () => {
    const w = name("npc", null);
    expect(w.text()).toBe("Maera");
    expect(w.find("button").exists()).toBe(false);
    expect(w.findComponent(RouterLinkStub).exists()).toBe(false);
  });
});
