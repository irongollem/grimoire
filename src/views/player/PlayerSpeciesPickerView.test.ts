import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerSpeciesPickerView from "./PlayerSpeciesPickerView.vue";

const picker = vi.hoisted(() => ({ isOther: false }));
const writes = vi.hoisted(() => ({ update: vi.fn(), invalidate: vi.fn() }));

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: writes.update }) }));
vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ invalidateQueries: writes.invalidate }) }));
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

  // The database hands the new species' spells over when the species is saved (a trigger on party_members), so the
  // client writes none; it must read the spell lists again or the sheet shows the old species' spells.
  it("reads the character's spells again after the species changes", async () => {
    const vm = shallowMount(PlayerSpeciesPickerView).vm as unknown as {
      pendingSpecies: unknown;
      confirm: () => Promise<void>;
    };
    vm.pendingSpecies = { id: "elf", name: "Elf", subraces: [], languages: [] };
    await vm.confirm();
    expect(writes.update).toHaveBeenCalledOnce();
    expect(writes.invalidate).toHaveBeenCalledWith({ queryKey: ["characterSpells", "pm2"] });
    expect(writes.invalidate).toHaveBeenCalledWith({ queryKey: ["characterSpellsDetails", "pm2"] });
  });
});
