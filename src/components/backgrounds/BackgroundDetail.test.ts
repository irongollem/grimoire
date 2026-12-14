import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, shallowMount } from "@vue/test-utils";
import { computed, ref } from "vue";
import { parsePrice } from "@/lib/currency/currency";
import { DND5E_CURRENCY } from "@/systems/dnd5e/currency/dnd5eCurrency";
import BackgroundDetail from "./BackgroundDetail.vue";
import type { Background } from "@/types/background.types";

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ provideRuleset: vi.fn(), useRuleset: () => ({ ruleset: ref("2024") }) }));

vi.mock("@/composables/currency/useCurrency", () => ({
  useCurrency: () => ({ currency: ref(DND5E_CURRENCY), parsePrice: (entry: string) => parsePrice(entry, DND5E_CURRENCY) }),
}));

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

describe("BackgroundDetail save", () => {
  beforeEach(() => {
    mocks.update.mockClear();
    feature.rows = new Map([["row-1", { id: "row-1", name: "Shelter", description: "", mechanics: {} }]]);
    feature.pending.value = false;
    feature.error.value = false;
  });

  it("keeps the first grant intact when adding a coins-only choice and refuses an empty alternative", async () => {
    const a = { items: [{ library_item_id: "book", quantity: 2 }], coins: ["2 gp"] };
    const w = mount(BackgroundDetail, {
      props: { background: { ...background, equipment_grants: { a, b: null } } },
      global: { stubs: { ...stubs, AppButton: false, AppInput: false, LibraryGearPicker: true } },
    });
    await w.findAll("button").find((b) => b.text() === "Offer another choice")!.trigger("click");
    await w.vm.save();
    expect(mocks.update).not.toHaveBeenCalled();
    await w.findAll("input[aria-label=Gold]")[1].setValue("15");
    await w.vm.save();
    expect(mocks.update.mock.calls[0]![0].update.equipment_grants).toEqual({ a, b: { items: [], coins: ["15 gp"] } });
  });

  it("keeps unfamiliar coins when adjusting known ones and saves a removed alternative as null", async () => {
    const w = mount(BackgroundDetail, {
      props: { background: { ...background, equipment_grants: {
        a: { items: [], coins: ["12 crowns", "3 gp"] }, b: { items: [], coins: ["2 gp"] },
      } } },
      global: { stubs: { ...stubs, AppButton: false, AppInput: false, LibraryGearPicker: true } },
    });
    await w.get("input[aria-label=Gold]").setValue("5");
    await w.findAll("button").find((b) => b.text() === "Remove choice B")!.trigger("click");
    await w.vm.save();
    expect(mocks.update.mock.calls[0]![0].update.equipment_grants).toEqual({ a: { items: [], coins: ["5 gp", "12 crowns"] }, b: null });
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
