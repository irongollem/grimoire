import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import EncounterPartyRoster from "./EncounterPartyRoster.vue";
import type { PartyMember } from "@/types/party.types";

const mocks = vi.hoisted(() => ({ classes: [] as unknown[] }));

// The real labels run over these class rows; only the cached read is replaced.
vi.mock("@/composables/useRowsByIds", async (orig) => ({
  ...(await orig<object>()),
  useRowsByIds: (await import("@/test/classRowsByIds")).classRowsByIds(() => mocks.classes as never[]),
}));
vi.mock("@/composables/party/useCharacterClasses", async (orig) => ({
  ...(await orig<object>()),
  useAllCampaignCharacterClasses: (await import("@/test/classRowsByIds")).campaignClassRows(() => mocks.classes as never[]),
}));
vi.mock("@/composables/rules/useSpecies", () => ({ useSpeciesNames: () => () => null }));

function member(over: Partial<PartyMember> & { id: string }): PartyMember {
  return { name: over.id, level: 1, species_id: null, ...over } as PartyMember;
}

function mountRoster(party: PartyMember[]) {
  return mount(EncounterPartyRoster, {
    props: {
      party,
      partyLoading: false,
      companions: [],
      partyMemberIds: [],
      companionIds: [],
      partyMemberFactions: {},
      factions: [],
    },
  });
}

describe("EncounterPartyRoster", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mocks.classes = [];
  });

  it("names every class of a multiclass member with the total level (#1284), not the primary alone", () => {
    mocks.classes = [
      { party_member_id: "multi", class_name: "Fighter", levels: 4, is_primary: true, sort_order: 0 },
      { party_member_id: "multi", class_name: "Wizard", levels: 3, is_primary: false, sort_order: 1 },
    ];
    const w = mountRoster([member({ id: "multi", level: 7 })]);
    expect(w.text()).toContain("Fighter 4 / Wizard 3 · Lv7");
  });

  it("shows no class for a member without class rows even when a stale class mirror is present", () => {
    const w = mountRoster([member({ id: "none", level: 5, ...({ class: "Paladin" } as object) })]);
    expect(w.text()).not.toContain("Paladin");
    expect(w.text()).toContain("Lv 5");
  });
});
