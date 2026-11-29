// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import MechanicsEditor from "./MechanicsEditor.vue";

vi.mock("@/composables/rules/useCustomClasses", () => ({
  useAllSystemClasses: () => ({ data: ref([]) }),
  useAllCustomClasses: () => ({ data: ref([]) }),
}));
vi.mock("@/composables/rules/useFeatures", () => ({ useAllFeatures: () => ({ data: ref([]) }) }));

const stored = { replaces: "prim_key", replaces_class: "Ranger" };

describe("MechanicsEditor Replaces section", () => {
  // Bug: a stored `replaces` was invisible, and so could not be removed, without a 2014 ruleset.
  it.each([[undefined], ["2024" as const]])("shows a stored value and lets it be removed when the ruleset is %s", async (ruleset) => {
    const w = mount(MechanicsEditor, { props: { mechanics: stored, ruleset } });
    expect(w.text()).toContain("prim_key");
    await w.find('button[aria-label="Remove"]').trigger("click");
    expect(w.emitted("update:mechanics")?.at(-1)).toEqual([{}]);
  });

  it("offers adding a replacement only for a 2014 class feature", () => {
    const add = (props: Record<string, unknown>) => mount(MechanicsEditor, { props: { mechanics: {}, ...props } }).text().includes("Replaces another feature");
    expect(add({ ruleset: "2014" })).toBe(true);
    expect(add({ ruleset: "2024" })).toBe(false);
    expect(add({ ruleset: "2014", canReplace: false })).toBe(false);
  });
});
