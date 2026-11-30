// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const h = vi.hoisted(() => ({ push: vi.fn(), create: vi.fn(), query: {} as Record<string, string> }));
vi.mock("vue-router", () => ({ useRoute: () => ({ query: h.query }), useRouter: () => ({ push: h.push }) }));
vi.mock("@/composables/rules/useFeatures", () => ({
  useCreateFeature: () => ({ mutateAsync: h.create }),
  useUpdateFeature: () => ({ mutateAsync: vi.fn() }),
  useDeleteFeature: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/campaign/useCampaigns", () => ({ useDmCampaigns: () => ({ data: ref([]) }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({ ruleset: ref("2024") }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));

import FeatureDetail from "./FeatureDetail.vue";
import { abandonNewFeature, deliverNewFeature, expectNewFeature, takeNewFeature } from "./featureHandoff";

/** The action bar, reduced to the three things this test does with it. */
const ActionBar = {
  props: ["title"],
  emits: ["update:title", "save", "cancel"],
  template: '<div><button class="name" @click="$emit(\'update:title\', \'Blessing\')" /><button class="save" @click="$emit(\'save\')" /><button class="cancel" @click="$emit(\'cancel\')" /></div>',
};

async function mountNew() {
  const w = mount(FeatureDetail, {
    props: { feature: null },
    global: { stubs: { EntityEditorActionBar: ActionBar, MechanicsEditor: true, RichTextEditor: true, TagInput: true, AppInput: true, AppSelect: true, FeatFields: true } },
  });
  await w.find(".name").trigger("click");
  return w;
}

beforeEach(() => {
  setActivePinia(createPinia());
  h.push.mockReset();
  h.create.mockReset().mockResolvedValue({ id: "made" });
  h.query = {};
  abandonNewFeature();
});

describe("FeatureDetail coming from a character's sheet", () => {
  // Bug caught: the new ability created and the person left on the Codex list, or sent back with no word of what was made.
  it("goes back to the page that asked, hands the ability it made to the waiting sheet, in the edition that page asked for", async () => {
    h.query = { returnTo: "/play/features", ruleset: "2014" };
    expectNewFeature("m1", "/play/features");
    const w = await mountNew();
    await w.find(".save").trigger("click");
    await flushPromises();
    expect(h.create).toHaveBeenCalledWith(expect.objectContaining({ ruleset: "2014" }));
    expect(h.push).toHaveBeenCalledWith("/play/features");
    expect(takeNewFeature("m1")).toBe("made");
  });

  // Bug caught: Cancel naming an ability (so the character is given one that was never made).
  it("goes back on Cancel with nothing made", async () => {
    h.query = { returnTo: "/play/features" };
    expectNewFeature("m1", "/play/features");
    const w = await mountNew();
    await w.find(".cancel").trigger("click");
    expect(h.push).toHaveBeenCalledWith("/play/features");
    expect(h.create).not.toHaveBeenCalled();
    deliverNewFeature("/play/features", "later");
    expect(takeNewFeature("m1")).toBeNull();
  });

  // Bug caught: a returnTo to another site followed after creating.
  it("ignores a return address that is not a path of this app", async () => {
    h.query = { returnTo: "//evil.example/x" };
    const w = await mountNew();
    await w.find(".save").trigger("click");
    await flushPromises();
    expect(h.push).toHaveBeenCalledWith("/codex/abilities");
  });

  // Bug caught: an editor opened from a link (no sheet waiting) handing what it makes to a character.
  it("hands nothing over when no sheet is waiting", async () => {
    h.query = { returnTo: "/play/features" };
    const w = await mountNew();
    await w.find(".save").trigger("click");
    await flushPromises();
    expect(takeNewFeature("m1")).toBeNull();
  });
});
