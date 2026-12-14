import { mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { ref, toValue } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PartyMemberForm from "./PartyMemberForm.vue";
import type { CharacterClass } from "@/types/multiclass.types";
import type { PartyMember } from "@/types/party.types";
import type { RulesetKey } from "@/types/ruleset.types";
import { jackByMode } from "@/test/jackOfAllTrades";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";
import type { WornGear } from "@/rules/armorClass";
import type { Item } from "@/types/item.types";
import type { ActiveEffect } from "@/types/party.types";

const rows = ref<CharacterClass[]>([]);
const speciesFeatures = ref<EngineFeature[]>([]);
const heldFeatures = ref<GrantedFeature[]>([]);
const wornGear = ref<WornGear[]>([]);
const update = vi.fn();
/** The species list as cached; empty unless a test fills it. */
const cachedSpecies = ref<{ id: string; name: string }[]>([]);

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
vi.mock("@/composables/rules/useSpecies", () => ({
  useCampaignSpecies: () => ({ data: cachedSpecies, all: cachedSpecies }),
}));
vi.mock("@/composables/party/useParty", () => ({
  useUpdatePartyMember: () => ({ mutateAsync: update }),
  useDeletePartyMember: () => ({ mutateAsync: vi.fn() }),
}));
// What the species the form has picked grants (its trait rows, read by id); none in these tests.
vi.mock("@/composables/features/useSpeciesGrants", () => ({
  // Reads the species during setup, as the real one does through useQuery's key (DUNGEON-GRIMOIRE-1D).
  useSpeciesGrants: (species: unknown) => {
    toValue(species);
    return { granted: ref([]), features: speciesFeatures, isPending: ref(false) };
  },
}));
// What the hero holds from its classes, feats and saved species.
vi.mock("@/composables/features/useCharacterFeatures", () => ({
  useCharacterFeatures: () => ({ granted: heldFeatures }),
}));
// What the hero wears (an item that unlocks the disguise counts, #911 wave 10); nothing unless a test dresses it.
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => wornGear.value }) }));
vi.mock("@/composables/party/usePassiveScores", () => ({ useMemberPassives: () => ({ passive: () => 10 }) }));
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
        PartyMemberAbilitiesTab: true,
      },
    },
  });
}

describe("PartyMemberForm class line", () => {
  beforeEach(() => { rows.value = []; update.mockReset(); });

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

describe("PartyMemberForm disguise (#911 wave 9)", () => {
  const disguise = { kind: "unlocks", system: "disguise" } as const;
  const engine = (id: string): EngineFeature => ({ feature: { id, name: id }, mechanics: { passive: [disguise] } });
  const held = (grant: GrantedFeature["grant"]): GrantedFeature => ({
    feature: { id: "f", name: "F" } as GrantedFeature["feature"], mechanics: { passive: [disguise] }, grant, scalingValue: null,
  });
  const canDisguise = () => mountForm(member("2024")).findComponent({ name: "PartyMemberIdentityTab" }).props("canDisguise");
  beforeEach(() => { rows.value = []; speciesFeatures.value = []; heldFeatures.value = []; wornGear.value = []; });

  // Bug caught: the Disguise section read a flag on the species, so a trait that unlocks it did nothing.
  it("is offered when the species the form picked has a trait that unlocks it", () => {
    speciesFeatures.value = [engine("loom")];
    expect(canDisguise()).toBe(true);
  });

  it("is offered for a class feature or a feat that unlocks it, and not otherwise", () => {
    expect(canDisguise()).toBe(false);
    heldFeatures.value = [held({ kind: "feat", via: "level", atLevel: 4 })];
    expect(canDisguise()).toBe(true);
  });

  // Bug caught: the saved species' trait still counted after the form changed the species to one without it.
  it("does not count the saved species' trait once the form has picked another species", () => {
    heldFeatures.value = [held({ kind: "species", speciesName: "Changeling", subraceName: null })];
    speciesFeatures.value = [];
    expect(canDisguise()).toBe(false);
  });

  // Bug caught: a character under Disguise Self, or wearing an attuned Hat of Disguise, offered no Disguise section on its form.
  it("is offered while a spell that unlocks it is on the character, and while an attuned hat is worn", () => {
    const lasting: ActiveEffect = { id: "e", label: "Disguise Self", spell_id: "s", by_member: null, ends: "short_rest", effects: [disguise] };
    expect(mountForm({ ...member("2024"), active_effects: [lasting] } as PartyMember).findComponent({ name: "PartyMemberIdentityTab" }).props("canDisguise")).toBe(true);
    const hat = { id: "hat", name: "Hat of Disguise", mechanics: { passive: [{ ...disguise, when: { attuned: true } }] } } as unknown as Item;
    wornGear.value = [{ slot: "head", attuned: false, item: hat, equipped: true, identified: true }];
    expect(canDisguise()).toBe(false);
    wornGear.value = [{ slot: "head", attuned: true, item: hat, equipped: true, identified: true }];
    expect(canDisguise()).toBe(true);
  });
});

describe("PartyMemberForm save (#946)", () => {
  beforeEach(() => { rows.value = []; update.mockReset(); });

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

  // spell_slots is derived by the database from the class rows; a write that names it is refused (PGRST204) and loses every other edit.
  it("never sends the spell slots, even for a caster whose form was edited", async () => {
    const slots = [{ level: 1, max: 2, used: 1, pool: "spellcasting" as const, recovery: "long" as const }];
    const base = { ...member("2024"), name: "Mira", proficiency_bonus: 2, spell_slots: slots } as PartyMember;
    const wrapper = mountForm(base);
    const vm = wrapper.vm as unknown as { form: { name: string }; save: () => Promise<void> };
    vm.form.name = "Mira the Bold";
    await vm.save();
    expect(update.mock.calls[0][0].update).not.toHaveProperty("spell_slots");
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

// DUNGEON-GRIMOIRE-1D (3 Dec 2026): the species grants were wired above the form draft, and their query key reads the
// picked species during setup, so with the species list already cached the form threw "Cannot access before
// initialization" and never opened. An empty list hid it, because `.find` then never reads the draft.
describe("PartyMemberForm with the species list cached (DUNGEON-GRIMOIRE-1D)", () => {
  beforeEach(() => { rows.value = []; cachedSpecies.value = []; });

  it("opens", () => {
    cachedSpecies.value = [{ id: "sp-1", name: "Dwarf" }];
    expect(() => mountForm(member("2024"))).not.toThrow();
  });
});
