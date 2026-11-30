import { mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PartyMemberForm from "./PartyMemberForm.vue";
import type { CharacterClass } from "@/types/multiclass.types";
import type { PartyMember } from "@/types/party.types";
import type { RulesetKey } from "@/types/ruleset.types";
import { jackByMode } from "@/test/jackOfAllTrades";

const rows = ref<CharacterClass[]>([]);
const systemDefs = ref<unknown[] | undefined>([]);
const subclassDefs = ref<unknown[] | undefined>([]);
const update = vi.fn();

// The AI table is released to chosen accounts only; these tests are not about it, so it is closed here.
vi.mock("@/composables/campaign/useTableAccess", async () => {
  const { ref } = await import("vue");
  return { useTableAccess: () => ({ open: ref(false), granted: ref(false) }) };
});
vi.mock("@/composables/memorials/useMemorials", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/memorials/useMemorials")>()),
  useCampaignMemorials: () => ({ data: { value: [] } }),
}));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: rows }) }));
vi.mock("@/composables/party/useJackOfAllTrades", () => ({
  useJackOfAllTrades: () => ({ jack: { value: jackByMode("none") }, settledJack: () => Promise.resolve(jackByMode("none")) }),
}));
vi.mock("@/composables/rules/useCustomClasses", () => ({
  useCampaignSystemClasses: () => ({ data: ref([]), all: systemDefs }),
  useCampaignCustomClasses: () => ({ data: ref([]), all: ref([]) }),
}));
vi.mock("@/composables/rules/useCustomSubclasses", () => ({ useAllCustomSubclasses: () => ({ data: subclassDefs }) }));
vi.mock("@/composables/rules/useSpecies", () => ({
  useCampaignSpecies: () => ({ data: ref([]), all: ref([]) }),
}));
vi.mock("@/composables/party/useParty", () => ({
  useUpdatePartyMember: () => ({ mutateAsync: update }),
  useDeletePartyMember: () => ({ mutateAsync: vi.fn() }),
}));
// What the species the form has picked grants (its trait rows, read by id); none in these tests.
vi.mock("@/composables/features/useSpeciesGrants", () => ({
  useSpeciesGrants: () => ({ granted: ref([]), features: ref([]), isPending: ref(false) }),
}));
vi.mock("@/composables/party/useCharacterPool", () => ({ useDetachCharacter: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/composables/party/useArmorClass", () => ({
  useArmorClass: () => ({ acBreakdownFor: () => ({ total: 10, parts: [{ label: "Base", value: 10 }], notes: [] }) }),
}));vi.mock("@/composables/campaign/useCampaignMembers", () => ({
  useCampaignMembers: () => ({ data: ref([]) }),
  useUpdateCampaignMember: () => ({ mutateAsync: vi.fn() }),
}));

function row(name: string, levels: number, primary: boolean): CharacterClass {
  return {
    id: name, party_member_id: "m1", class_name: name, class_definition_id: `def-${name}`,
    class_definition_kind: "system", subclass_name: null, subclass_definition_id: null, subclass_variant: null, levels,
    is_primary: primary, hit_dice_used: 0, sort_order: primary ? 0 : 1, created_at: "", updated_at: "",
    class_feature_map: null, subclass_feature_map: null,
  };
}

function member(ruleset: RulesetKey): PartyMember {
  return {
    id: "m1", name: "Mira", ruleset, campaign_id: null, level: 2,
    skill_proficiencies: {}, saving_throw_proficiencies: [], tool_proficiencies: [], languages: [],
    spell_slots: [],
  } as unknown as PartyMember;
}

function mountForm(m: PartyMember) {
  return mount(PartyMemberForm, {
    props: { member: m },
    global: {
      plugins: [createPinia()],
      stubs: {
        PartyMemberIdentityTab: true,
        PartyMemberProficienciesTab: true,
        PartyMemberPersonaTab: true,
        TabBar: { template: "<div />" },
        AppButton: true,
        PartyMemberAbilitiesTab: { name: "PartyMemberAbilitiesTab", props: ["spellSlotMaxes"], template: "<div />" },
      },
    },
  });
}

async function slotsAfterReset(m: PartyMember): Promise<number[]> {
  const wrapper = mountForm(m);
  (wrapper.vm as unknown as { activeTab: string }).activeTab = "stats";
  await wrapper.vm.$nextTick();
  const tab = wrapper.findComponent({ name: "PartyMemberAbilitiesTab" });
  tab.vm.$emit("reset-slots");
  await wrapper.vm.$nextTick();
  return tab.props("spellSlotMaxes");
}

describe("PartyMemberForm default spell slots", () => {
  beforeEach(() => { rows.value = []; systemDefs.value = []; subclassDefs.value = []; update.mockReset(); });

  // Paladin 1 / Cleric 1: the 2024 multiclass rules round the half-caster up, so
  // the combined caster level is 2 (three first-level slots); 2014 rounds it down.
  it("derive from the character's own edition", async () => {
    rows.value = [row("Paladin", 1, true), row("Cleric", 1, false)];
    expect((await slotsAfterReset(member("2024")))[0]).toBe(3);
    expect((await slotsAfterReset(member("2014")))[0]).toBe(2);
  });

  it("give a classless character none", async () => {
    const slots = await slotsAfterReset(member("2024"));
    expect(slots.every((v) => v === 0)).toBe(true);
  });
});

describe("PartyMemberForm class line", () => {
  beforeEach(() => { rows.value = []; systemDefs.value = []; subclassDefs.value = []; update.mockReset(); });

  // #1284: the line read the primary class only; a Paladin 1 / Cleric 1 must show both.
  it("shows every class of a multiclass character, and none for a classless one", async () => {
    rows.value = [row("Paladin", 1, true), row("Cleric", 1, false)];
    const wrapper = mountForm(member("2024"));
    expect(wrapper.findComponent({ name: "PartyMemberIdentityTab" }).props("multiclassLabel")).toBe("Paladin 1 / Cleric 1");
    rows.value = [];
    await wrapper.vm.$nextTick();
    expect(wrapper.findComponent({ name: "PartyMemberIdentityTab" }).props("multiclassLabel")).toBe("");
  });
});

describe("PartyMemberForm slots wait for the subclass definitions", () => {
  const fighter = { id: "def-Fighter", caster_type: "none", spell_slots: null };
  const knight = {
    id: "sub-ek",
    spellcasting: {
      ability: "int", list: "Wizard", caster_type: "known",
      spell_slots: Array.from({ length: 20 }, (_, i) => (i >= 2 ? [2] : [])),
      spells_known: Array.from({ length: 20 }, () => 0), cantrips_known: Array.from({ length: 20 }, () => 0),
    },
  };

  beforeEach(() => {
    update.mockReset();
    systemDefs.value = [fighter];
    rows.value = [{ ...row("Fighter", 3, true), subclass_definition_id: "sub-ek" }];
  });

  it("does not seed non-caster slots, or save, before the subclass loads, then seeds the third-caster slots", async () => {
    subclassDefs.value = undefined;
    const wrapper = mountForm(member("2014"));
    const vm = wrapper.vm as unknown as { spellSlotMaxes: number[]; save: () => Promise<void> };
    expect(vm.spellSlotMaxes.every((v) => v === 0)).toBe(true);
    await vm.save();
    expect(update).not.toHaveBeenCalled();

    subclassDefs.value = [knight];
    await wrapper.vm.$nextTick();
    await wrapper.vm.$nextTick();
    expect(vm.spellSlotMaxes[0]).toBe(2);
    subclassDefs.value = [];
    systemDefs.value = [];
  });
});

describe("PartyMemberForm save (#946)", () => {
  beforeEach(() => { rows.value = []; systemDefs.value = []; subclassDefs.value = []; update.mockReset(); });

  it("sends only the fields the user touched, not ones the server moved meanwhile", async () => {
    const base = { ...member("2024"), name: "Mira", current_hp: 20, max_hp: 20, proficiency_bonus: 2 } as PartyMember;
    const wrapper = mountForm(base);
    const vm = wrapper.vm as unknown as { form: { name: string }; save: () => Promise<void> };
    vm.form.name = "Mira the Bold";
    // A live session spent HP elsewhere after this form opened.
    await wrapper.setProps({ member: { ...base, current_hp: 7 } });
    await vm.save();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0].update).toEqual({ name: "Mira the Bold" });
  });

  it("skips the request when nothing changed", async () => {
    const base = { ...member("2024"), name: "Mira", proficiency_bonus: 2 } as PartyMember;
    const wrapper = mountForm(base);
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(update).not.toHaveBeenCalled();
  });

  it("saves the name without surrounding whitespace", async () => {
    const base = { ...member("2024"), name: "Mira", proficiency_bonus: 2 } as PartyMember;
    const wrapper = mountForm(base);
    const vm = wrapper.vm as unknown as { form: { name: string }; save: () => Promise<void> };
    vm.form.name = "  Mira the Bold  ";
    await vm.save();
    expect(update.mock.calls[0][0].update.name).toBe("Mira the Bold");
  });

  it("saves a cleared optional text field as null, not an empty string", async () => {
    const base = { ...member("2024"), name: "Mira", proficiency_bonus: 2, player_name: "Jo", notes: "x" } as PartyMember;
    const wrapper = mountForm(base);
    const vm = wrapper.vm as unknown as { form: { player_name: string; notes: string }; save: () => Promise<void> };
    vm.form.player_name = "";
    vm.form.notes = "";
    await vm.save();
    expect(update.mock.calls[0][0].update).toMatchObject({ player_name: null, notes: null });
  });
});
