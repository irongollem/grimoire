// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import ReplacesField from "./ReplacesField.vue";

const f = (id: string, name: string, ruleset = "2014") => ({ id, name, kind: "feature", mechanics: {}, ruleset, conceptual_key: `${id}_key` });

vi.mock("@/composables/rules/useCustomClasses", () => ({
  useAllSystemClasses: () => ({
    data: ref([
      { class_name: "Ranger", ruleset: "2014", features: { "3": ["prim"] } },
      { class_name: "Druid", ruleset: "2014", features: { "2": ["wild"] } },
    ]),
  }),
  useAllCustomClasses: () => ({ data: ref([]) }),
}));
vi.mock("@/composables/rules/useFeatures", () => ({
  useAllFeatures: () => ({ data: ref([f("prim", "Primeval Awareness"), f("wild", "Wild Shape")]) }),
}));

describe("ReplacesField", () => {
  it("opens on the class that holds the stored key and lists only that class's features", () => {
    const w = mount(ReplacesField, { props: { replaces: "prim_key", ruleset: "2014" } });
    const [classSelect, featureSelect] = w.findAll("select");
    expect((classSelect.element as HTMLSelectElement).value).toBe("Ranger");
    expect(featureSelect.findAll("option").map((o) => o.text())).toEqual(["Choose a feature", "Primeval Awareness (level 3)"]);
  });

  it("writes the picked feature's key with its class", async () => {
    const w = mount(ReplacesField, { props: { replaces: "", ruleset: "2014" } });
    await w.findAll("select")[0].setValue("Ranger");
    await w.findAll("select")[1].setValue("prim_key");
    expect(w.emitted("update")?.at(-1)).toEqual([{ replaces: "prim_key", replaces_class: "Ranger" }]);
  });

  // Bug: changing the class cleared the stored feature without asking.
  it("keeps the stored feature when the class changes, and shows it", async () => {
    const w = mount(ReplacesField, { props: { replaces: "prim_key", replacesClass: "Ranger", ruleset: "2014" } });
    await w.findAll("select")[0].setValue("Druid");
    expect(w.emitted("update")?.at(-1)).toEqual([{ replaces: "prim_key", replaces_class: "Druid" }]);
  });

  // Bug: a stored class missing from the options showed "Choose a class", disabled the feature select and hid the key.
  it("shows a stored class and key that no table lists, and emits nothing on its own", () => {
    const w = mount(ReplacesField, { props: { replaces: "gone_key", replacesClass: "Renamed", ruleset: "2014" } });
    const [classSelect, featureSelect] = w.findAll("select");
    expect((classSelect.element as HTMLSelectElement).value).toBe("Renamed");
    expect((featureSelect.element as HTMLSelectElement).value).toBe("gone_key");
    expect((featureSelect.element as HTMLSelectElement).disabled).toBe(false);
    expect(w.emitted("update")).toBeUndefined();
  });
});
