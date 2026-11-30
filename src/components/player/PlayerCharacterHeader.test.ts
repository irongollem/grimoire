// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import type { PartyMember } from "@/types/party.types";
import { testRolls } from "@/test/characterRolls";

const update = vi.hoisted(() => vi.fn());
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: update }) }));
vi.mock("@/composables/features/useSpeciesGrants", () => ({ useMemberSpeciesGrants: () => ({ features: ref([]) }) }));
vi.mock("@/composables/rules/useSpecies", () => ({ useAllSpecies: () => ({ data: ref([]) }) }));
vi.mock("@/composables/rules/useOptionalRules", () => ({ useIsRuleEnabled: () => ref(false) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2014") }) }));
vi.mock("@/composables/useLowArt", () => ({ useLowArt: () => ({ lowArt: ref(false) }) }));
vi.mock("@/composables/party/useJackOfAllTrades", () => ({ useJackOfAllTrades: () => ({ jack: ref({ mode: "none", features: [] }) }) }));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: ref([]) }) }));
vi.mock("@/composables/party/useClassHitDice", () => ({ useClassHitDice: () => ({ hitDieOf: () => null }) }));
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ endConcentration: vi.fn() }) }));
vi.mock("@/composables/party/useFormPortraits", () => ({ useFormPortraits: () => () => null }));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({ useMonstersByIds: () => ({ data: ref(new Map()) }) }));
vi.mock("@/composables/party/useLevelUp", () => ({ useLevelUp: () => ({}) }));
vi.mock("@/composables/party/useArmorClass", () => ({
  useMemberArmorClass: () => ({ ac: ref(10), breakdown: ref({ total: 10, parts: [], notes: [] }) }),
}));

import PlayerCharacterHeader from "./PlayerCharacterHeader.vue";

const member = {
  id: "m1", name: "Wren", campaign_id: null, ruleset: "2014", conditions: [], curses: [], level: 3, current_hp: 5, max_hp: 10, temp_hp: 0,
  str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 2, class_choices: {}, speed: 30, experience_points: 0,
} as unknown as PartyMember;

let wrapper: ReturnType<typeof mount> | null = null;
beforeEach(() => { setActivePinia(createPinia()); update.mockReset(); });
afterEach(() => { wrapper?.unmount(); wrapper = null; });

async function openPicker(m: PartyMember) {
  wrapper = mount(PlayerCharacterHeader, {
    props: { member: m, rolls: testRolls(m) },
    attachTo: document.body,
    global: { stubs: { RestButtons: true, PlayerHpControls: true, AcBreakdownPopover: true, SubclassVariantControl: true, MiniPortraitOverlay: true, FocalImage: true, PlayerConditions: true } },
  });
  await wrapper.find('button[aria-label="Condition"], button[title="Add condition"]').trigger("click");
  await flushPromises();
}

const chip = (label: string) => Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);

describe("PlayerCharacterHeader condition picker", () => {
  // Bug caught: Mage Armor missing from the sheet's picker, so a player could not put it on their character.
  it("offers Mage Armor under Spell effects, and putting it on writes the condition", async () => {
    await openPicker(member);
    expect(document.body.textContent).toContain("Spell effects");
    chip("Mage Armor")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flushPromises();
    expect(update).toHaveBeenCalledWith({ id: "m1", update: { conditions: [{ name: "Mage Armor" }] } });
  });

  // Bug caught: Mage Armor offered again while it is on (a second record of the same name).
  it("does not let Mage Armor be added twice", async () => {
    await openPicker({ ...member, conditions: [{ name: "Mage Armor" }] } as PartyMember);
    expect(chip("Mage Armor")?.hasAttribute("disabled")).toBe(true);
  });
});

describe("PlayerCharacterHeader defenses", () => {
  const mountWith = (m: PartyMember) =>
    mount(PlayerCharacterHeader, {
      props: { member: m, rolls: testRolls(m) },
      global: { stubs: { RestButtons: true, PlayerHpControls: true, AcBreakdownPopover: true, SubclassVariantControl: true, MiniPortraitOverlay: true, FocalImage: true, PlayerConditions: true } },
    });

  // Bug caught: the sheet said nothing of what the rules now count, so a player could not see why damage was halved.
  it("names what a condition on the character resists, and draws nothing for a character with no defenses", () => {
    wrapper = mountWith({ ...member, conditions: [{ name: "Petrified" }] } as PartyMember);
    expect(wrapper.find("[data-defenses]").text()).toContain("all damage");
    wrapper.unmount();
    wrapper = mountWith(member);
    expect(wrapper.find("[data-defenses]").exists()).toBe(false);
  });
});
