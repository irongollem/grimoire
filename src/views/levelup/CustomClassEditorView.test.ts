import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, enableAutoUnmount } from "@vue/test-utils";
import { ref } from "vue";
import { createPinia, setActivePinia } from "pinia";

enableAutoUnmount(afterEach);

const create = vi.fn().mockResolvedValue({});
const update = vi.fn().mockResolvedValue({});
const push = vi.fn();
const routeState: { name: string; params: Record<string, string>; query: Record<string, string> } = {
  name: "custom-class-edit", params: { id: "c1" }, query: { edit: "true" },
};
const record = ref<unknown>(undefined);

vi.mock("vue-router", async () => ({
  useRoute: () => routeState,
  useRouter: () => ({ push }),
  RouterLink: (await import("@/test/routerLinkStub")).RouterLinkStub,
}));
vi.mock("@/composables/rules/useCustomClasses", () => ({
  canEditClass: () => true,
  useClass: () => ({ data: record }),
  useCreateCustomClass: () => ({ mutateAsync: create }),
  useUpdateCustomClass: () => ({ mutateAsync: update }),
  useDeleteCustomClass: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/rules/useFeatures", () => ({ useAllFeatures: () => ({ data: ref([]) }) }));
vi.mock("@/composables/campaign/useCampaigns", () => ({ useDmCampaigns: () => ({ data: ref([]) }) }));
vi.mock("@/components/common/entity/EntityImageBlock.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/levelup/CustomClassFeaturesPerLevel.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/levelup/CustomClassSpellSlots.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/levelup/CustomClassProficienciesPanel.vue", () => ({ default: { template: "<div />" } }));

import CustomClassEditorView from "./CustomClassEditorView.vue";
import CustomClassProficienciesPanel from "@/components/levelup/CustomClassProficienciesPanel.vue";

function cls() {
  return {
    id: "c1", class_name: "Skinchanger", hit_die: 8, primary_ability: null, saving_throws: [],
    armor_proficiencies: [], weapon_proficiencies: [], skill_choice_count: 2, skill_choices: [], subclass_level: 3, features: {},
    spell_slots: null, spells_known: null, cantrips_known: null, slot_recovery: "long",
    caster_type: "none", prepared_ability: null, prepared_divisor: null, image_url: null,
    focal_point: null, source: null, campaign_id: null, ai_provenance: null,
  };
}

async function mountWith() {
  record.value = { kind: "custom", cls: cls() };
  const w = mount(CustomClassEditorView, {
    global: { stubs: { PageHeader: { template: "<div><slot /><slot name='actions' /></div>" }, CustomClassSheet: true } },
  });
  await flushPromises();
  return w;
}

describe("CustomClassEditorView skill rule", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    update.mockClear();
  });

  // Bug caught (#1309): the editor had no skill rule, so a homebrew class always gave "2 from any" whatever its maker meant.
  it("saves the skill count and list the panel sets", async () => {
    const w = await mountWith();
    const panel = w.getComponent(CustomClassProficienciesPanel);
    panel.vm.$emit("update:skillChoiceCount", 3);
    panel.vm.$emit("update:skillChoices", ["stealth", "arcana"]);
    await flushPromises();
    await (w.vm as unknown as { save: () => Promise<void> }).save();
    expect(update.mock.calls[0][0].update).toMatchObject({ skill_choice_count: 3, skill_choices: ["stealth", "arcana"] });
  });
});
