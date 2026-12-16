import { mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import HearthChecks from "./HearthChecks.vue";
import type { PartyMember } from "@/types/party.types";

const Table = defineComponent({
  name: "AbilityScoreTable",
  emits: ["roll-ability", "roll-save"],
  setup: () => () => h("div", { "data-testid": "table" }),
});
const Skills = defineComponent({ name: "SkillRollList", emits: ["roll"], setup: () => () => h("div") });

function mountChecks() {
  const sheet = {
    effectiveScores: ref({}),
    saves: ref(undefined),
    abilityCheckBonus: ref(null),
    rolls: {},
    rollAbility: vi.fn(),
    rollSave: vi.fn(),
    onChildRoll: vi.fn(),
  };
  const wrapper = mount(HearthChecks, {
    props: { member: { id: "pm-1" } as PartyMember, sheet: sheet as never },
    global: { stubs: { AbilityScoreTable: Table, SkillRollList: Skills } },
    attachTo: document.body,
  });
  return { wrapper, sheet, header: () => wrapper.find("button[aria-expanded]") };
}

describe("HearthChecks", () => {
  // #1437 y2: eighteen skills open on arrival pushed everything else off the phone.
  it("is folded on arrival and unfolds from its header", async () => {
    const { wrapper, header } = mountChecks();
    expect(header().text()).toContain("Checks, saves and skills");
    expect(header().attributes("aria-expanded")).toBe("false");
    expect(wrapper.find('[data-testid="table"]').isVisible()).toBe(false);
    await header().trigger("click");
    expect(header().attributes("aria-expanded")).toBe("true");
    expect(wrapper.find('[data-testid="table"]').isVisible()).toBe(true);
    wrapper.unmount();
  });

  it("rolls checks, saves and skills through the turn's rolls, whose toast the Hearth shows", () => {
    const { wrapper, sheet } = mountChecks();
    const table = wrapper.findComponent(Table);
    table.vm.$emit("roll-ability", "str", "Strength", 3, null);
    table.vm.$emit("roll-save", "dex", "Dexterity", 1, null);
    wrapper.findComponent(Skills).vm.$emit("roll", { total: 9 });
    expect(sheet.rollAbility).toHaveBeenCalledWith("str", "Strength", 3, null);
    expect(sheet.rollSave).toHaveBeenCalledWith("dex", "Dexterity", 1, null);
    expect(sheet.onChildRoll).toHaveBeenCalledWith({ total: 9 });
    wrapper.unmount();
  });
});
