import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { reactive, ref } from "vue";
import type { CharacterCreationForm } from "@/composables/party/useCharacterCreationForm";
import CharacterCreateDoneStep from "./CharacterCreateDoneStep.vue";

vi.mock("@/composables/party/useHpMax", async () => { const kit = await import("@/test/hpMaxFake"); return kit.hpMaxFake({ features: [kit.TOUGHNESS], level: 1 }); });
vi.mock("@/composables/useLowArt", () => ({ useLowArt: () => ({ lowArt: ref(false) }) }));

function card(saved: Record<string, unknown>, typed: Record<string, unknown>) {
  const form = {
    f: reactive({ name: "Ayla", subrace: "", alignment: "", ...typed }),
    displayLevel: ref(1), saving: ref(false), startingEquipmentDeferred: ref(false),
    portraitUrl: ref(null), focalPoint: ref(null),
    savedMember: ref(saved), savedClassName: ref("Fighter"), savedClassLabel: ref("Fighter"),
    selectedSpecies: ref(null), selectedBg: ref(null),
    mod: (score: number) => Math.floor((score - 10) / 2),
    finish: vi.fn(), originFeatMessage: ref(null),
  } as unknown as CharacterCreationForm;
  return mount(CharacterCreateDoneStep, { props: { form }, global: { stubs: { FocalImage: true } } });
}

describe("the Done card shows the character as saved", () => {
  // Catches re-deriving from the form: the saved scores already hold the species bonus, and adding it again
  // showed 19 for a saved 17, with armor class and initiative built from the same inflated number.
  it("reads scores, armor class, initiative and speed from the saved member, not the form", () => {
    const wrapper = card(
      { str: 17, dex: 14, con: 10, int: 10, wis: 10, cha: 10, speed: 35, max_hp: 8, spell_slots: [] },
      { str: 15, dex: 12, speed: 30 },
    );
    const text = wrapper.text().replace(/\s+/g, " ");
    expect(text).toContain("STR17+3DEX14+2"); // the saved 17 and 14, not 15 plus a bonus again
    expect(text).toContain("ARMOR CLASS1210 + DEX"); // 10 + the saved DEX's +2
    expect(text).toContain("INITIATIVE+2DEX mod");
    expect(text).toContain("SPEED35 ft");
  });

  // Bug: the card showed the stored hit dice number as the maximum, one short of what the sheet said for a Hill Dwarf.
  it("shows the maximum the rules give, naming what adds to it", () => {
    const wrapper = card({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, speed: 30, max_hp: 8, current_hp: 8, spell_slots: [] }, {});
    expect(wrapper.text().replace(/\s+/g, " ")).toContain("MAX HP9hit die + CON, Dwarven Toughness");
  });
});
