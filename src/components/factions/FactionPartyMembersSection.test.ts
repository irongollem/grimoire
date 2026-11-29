import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import FactionPartyMembersSection from "./FactionPartyMembersSection.vue";

const mocks = vi.hoisted(() => ({ classes: [] as unknown[], members: [] as unknown[] }));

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
vi.mock("@/composables/factions/useFactions", () => ({
  useFactionPartyMembers: () => ({ data: ref(mocks.members) }),
  useAddFactionPartyMember: () => ({ mutate: vi.fn() }),
  useUpdateFactionPartyMemberRole: () => ({ mutate: vi.fn() }),
  useUpdateFactionPartyMemberStatus: () => ({ mutate: vi.fn() }),
  useRemoveFactionPartyMember: () => ({ mutate: vi.fn() }),
  useUpdateFactionPartyMemberAudience: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([]) }) }));

function entry(id: string, status: string, level = 1, stale?: string) {
  return {
    id: `fpm-${id}`,
    party_member_id: id,
    status,
    role: null,
    party_member: { id, name: id, level, species_id: null, ...(stale ? { class: stale } : {}) },
  };
}

const stubs = { FactionMemberRow: { template: '<div><slot name="subtitle" /></div>' }, EntityCombobox: true, AppButton: true };

describe("FactionPartyMembersSection", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mocks.classes = [];
    mocks.members = [];
  });

  it("names every class of an active multiclass member (#1284)", () => {
    mocks.classes = [
      { party_member_id: "multi", class_name: "Fighter", levels: 4, is_primary: true, sort_order: 0 },
      { party_member_id: "multi", class_name: "Wizard", levels: 3, is_primary: false, sort_order: 1 },
    ];
    mocks.members = [entry("multi", "Active", 7)];
    const w = mount(FactionPartyMembersSection, { props: { factionId: "f" }, global: { stubs } });
    expect(w.text()).toContain("Fighter 4 / Wizard 3 · Lv7");
  });

  it("shows no class for active or former members without class rows, whatever a stale class mirror says", () => {
    mocks.members = [entry("a", "Active", 5, "Paladin"), entry("b", "Former", 2, "Bard")];
    const w = mount(FactionPartyMembersSection, { props: { factionId: "f" }, global: { stubs } });
    expect(w.text()).not.toContain("Paladin");
    expect(w.text()).not.toContain("Bard");
  });
});
