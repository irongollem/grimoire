import { describe, it, expect, beforeEach, vi } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { computed, reactive, ref } from "vue";
import NameCulturePicker from "@/components/names/NameCulturePicker.vue";
import SpeciesDetail from "./SpeciesDetail.vue";
import type { Species } from "@/types/species.types";

/**
 * #596: a brand-new species used to default to `campaign_id: null` ("every
 * campaign") no matter which campaign the DM was looking at — the hand-rolled
 * "Campaign-only" checkbox this component used to have only ever *added* a
 * scope, it never started with one. These tests cover the flipped default:
 * new species land in the active campaign, no active campaign is a genuine
 * global case, and editing an existing species never touches its stored scope.
 */

const activeCampaignId = ref<string | null>("campaign-1");

// `reactive()`, not a plain object with a getter: SpeciesDetail reads this
// store through Pinia's `storeToRefs`, which only picks up properties that
// are themselves refs/reactive (or `.effect`-bearing computeds) — a plain
// getter is invisible to it and silently comes back `undefined`. Wrapping the
// ref in `reactive()` reproduces the auto-unwrap a real Pinia store gives you.
vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => reactive({ activeCampaignId, activeCampaign: { name: "Test Campaign" } }),
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));

const mocks = vi.hoisted(() => ({
  create: vi.fn().mockResolvedValue({ id: "new-species" }),
  update: vi.fn().mockResolvedValue({ id: "existing-species" }),
}));
// A species lists its traits by id; the rows are read apart. Held still here, so a test says which rows exist and when they arrive.
const traits = vi.hoisted(() => ({ rows: new Map<string, unknown>(), pending: { value: false }, error: { value: false } }));
vi.mock("@/composables/features/useSpeciesGrants", () => ({
  useSpeciesTraits: () => ({
    rowsById: ref(traits.rows),
    rowsOf: (map: Record<string, string[]> | null | undefined) =>
      Object.values(map ?? {}).flat().flatMap((id) => (traits.rows.has(id) ? [traits.rows.get(id)] : [])),
    isPending: computed(() => traits.pending.value),
    isError: computed(() => traits.error.value),
  }),
}));
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({ ruleset: ref("2024") }) }));
vi.mock("@/composables/rules/useSpecies", () => ({
  useCreateSpecies: () => ({ mutateAsync: mocks.create }),
  useUpdateSpecies: () => ({ mutateAsync: mocks.update }),
  useDeleteSpecies: () => ({ mutate: vi.fn() }),
}));

const stubs = {
  EntityImageBlock: true,
  AppCheckbox: true,
  CampaignScopeField: true,
  TagInput: true,
  SpeciesTraitSection: true,
  AppButton: true,
  AppInput: true,
  AppSelect: true,
  RichTextEditor: true,
};

function mountDetail(species: Species | null = null) {
  return shallowMount(SpeciesDetail, { props: { species }, global: { stubs } });
}

describe("SpeciesDetail scope default", () => {
  beforeEach(() => {
    activeCampaignId.value = "campaign-1";
    traits.rows = new Map();
    traits.pending.value = false;
    traits.error.value = false;
    mocks.create.mockClear();
    mocks.update.mockClear();
  });

  it("creates a new species against the active campaign", async () => {
    const wrapper = mountDetail(null);
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ campaign_id: "campaign-1" }),
    );
  });

  it("creates a global species when there is no active campaign", async () => {
    activeCampaignId.value = null;
    const wrapper = mountDetail(null);
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ campaign_id: null }),
    );
  });

  it("leaves an existing global species' scope alone even with a campaign active", async () => {
    const existing = { id: "s1", campaign_id: null, name: "Owlfolk", speed: { walk: 30 } } as Species;
    const wrapper = mountDetail(existing);
    // The scope shown to the DM is the species' own stored value, not a
    // recomputed default — editing must never silently move existing content
    // into whichever campaign happens to be active.
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({ update: expect.objectContaining({ campaign_id: null }) }),
    );
  });

  it("never sends a notes column; the DM note lives on the page's DmNoteBox", async () => {
    const wrapper = mountDetail({ id: "s1", campaign_id: null, name: "Owlfolk", speed: { walk: 30 } } as Species);
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.update.mock.calls[0][0].update).not.toHaveProperty("notes");
  });

  it("starts a new species at walk 30", async () => {
    const wrapper = mountDetail(null);
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.create.mock.calls[0][0].speed).toEqual({ walk: 30 });
  });

  it("round-trips a subrace's size, speed and languages and omits empty ones", async () => {
    const wrapper = mountDetail({
      id: "s1",
      campaign_id: null,
      name: "Gnome",
      speed: { walk: 30 },
      subraces: [
        { name: "Deep", description: "", features: {}, size: "small", speed: { walk: 25, swim: 20 }, languages: ["Undercommon"] },
        { name: "Rock", description: "", features: {} },
      ],
    } as unknown as Species);
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    const subraces = mocks.update.mock.calls[0][0].update.subraces;
    expect(subraces[0]).toMatchObject({ size: "small", speed: { walk: 25, swim: 20 }, languages: ["Undercommon"] });
    expect(subraces[1]).not.toHaveProperty("size");
    expect(subraces[1]).not.toHaveProperty("speed");
    expect(subraces[1]).not.toHaveProperty("languages");
  });

  // Bug caught (#1288 in its new form): the editor held a trait as words only, so a save wrote back a row without the effect
  // that makes it Powerful Build, or as a new row (losing the old one's id), and the species stopped carrying double. And the level
  // each trait is listed at (#911 wave 10, so a trait's spells come at the level the homebrewer set): a save that flattened the
  // map to level 1 gave a level 3 spell to a level 1 character.
  it("saves each loaded trait row back with its id, its level and its effects, on the species and on a subrace", async () => {
    traits.rows = new Map([
      ["t1", { id: "t1", name: "Heft", description: "", mechanics: { passive: [{ kind: "size", purpose: "carry", steps: 1 }] } }],
      ["t2", { id: "t2", name: "Eyes", description: "", mechanics: {} }],
      ["t3", { id: "t3", name: "Big Heft", description: "", mechanics: { passive: [{ kind: "size", purpose: "carry", steps: 1 }] } }],
    ]);
    const wrapper = mountDetail({
      id: "s1",
      campaign_id: null,
      name: "Stoutfolk",
      speed: { walk: 30 },
      features: { "1": ["t1"], "3": ["t2"] },
      subraces: [{ name: "Big", description: "", features: { "5": ["t3"] } }],
    } as unknown as Species);
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    const update = mocks.update.mock.calls[0][0].update;
    expect(update.traits).toEqual([
      { id: "t1", level: 1, name: "Heft", description: "", mechanics: { passive: [{ kind: "size", purpose: "carry", steps: 1 }] } },
      { id: "t2", level: 3, name: "Eyes", description: "", mechanics: {} },
    ]);
    expect(update.subraces[0].traits).toEqual([
      { id: "t3", level: 5, name: "Big Heft", description: "", mechanics: { passive: [{ kind: "size", purpose: "carry", steps: 1 }] } },
    ]);
    expect(update.subraces[0]).not.toHaveProperty("features");
  });

  // Bug caught: saving before the trait rows arrived wrote an empty trait list over the species' traits.
  it("does not save an existing species until its trait rows have loaded", async () => {
    traits.pending.value = true;
    const wrapper = mountDetail({ id: "s1", campaign_id: null, name: "Slow", speed: { walk: 30 }, features: { "1": ["t1"] } } as unknown as Species);
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.update).not.toHaveBeenCalled();
    expect((wrapper.vm as unknown as { canSave: boolean }).canSave).toBe(false);
  });

  // Bug caught: drafts built from a failed or short trait read were marked loaded, and Save deleted every row the drafts lacked.
  it("does not save while the trait read failed or returned fewer rows than the species lists", async () => {
    traits.error.value = true;
    const failed = mountDetail({ id: "s1", campaign_id: null, name: "Down", speed: { walk: 30 }, features: { "1": ["t1"] } } as unknown as Species);
    await (failed.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.update).not.toHaveBeenCalled();
    expect((failed.vm as unknown as { canSave: boolean }).canSave).toBe(false);

    traits.error.value = false;
    traits.rows = new Map([["t1", { id: "t1", name: "Only", description: "", mechanics: {} }]]);
    const short = mountDetail({ id: "s2", campaign_id: null, name: "Short", speed: { walk: 30 }, features: { "1": ["t1", "t2"] } } as unknown as Species);
    await (short.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.update).not.toHaveBeenCalled();
    expect((short.vm as unknown as { canSave: boolean }).canSave).toBe(false);
  });

  // Bug caught: a half-filled effect saved as whatever the parser could read, so a DM who meant a darkvision range saved a
  // trait with no effect and no word about it. (The editor's own draft is what can be incomplete: rows load parsed.)
  it("refuses to save a trait whose effect was left half filled in, and says what is wrong", async () => {
    traits.rows = new Map([["t1", { id: "t1", name: "Odd", description: "", mechanics: {} }]]);
    const wrapper = mountDetail({ id: "s1", campaign_id: null, name: "Odd", speed: { walk: 30 }, features: { "1": ["t1"] } } as unknown as Species);
    const vm = wrapper.vm as unknown as { save: () => Promise<void>; form: { traits: { mechanics: unknown }[] } };
    vm.form.traits[0]!.mechanics = { passive: [{ kind: "sense" }] };
    await vm.save();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(wrapper.text()).toMatch(/incomplete|fill in|invalid|sense/i);
  });

  it("blocks the save and says why when nothing gives a walking speed", async () => {
    const wrapper = mountDetail({
      id: "s1",
      campaign_id: null,
      name: "Wisp",
      speed: { fly: 30 },
      subraces: [
        { name: "A", description: "", features: {}, speed: { walk: 25 } },
        { name: "B", description: "", features: {} },
      ],
    } as unknown as Species);
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("Give the species a walking speed, or one on every subrace.");
    expect((wrapper.vm as unknown as { canSave: boolean }).canSave).toBe(false);
  });

  it("allows a species with no walk of its own when every subrace walks", async () => {
    const wrapper = mountDetail({
      id: "s1",
      campaign_id: null,
      name: "Heritage",
      speed: null,
      subraces: [
        { name: "A", description: "", features: {}, speed: { walk: 25 } },
        { name: "B", description: "", features: {}, speed: { walk: 30 } },
      ],
    } as unknown as Species);
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.update).toHaveBeenCalled();
  });

  describe("what is saved", () => {
    type Vm = { save: () => Promise<void>; form: Record<string, unknown> };
    const base = { id: "s1", campaign_id: null, name: "Owlfolk", speed: { walk: 30 } } as unknown as Species;
    const saved = async (species: Species, edit: (form: Vm["form"]) => void = () => undefined) => {
      mocks.update.mockClear();
      const wrapper = mountDetail(species);
      const vm = wrapper.vm as unknown as Vm;
      edit(vm.form);
      await vm.save();
      return mocks.update.mock.calls[0][0].update;
    };

    // Bug caught: the Names pick shown but never written, or Automatic saved as an empty string the column refuses.
    it("saves the culture picked under Names, and null for Automatic", async () => {
      const pick = async (species: Species | null, value: string | null) => {
        mocks.update.mockClear();
        mocks.create.mockClear();
        const wrapper = mountDetail(species);
        const picker = wrapper.findComponent(NameCulturePicker);
        expect(picker.props("nullLabel")).toBe("Automatic (by species, biome and era)");
        picker.vm.$emit("update:modelValue", value);
        await (wrapper.vm as unknown as Vm).save();
        return (species ? mocks.update.mock.calls[0][0].update : mocks.create.mock.calls[0][0]) as { name_culture_id?: string | null };
      };
      expect((await pick(base, "grimoire_names_coastal")).name_culture_id).toBe("grimoire_names_coastal");
      expect((await pick({ ...base, name_culture_id: "grimoire_names_coastal" } as Species, null)).name_culture_id).toBeNull();
      expect((await pick(null, null)).name_culture_id).toBeNull();
    });

    it("opens imported ability score increases through asiToString", () => {
      const open = (asi: unknown) =>
        (mountDetail({ ...base, ability_score_increases: asi } as unknown as Species).vm as unknown as Vm).form.asiDescription;
      expect(open({ dex: 2, int: 1 })).toBe("+2 DEX, +1 INT");
    });

    it("trims the name and the source, and stores blanks as null", async () => {
      const update = await saved(base, (f) => {
        f.name = "  Owlfolk  ";
        f.source = "   ";
        f.avg_height = " ";
        f.avg_weight = "";
        f.image_url = "";
        f.size = "";
      });
      expect(update).toMatchObject({ name: "Owlfolk", source: null, avg_height: null, avg_weight: null, image_url: null, size: null });
    });

    it("keeps an ability score text it cannot read as a description, and drops a blank one", async () => {
      expect((await saved(base, (f) => { f.asiDescription = "   "; })).ability_score_increases).toBeNull();
      expect((await saved(base, (f) => { f.asiDescription = "A knack for owls"; })).ability_score_increases).toEqual({ description: "A knack for owls" });
    });

    it("leaves the AI mark alone when only tags change, and marks the entry edited when its content does", async () => {
      const ai = { ...base, ai_provenance: { model: "gpt", edited: false }, tags: [], features: {}, languages: [], subraces: null, description: null, size: null, ability_score_increases: null } as unknown as Species;
      expect((await saved(ai, (f) => { f.tags = ["owls"]; })).ai_provenance).toEqual({ model: "gpt", edited: false });
      expect((await saved(ai, (f) => { f.name = "Owlkin"; })).ai_provenance).toEqual({ model: "gpt", edited: true });
      expect((await saved(ai, (f) => { f.languages = ["Elvish"]; })).ai_provenance).toEqual({ model: "gpt", edited: true });
    });
  });
});
