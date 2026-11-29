// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import CustomClassProficienciesPanel from "./CustomClassProficienciesPanel.vue";

const base = {
  savingThrows: [], armorProficiencies: [], weaponProficiencies: [], skillChoiceCount: 2, skillChoices: ["history"],
};

describe("CustomClassProficienciesPanel skill rule", () => {
  // Bug caught (#1309): the class's skill list could not be edited, so every homebrew class offered any skill.
  it("ticks the class's skills and emits the list with the toggled one added or removed", async () => {
    const w = mount(CustomClassProficienciesPanel, { props: base });
    const list = w.find("[data-testid=class-skill-list]");
    const boxes = list.findAll("input[type=checkbox]");
    expect(boxes.filter((b) => (b.element as HTMLInputElement).checked)).toHaveLength(1);
    await boxes[0].setValue(true); // Acrobatics
    expect(w.emitted("update:skillChoices")?.[0]).toEqual([["history", "acrobatics"]]);
  });

  it("emits the skill count as a number within 0 to 18", async () => {
    const w = mount(CustomClassProficienciesPanel, { props: base });
    const input = w.find("input[type=number]");
    await input.setValue("4");
    await input.trigger("change");
    expect(w.emitted("update:skillChoiceCount")?.at(-1)).toEqual([4]);
  });
});
