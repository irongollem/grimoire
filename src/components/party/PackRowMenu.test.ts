import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import PackRowMenu from "./PackRowMenu.vue";
import { rowGiveDescriptor } from "@/components/inventory/rowLoot";
import type { PartyInventoryItem } from "@/types/inventory.types";

vi.mock("@/components/items/GiveToMenu.vue", () => ({
  default: { name: "GiveToMenu", props: ["item"], template: "<div class='give-to' />" },
}));

const rope = { id: "r1", name: "Rope", quantity: 3, is_container: false, is_attuned: false } as PartyInventoryItem;

async function openMenu(forDm: boolean) {
  const wrapper = mount(PackRowMenu, {
    props: {
      item: rope, carrierName: "Ilse", giveTargets: [{ id: "m2", name: "Bram" }],
      loot: forDm ? rowGiveDescriptor(rope, null) : null,
    },
    attachTo: document.body,
  });
  await wrapper.get("[aria-label='More actions for Rope']").trigger("click");
  const menu = document.querySelector("[role='dialog']")!.textContent ?? "";
  return { wrapper, menu };
}

afterEach(() => { document.body.innerHTML = ""; });

describe("PackRowMenu (#1437 t7)", () => {
  // Fails if "Give to…" joins the old entries instead of replacing them, or takes the rest of the menu with it.
  it("gives the DM Give to… in place of the Give to list and Drop in chat", async () => {
    const { wrapper, menu } = await openMenu(true);
    expect(wrapper.findComponent({ name: "GiveToMenu" }).props("item")).toMatchObject({ source: { kind: "party", id: "r1" } });
    expect(menu).not.toContain("Bram");
    expect(menu).not.toContain("Drop in chat");
    for (const kept of ["Count", "Attune", "Remove"]) expect(menu).toContain(kept);
  });

  it("leaves a player's menu as it was", async () => {
    const { wrapper, menu } = await openMenu(false);
    expect(wrapper.findComponent({ name: "GiveToMenu" }).exists()).toBe(false);
    expect(menu).toContain("Bram");
    expect(menu).toContain("Drop in chat");
  });
});
