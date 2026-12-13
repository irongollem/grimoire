import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HeroHpReadout from "./HeroHpReadout.vue";
import type { PartyMember } from "@/types/party.types";

vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/composables/features/useGrantedClassFeatures", async (orig) => ({ ...(await orig<object>()), useCampaignGrants: () => ({ ready: { value: true }, grantedFor: () => [], settled: () => Promise.resolve() }) }));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => [], isReady: { value: true } }) }));

const hero = (over: Partial<PartyMember>) =>
  ({ id: "m1", name: "Mira", ruleset: "2014", conditions: [], class_choices: {}, origin_grants: { species: null, background: null }, level: 3, con: 10, current_hp: 8, max_hp: 8, temp_hp: 0, ...over }) as unknown as PartyMember;
const mountReadout = (member: PartyMember) => mount(HeroHpReadout, { props: { member, density: "compact" } });

describe("HeroHpReadout", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // app convention (matches the dashboard's party card): red at a quarter or below, amber to half, green above.
  it.each([
    [0, "text-destructive"],
    [2, "text-destructive"],
    [3, "text-ink-caution"],
    [4, "text-ink-caution"],
    [5, "text-ink-success"],
  ])("%i of 8 HP reads %s", (hp, cls) => {
    expect(mountReadout(hero({ current_hp: hp })).find("[data-hp]").classes()).toContain(cls);
  });

  it("shows the temporary pool only when there is one", () => {
    expect(mountReadout(hero({})).text()).not.toContain("tmp");
    expect(mountReadout(hero({ temp_hp: 4 })).text()).toContain("+4 tmp");
  });

  // Bug: the DM presses damage on a shaped druid and the number on screen is still the druid's own.
  it("reads the beast's pool while wild-shaped", () => {
    const form = { monster_id: "wolf", beast_name: "Wolf", beast_hp: 9, beast_max_hp: 11 };
    const text = mountReadout(hero({ wildshape_state: form as PartyMember["wildshape_state"] })).text();
    expect(text).toContain("9 / 11");
    expect(text).toContain("(Wolf)");
  });
});
