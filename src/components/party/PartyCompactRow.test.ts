import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PartyCompactRow from "./PartyCompactRow.vue";
import type { PartyMember } from "@/types/party.types";
import { jackByMode } from "@/test/jackOfAllTrades";

vi.mock("@/composables/party/useAwarenessRolls", () => ({
  useAwarenessRolls: () => ({ enabled: false, rolls: undefined }),
  useUseAwarenessRolls: () => ({ isPending: { value: false }, mutate: () => undefined }),
}));
vi.mock("@/composables/party/useJackOfAllTrades", () => ({ useCampaignJackOfAllTrades: () => ({ jackFor: () => jackByMode("none") }) }));
// Worn gear or a feature has raised the stored Wisdom of 10 to 16.
vi.mock("@/composables/party/useMemberScores", () => ({ useMemberScores: () => ({ scoresOf: () => ({ str: 10, dex: 10, con: 10, int: 10, wis: 16, cha: 10 }) }) }));
vi.mock("@/composables/party/useArmorClass", () => ({ useArmorClass: () => ({ acFor: () => 15, acBreakdownFor: () => ({ total: 15, parts: [{ label: "Base", value: 15 }], notes: [] }) }) }));

const hero = (over: Partial<PartyMember> = {}) =>
  ({ id: "m1", name: "Mira", ruleset: "2014", conditions: [], skill_proficiencies: {}, proficiency_bonus: 2, wis: 10, current_hp: 8, ...over }) as unknown as PartyMember;
const mountRow = (member: PartyMember) =>
  mount(PartyCompactRow, {
    props: { member },
    global: { stubs: { HeroHpReadout: true, HeroHpControls: true, PartyConditionsPanel: true, PartyDeathSaves: true, RouterLink: true } },
  });

describe("PartyCompactRow", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug: the row reads the stored scores, so it disagrees with the card and the sheet.
  it("works passive Perception from the scores in effect", () => {
    // PHB 2014 "Passive Checks": 10 + the Wisdom (Perception) modifier, +3 at 16.
    expect(mountRow(hero()).find("[data-passive-perception]").text()).toBe("13");
  });

  // Bug: a hero drops at the table and the compact view has nowhere to roll their death saves.
  it.each([
    [0, true],
    [1, false],
  ])("at %i HP shows death saves: %s", (current_hp, shown) => {
    expect(mountRow(hero({ current_hp })).find("party-death-saves-stub").exists()).toBe(shown);
  });

  // Bug: a shaped druid is attacked against their own Armor Class instead of the beast's.
  it("prints the beast's Armor Class while wild-shaped", () => {
    const form = { monster_id: "wolf", beast_name: "Wolf", beast_ac: "13" } as PartyMember["wildshape_state"];
    expect(mountRow(hero({ wildshape_state: form })).find("[data-ac]").text()).toBe("13");
    expect(mountRow(hero()).find("[data-ac]").text()).toBe("15");
  });
});
