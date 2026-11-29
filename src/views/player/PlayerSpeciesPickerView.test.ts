import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerSpeciesPickerView from "./PlayerSpeciesPickerView.vue";

const picker = vi.hoisted(() => ({ isOther: false }));
const writes = vi.hoisted(() => ({ update: vi.fn(), removeSpeciesSpellGrants: vi.fn(), applySpeciesSpellGrants: vi.fn() }));
const classes = vi.hoisted(() => ({ loaded: true }));

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: writes.update }) }));
vi.mock("@/composables/party/useCharacterSpells", () => ({
  applySpeciesSpellGrants: writes.applySpeciesSpellGrants,
  removeSpeciesSpellGrants: writes.removeSpeciesSpellGrants,
}));
vi.mock("@/composables/party/useCharacterClasses", () => ({
  useCharacterClasses: () => ({ data: ref(classes.loaded ? [] : undefined) }),
}));
vi.mock("@/composables/rules/useRuleset", () => ({ provideCharacterRuleset: vi.fn() }));
vi.mock("@/composables/rules/useSpecies", () => ({ useAllSpecies: () => ({ data: ref([]) }) }));
vi.mock("@/composables/party/usePickerCharacter", () => ({
  usePickerCharacter: () => ({
    member: ref({ id: "pm2", name: "Thorin", species_id: "dwarf", languages: [] }),
    notFound: ref(false),
    isOtherCharacter: ref(picker.isOther),
    afterChangeRoute: () => "/play/character",
  }),
}));

beforeEach(() => {
  setActivePinia(createPinia());
  picker.isOther = false;
  classes.loaded = true;
  vi.clearAllMocks();
});

describe("PlayerSpeciesPickerView", () => {
  // The top bar names the active character, so a pick for another one
  // (`?memberId=`) is the only time the page must say whose sheet changes.
  it("names the character only when choosing for one that is not the active character", () => {
    expect(shallowMount(PlayerSpeciesPickerView).text()).not.toContain("Thorin");

    picker.isOther = true;
    expect(shallowMount(PlayerSpeciesPickerView).text()).toContain("Choosing for Thorin");
  });

  // #1291 wave 2: the grant level comes from the class rows. Read after the old species' spells were removed, a
  // throw while they were still loading left the character with no species spells at all.
  it("changes nothing when confirmed before the character's classes have loaded", async () => {
    classes.loaded = false;
    const vm = shallowMount(PlayerSpeciesPickerView).vm as unknown as {
      pendingSpecies: unknown;
      confirm: () => Promise<void>;
    };
    vm.pendingSpecies = { id: "elf", name: "Elf", subraces: [], languages: [], granted_spells: [] };
    await expect(vm.confirm()).rejects.toThrow(/classes have not loaded/);
    expect(writes.removeSpeciesSpellGrants).not.toHaveBeenCalled();
    expect(writes.update).not.toHaveBeenCalled();
  });
});
