// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import ConditionPicker from "./ConditionPicker.vue";

vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2014") }) }));

let wrapper: ReturnType<typeof mount> | null = null;
afterEach(() => { wrapper?.unmount(); wrapper = null; });

async function open(props: { spellEffects?: boolean; conditions?: { name: string }[] }) {
  wrapper = mount(ConditionPicker, { props: { conditions: [], ...props }, attachTo: document.body });
  await wrapper.find("button").trigger("click");
  return document.body.textContent ?? "";
}

describe("ConditionPicker spell effects", () => {
  // Bug caught: Mage Armor offered on a monster, where it changes nothing (its AC is a printed number).
  it("offers Mage Armor under its own heading for a player combatant and not for anyone else", async () => {
    const forPlayer = await open({ spellEffects: true });
    expect(forPlayer).toContain("Spell effects");
    expect(forPlayer).toContain("Mage Armor");
    wrapper?.unmount();
    const forMonster = await open({ spellEffects: false });
    expect(forMonster).not.toContain("Mage Armor");
    expect(forMonster).not.toContain("Spell effects");
  });

  it("picks Mage Armor by name like any condition", async () => {
    await open({ spellEffects: true });
    const chip = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Mage Armor");
    chip?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(wrapper?.emitted("pick")).toEqual([["Mage Armor"]]);
  });
});
