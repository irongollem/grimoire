import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import OriginFeatPicker from "./OriginFeatPicker.vue";
import type { BackgroundOriginFeat } from "@/types/background.types";
import type { ClassFeature } from "@/types/feature.types";

const feat = (over: Partial<ClassFeature>): ClassFeature => ({
  id: "x", user_id: null, campaign_id: null, name: "Alert", description: null, kind: "feat", feat_category: "origin",
  prerequisites: null, repeatable: false, ability_increase: null, mechanics: {}, source: null, prerequisite: null, tags: [],
  open5e_import: false, created_at: "", updated_at: "", ruleset: "2024", ...over,
});

const feats = ref<ClassFeature[]>([
  feat({ id: "origin24", name: "Skilled" }),
  feat({ id: "general24", name: "Grappler", feat_category: "general" }),
  feat({ id: "origin14", name: "Alert", ruleset: "2014" }),
]);
vi.mock("@/composables/rules/useFeatures", () => ({ useAllFeats: () => ({ data: feats }) }));

const stubs = { EntityCombobox: true, AppInput: true };
function mountPicker(props: { modelValue: BackgroundOriginFeat | null; unresolved?: string | null }) {
  return mount(OriginFeatPicker, { props: { ruleset: "2024", ...props }, global: { stubs } });
}

describe("OriginFeatPicker", () => {
  // Bug caught: a picker over every feat row, offering a General feat or another edition's feat as an origin feat.
  it("offers only the origin feats of the background's edition", () => {
    const options = mountPicker({ modelValue: null }).findComponent({ name: "EntityCombobox" }).props("options") as ClassFeature[];
    expect(options.map((f) => f.id)).toEqual(["origin24"]);
  });

  it("picking a feat emits the reference by id, with no variant carried over from another feat", async () => {
    const wrapper = mountPicker({ modelValue: { feature_id: "old", variant: "Cleric" } });
    wrapper.findComponent({ name: "EntityCombobox" }).vm.$emit("update:modelValue", "origin24");
    expect(wrapper.emitted("update:modelValue")!.at(-1)).toEqual([{ feature_id: "origin24", variant: null }]);
    wrapper.findComponent({ name: "EntityCombobox" }).vm.$emit("update:modelValue", "");
    expect(wrapper.emitted("update:modelValue")!.at(-1)).toEqual([null]);
  });

  // Bug caught: a cleared grant the DM is never told about, so a background silently loses its origin feat.
  it("tells the DM which feat a cleared grant named, until a feat is picked", async () => {
    const wrapper = mountPicker({ modelValue: null, unresolved: "Magic Initiate (Cleric)" });
    expect(wrapper.get('[data-testid="origin-feat-unresolved"]').text()).toContain("Magic Initiate (Cleric)");
    await wrapper.setProps({ modelValue: { feature_id: "origin24", variant: null } });
    expect(wrapper.find('[data-testid="origin-feat-unresolved"]').exists()).toBe(false);
  });

  it("says nothing when no grant was ever cleared", () => {
    expect(mountPicker({ modelValue: null }).find('[data-testid="origin-feat-unresolved"]').exists()).toBe(false);
  });
});
