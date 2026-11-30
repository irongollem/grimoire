import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, shallowMount } from "@vue/test-utils";
import { computed, ref } from "vue";
import BackgroundDetail from "./BackgroundDetail.vue";
import type { Background } from "@/types/background.types";

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({ ruleset: ref("2024") }) }));

const mocks = vi.hoisted(() => ({ update: vi.fn().mockResolvedValue({}), create: vi.fn().mockResolvedValue({}) }));
// The background lists its feature by id; the row is read apart. Held still here so a test says what the read did.
const feature = vi.hoisted(() => ({ rows: new Map<string, unknown>(), pending: { value: false }, error: { value: false } }));
vi.mock("@/composables/rules/useBackgrounds", () => ({
  useCreateBackground: () => ({ mutateAsync: mocks.create }),
  useUpdateBackground: () => ({ mutateAsync: mocks.update }),
  useDeleteBackground: () => ({ mutateAsync: vi.fn() }),
  useBackgroundFeatures: () => ({
    rowsById: ref(feature.rows),
    featureOf: (b: { features: Record<string, string[]> }) => {
      const id = Object.values(b.features ?? {}).flat()[0];
      return id ? (feature.rows.get(id) ?? null) : null;
    },
    isPending: computed(() => feature.pending.value),
    isError: computed(() => feature.error.value),
  }),
}));

const stubs = {
  ImageUpload: true, AppButton: true, AppInput: true, TagInput: true, TagPickerInput: true,
  RichTextEditor: true, SpeciesTraitSection: true, OriginFeatPicker: true,
};

const background = {
  id: "00000000-0000-4000-8000-000000000001", user_id: "u1", name: "Hedge Witch", ruleset: "2024",
  features: { "1": ["row-1"] }, origin_feat: null, origin_feat_unresolved: null,
  description: null, skill_proficiencies: [], tool_proficiencies: [], languages: [], equipment: null,
  asi_ability_trio: null, suggested_characteristics: null, tags: [], source: null, image_url: null, focal_point: null,
} as unknown as Background;

type Vm = { save: () => Promise<void>; form: { feature: { name: string } | null }; saveError: string };
const mountDetail = () => shallowMount(BackgroundDetail, { props: { background }, global: { stubs } });

describe("BackgroundDetail feature save", () => {
  beforeEach(() => {
    mocks.update.mockClear();
    feature.rows = new Map([["row-1", { id: "row-1", name: "Shelter", description: "", mechanics: {} }]]);
    feature.pending.value = false;
    feature.error.value = false;
  });

  // Bug caught: a failed read of the feature row loaded as "no feature", and the save then deleted the row.
  it("does not save while the feature row failed to load", async () => {
    feature.rows = new Map();
    feature.error.value = true;
    const wrapper = mountDetail();
    await flushPromises();
    await (wrapper.vm as unknown as Vm).save();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("could not be read");
  });

  // Bug caught: clearing the name of the loaded feature saved as "no feature", which deleted its row mid-edit.
  it("refuses a feature with no name instead of deleting the row", async () => {
    const wrapper = mountDetail();
    await flushPromises();
    const vm = wrapper.vm as unknown as Vm;
    vm.form.feature!.name = "  ";
    await vm.save();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("Name the background feature");
  });

  it("saves the loaded feature back with its id", async () => {
    const wrapper = mountDetail();
    await flushPromises();
    await (wrapper.vm as unknown as Vm).save();
    expect(mocks.update.mock.calls[0]![0].update.feature).toMatchObject({ id: "row-1", name: "Shelter" });
  });
});
