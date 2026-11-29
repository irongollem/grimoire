// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import LevelUpSkillPicker from "./LevelUpSkillPicker.vue";

const options = [
  { key: "athletics" as const, label: "Athletics" },
  { key: "history" as const, label: "History" },
  { key: "insight" as const, label: "Insight" },
];

describe("LevelUpSkillPicker", () => {
  it("offers exactly the options it is given", () => {
    const w = mount(LevelUpSkillPicker, { props: { options, count: 2, listIsAny: false, modelValue: [] } });
    expect(w.findAll("input[type=checkbox]")).toHaveLength(3);
  });

  // Bug caught (#1309): a player could tick more skills than the class allows.
  it("stops at the class's count and locks the unticked ones", () => {
    const w = mount(LevelUpSkillPicker, { props: { options, count: 2, listIsAny: false, modelValue: ["athletics", "history"] } });
    const boxes = w.findAll("input[type=checkbox]");
    expect(boxes.map((b) => (b.element as HTMLInputElement).disabled)).toEqual([false, false, true]);
  });

  it("emits the ticked skill added to the picks", async () => {
    const w = mount(LevelUpSkillPicker, { props: { options, count: 2, listIsAny: false, modelValue: ["athletics"] } });
    await w.findAll("input[type=checkbox]")[2].setValue(true);
    expect(w.emitted("update:modelValue")?.[0]).toEqual([["athletics", "insight"]]);
  });
});
