import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ concentrationAfterDamage: vi.fn(), endConcentration: vi.fn() }) }));
vi.mock("@/composables/party/usePassiveScores", () => ({ useCampaignPassives: () => ({ passiveOf: () => 10 }) }));
vi.mock("@/composables/party/useMemberScores", async () => (await import("@/test/memberScoresFake")).memberScoresFake());
import { useLowArt } from "@/composables/useLowArt";
import PartyWidget from "./PartyWidget.vue";
import { useLookupUiStore } from "@/stores/ui/lookup";
import type { PartyMember } from "@/types/party.types";
import { jackByMode } from "@/test/jackOfAllTrades";

/** Just the fields PartyWidget actually reads — see the identical convention
 *  in `src/lib/dashboard/deathSaves.test.ts`. */
function partyMember(overrides: Partial<PartyMember> & { id: string }): PartyMember {
  return {
    name: overrides.id,
    ruleset: "2014",
    portrait_url: null,
    portrait_focal_point: null,
    current_hp: 10,
    max_hp: 10,
    wis: 10,
    proficiency_bonus: 2,
    skill_proficiencies: {},
    inspiration: false,
    conditions: [],
    curses: [],
    species_id: null,
    level: 1,
    ...overrides,
  } as PartyMember;
}

const mocks = vi.hoisted(() => ({
  cms: [] as Array<{ party_member_id: string; user_id: string }>,
  online: new Set<string>(),
  /** Mirrors what `useParty()` (a real TanStack useQuery result) hands back —
   *  undefined data is the disabled/in-flight case this bug was about. */
  partyData: undefined as PartyMember[] | undefined,
  partyIsError: false,
  refetch: vi.fn(),
  update: vi.fn(),
  classes: [] as unknown[],
}));

// These tests are about the card, not the awareness rule: it is off here. The composable, the buttons and the use-all control have their own tests.
vi.mock("@/composables/party/useHpMax", async () => (await import("@/test/hpMaxFake")).hpMaxFake());
vi.mock("@/composables/party/useAwarenessRolls", () => ({
  useAwarenessRolls: () => ({ enabled: false, rolls: undefined, isError: false }),
  useUseAwarenessRolls: () => ({ isPending: { value: false }, mutate: () => undefined }),
}));
vi.mock("@/composables/party/useParty", () => ({
  useUpdatePartyMember: () => ({ mutateAsync: mocks.update }),
  useEndActiveEffect: () => ({ mutateAsync: vi.fn(), isPending: { value: false } }),
  // Real refs, not plain `{ value }` objects: PartyWidget's template reads
  // `party`/`partyIsError` directly, relying on <script setup>'s automatic
  // ref-unwrapping — a non-ref mock renders truthy-object nonsense instead.
  useParty: () => ({
    data: ref(mocks.partyData),
    isError: ref(mocks.partyIsError),
    refetch: mocks.refetch,
  }),
}));
// The surface reads the active party; here it is the same fixture as useParty.
vi.mock("@/composables/party/useActiveParty", async () => ({
  useActiveParty: (await import("@/composables/party/useParty")).useParty,
}));
vi.mock("@/composables/rules/useSpecies", () => ({ useSpeciesNames: () => () => null }));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({ useMonstersByIds: () => ({ data: { value: new Map() } }) }));
vi.mock("@/composables/party/useArmorClass", () => ({
  useArmorClass: () => ({ acFor: () => 10, acBreakdownFor: () => ({ total: 10, parts: [{ label: "Base", value: 10 }], notes: [] }) }),
}));
// Jack of All Trades reads the campaign-wide class rows and what they grant; none of these tests is about it.
vi.mock("@/composables/party/useJackOfAllTrades", () => ({
  useCampaignJackOfAllTrades: () => ({ jackFor: () => jackByMode("none"), settled: () => Promise.resolve(), ready: { value: true } }),
}));
// The campaign's class rows, for the class labels.
vi.mock("@/composables/party/useCharacterClasses", async (orig) => ({
  ...(await orig<object>()),
  useAllCampaignCharacterClasses: (await import("@/test/classRowsByIds")).campaignClassRows(() => mocks.classes as never[]),
}));
// The real labels run over these class rows; only the cached read is replaced.
vi.mock("@/composables/useRowsByIds", async (orig) => ({
  ...(await orig<object>()),
  useRowsByIds: (await import("@/test/classRowsByIds")).classRowsByIds(() => mocks.classes as never[]),
}));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({ useCampaignMembers: () => ({ data: { value: mocks.cms } }) }));
vi.mock("@/composables/campaign/useCampaignPresence", () => ({ useCampaignPresence: () => ({ synced: { value: true }, isOnline: (u: string) => mocks.online.has(u) }) }));
const gates = vi.hoisted(() => ({ isDM: false, trackerEnabled: [] as Array<() => boolean>, rulesEnabled: [] as Array<() => boolean> }));
vi.mock("@/composables/dashboard/useTrackerState", () => ({
  useTrackerStates: (enabled: () => boolean) => gates.trackerEnabled.push(enabled),
}));
vi.mock("@/composables/rules/useRules", () => ({
  useRules: (enabled: () => boolean) => gates.rulesEnabled.push(enabled),
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ get isDM() { return gates.isDM; } }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: null }) }));

// AppButton renders a real RouterLink for every `to="..."` prop, which needs an
// injected router instance — stub it rather than standing up a router for a
// widget that never asserts on navigation.
const routerStub = { global: { stubs: { RouterLink: true } } };

describe("PartyWidget", () => {
  it("starts the tracker reads with the widget, for a DM only", () => {
    gates.trackerEnabled.length = 0;
    gates.rulesEnabled.length = 0;
    mount(PartyWidget, routerStub);
    expect(gates.trackerEnabled).toHaveLength(1);
    expect(gates.rulesEnabled).toHaveLength(1);
    gates.isDM = false;
    expect(gates.trackerEnabled[0]!()).toBe(false);
    expect(gates.rulesEnabled[0]!()).toBe(false);
    gates.isDM = true;
    expect(gates.trackerEnabled[0]!()).toBe(true);
    expect(gates.rulesEnabled[0]!()).toBe(true);
    gates.isDM = false;
  });

  // Bug caught: the Ruling control rendered for a player, or missing for the DM.
  it("shows the Ruling control to the DM only", () => {
    mocks.partyData = [partyMember({ id: "pm1" })];
    gates.isDM = false;
    expect(mount(PartyWidget, routerStub).find("[aria-label^='Ruling for']").exists()).toBe(false);
    gates.isDM = true;
    expect(mount(PartyWidget, routerStub).find("[aria-label^='Ruling for']").exists()).toBe(true);
    gates.isDM = false;
  });

  beforeEach(() => {
    setActivePinia(createPinia());
    gates.isDM = false;
    mocks.update.mockReset().mockResolvedValue(undefined);
    mocks.partyData = undefined;
    mocks.partyIsError = false;
    mocks.refetch.mockReset();
    mocks.cms = [];
    mocks.online = new Set();
    mocks.classes = [];
  });

  it("shows the loading state, not the empty state, while the query has no answer yet (disabled or in-flight)", () => {
    mocks.partyData = undefined;
    mocks.partyIsError = false;
    const wrapper = mount(PartyWidget, routerStub);
    expect(wrapper.text()).not.toContain("No party members yet.");
    expect(wrapper.text()).not.toContain("could not be loaded");
    expect(wrapper.findComponent({ name: "LoadingSpinner" }).exists()).toBe(true);
  });

  it("shows an error state with a working Retry control when the query fails", async () => {
    mocks.partyData = undefined;
    mocks.partyIsError = true;
    const wrapper = mount(PartyWidget, routerStub);
    expect(wrapper.text()).not.toContain("No party members yet.");
    expect(wrapper.text()).toContain("Party could not be loaded.");
    const retry = wrapper.findAll("button").find((b) => b.text() === "Retry");
    expect(retry).toBeTruthy();
    await retry!.trigger("click");
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
  });

  it("renders the empty state only once the query has actually succeeded with zero rows", () => {
    mocks.partyData = [];
    mocks.partyIsError = false;
    const wrapper = mount(PartyWidget, routerStub);
    expect(wrapper.text()).toContain("No party members yet.");
  });

  it("renders the party grid when the query succeeds with rows", () => {
    mocks.partyData = [partyMember({ id: "member-1", name: "Mira" })];
    mocks.partyIsError = false;
    const wrapper = mount(PartyWidget, {
      global: { stubs: { RouterLink: true, FocalImage: true, DmTrackerButtons: true } },
    });
    expect(wrapper.text()).not.toContain("No party members yet.");
    expect(wrapper.text()).toContain("Mira");
  });

  const mountParty = (members: PartyMember[]) => {
    mocks.partyData = members;
    return mount(PartyWidget, { global: { stubs: { RouterLink: true, FocalImage: true, DmTrackerButtons: true } } });
  };
  it("lists conditions alone, curses alone, and nothing when neither", () => {
    const cond = mountParty([partyMember({ id: "a", conditions: [{ name: "Poisoned" }] as PartyMember["conditions"], curses: [] })]);
    expect(cond.text()).toContain("Poisoned");
    const curse = mountParty([partyMember({ id: "b", conditions: [], curses: ["Ash"] })]);
    expect(curse.text()).toContain("Cursed: Ash");
    const none = mountParty([partyMember({ id: "c" })]);
    expect(none.text()).not.toContain("Cursed");
  });

  // Bug: the widget's damage writes hit points itself and skips the dying rules (#1437).
  it("damages a dying hero into a failed death save, not into lower hit points", async () => {
    gates.isDM = true;
    const w = mountParty([partyMember({ id: "m", name: "Mira", current_hp: 0, death_save_successes: 0, death_save_failures: 0, temp_hp: 0 })]);
    await w.find("input[type=number]").setValue(3);
    await w.find("[aria-label='Damage Mira']").trigger("click");
    await flushPromises();
    // PHB 2014 "Damage at 0 Hit Points": one death save failure.
    expect(mocks.update).toHaveBeenCalledWith({ id: "m", update: expect.objectContaining({ current_hp: 0, death_save_failures: 1 }) });
  });

  it("shows the beast's hit points while a hero is wild-shaped", () => {
    const form = { monster_id: "wolf", beast_name: "Wolf", beast_hp: 9, beast_max_hp: 11 } as PartyMember["wildshape_state"];
    const w = mountParty([partyMember({ id: "m", current_hp: 20, max_hp: 24, wildshape_state: form })]);
    expect(w.text()).toContain("9 / 11");
    expect(w.text()).not.toContain("20 / 24");
  });

  // Bug: tapping a name leaves the dashboard, or opens nothing.
  it.each(["name", "portrait"])("opens Look up on the hero from their %s", async (target) => {
    const w = mountParty([partyMember({ id: "a", name: "Ash" }), partyMember({ id: "m", name: "Mira" })]);
    const names = w.findAll("[data-testid='lookup-name']");
    const hit = target === "portrait" ? names.find((n) => n.attributes("aria-label") === "Look up Mira") : names.find((n) => n.text() === "Mira");
    expect(hit!.element.tagName).toBe("BUTTON");
    await hit!.trigger("click");
    expect(useLookupUiStore().open).toBe(true);
    expect(useLookupUiStore().subject).toEqual({ kind: "party_member", id: "m", name: "Mira" });
  });

  // Bug: a player is offered the DM's hit point and condition controls.
  it("gives the hit point and condition controls to the DM only", () => {
    const controls = () => {
      const w = mountParty([partyMember({ id: "m", name: "Mira", conditions: [{ name: "Poisoned" }] as PartyMember["conditions"] })]);
      return [w.find("[aria-label='Damage Mira']").exists(), w.find("[aria-haspopup='dialog']").exists()];
    };
    expect(controls()).toEqual([false, false]);
    gates.isDM = true;
    expect(controls()).toEqual([true, true]);
  });

  it("names every class of a multiclass member (#1284), and no class for one without rows, whatever a stale class mirror says", () => {
    mocks.classes = [
      { party_member_id: "multi", class_name: "Fighter", levels: 4, is_primary: true, sort_order: 0 },
      { party_member_id: "multi", class_name: "Wizard", levels: 3, is_primary: false, sort_order: 1 },
    ];
    const w = mountParty([
      partyMember({ id: "multi", name: "Mira", level: 7 }),
      partyMember({ id: "none", name: "Bram", ...({ class: "Paladin" } as object) }),
    ]);
    expect(w.text()).toContain("Fighter 4 / Wizard 3 \u00b7 Lvl 7");
    expect(w.text()).not.toContain("Paladin");
  });

  it("marks a member online only when their campaign seat's user is present", () => {
    mocks.cms = [{ party_member_id: "a", user_id: "u1" }, { party_member_id: "b", user_id: "u2" }];
    mocks.online = new Set(["u1"]);
    const w = mountParty([partyMember({ id: "a" }), partyMember({ id: "b" }), partyMember({ id: "c" })]);
    const dots = w.findAll("span.rounded-full").filter((d) => d.classes().some((c) => c.startsWith("bg-tone-success") || c.startsWith("bg-muted-foreground/30")));
    expect(dots.map((d) => d.classes().includes("bg-tone-success"))).toEqual([true, false, false]);
  });
});

// Bug: the dashboard party card still draws each hero's portrait in low art, and an
// empty avatar circle would hide the online dot with it.
describe("PartyWidget in low art", () => {
  afterEach(() => {
    useLowArt().setLowArt(false);
  });

  it("draws no portrait, keeps the name and the online dot", () => {
    useLowArt().setLowArt(true);
    mocks.partyData = [partyMember({ id: "m1", name: "Mira" })];
    const w = mount(PartyWidget, { global: { stubs: { RouterLink: true, FocalImage: true, DmTrackerButtons: true } } });
    expect(w.find("focal-image-stub").exists()).toBe(false);
    expect(w.text()).toContain("Mira");
    expect(w.find("[title='Offline']").exists()).toBe(true);
  });
});
