import { mount } from "@vue/test-utils";
import { ref, shallowRef } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import PartyTracker from "./PartyTracker.vue";
import type { PartyMember } from "@/types/party.types";

/** Just the fields PartyTracker's own template/sort reads — see the identical
 *  convention in `src/lib/dashboard/deathSaves.test.ts`. */
function partyMember(overrides: Partial<PartyMember> & { id: string }): PartyMember {
  return {
    name: overrides.id,
    sort_order: 0,
    current_initiative: null,
    level: 1,
    species_id: null,
    ...overrides,
  } as PartyMember;
}

const mocks = vi.hoisted(() => ({
  /** Mirrors what `useParty()` (a real TanStack useQuery result) hands back —
   *  undefined data is the disabled/in-flight case this bug was about. */
  partyData: undefined as PartyMember[] | undefined,
  partyIsError: false,
  /** Set by a test that changes the roster after mounting. */
  roster: undefined as { value: PartyMember[] } | undefined,
  companions: [] as unknown[],
  classes: [] as unknown[],
  monsters: new Map<string, { name: string }>(),
  npcs: [] as unknown[],
  refetch: vi.fn(),
}));

// These tests are about the card, not the awareness rule: it is off here. The composable, the buttons and the use-all control have their own tests.
vi.mock("@/composables/party/useAwarenessRolls", () => ({
  useAwarenessRolls: () => ({ enabled: false, rolls: undefined, isError: false }),
  useUseAwarenessRolls: () => ({ isPending: { value: false }, mutate: () => undefined }),
}));
vi.mock("@/composables/party/useParty", () => ({
  // Real refs, not plain `{ value }` objects: PartyTracker's template reads
  // `party`/`isError` directly, relying on <script setup>'s automatic
  // ref-unwrapping — a non-ref mock renders truthy-object nonsense instead
  // (and fails the `PartyPacks :party="..."` array prop check).
  useParty: () => ({
    data: mocks.roster ?? ref(mocks.partyData),
    isError: ref(mocks.partyIsError),
    refetch: mocks.refetch,
  }),
}));
// The surface reads the active party; here it is the same fixture as useParty.
vi.mock("@/composables/party/useActiveParty", async () => ({
  useActiveParty: (await import("@/composables/party/useParty")).useParty,
}));
vi.mock("@/composables/locations/useLocations", () => ({ useAllLocations: () => ({ data: { value: [] } }) }));
vi.mock("@/composables/encounters/useCompanions", () => ({
  useCompanions: () => ({ data: { value: mocks.companions } }),
  useDeleteCompanion: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/party/useSpeaker", () => ({ useSpeaker: () => ({ caretakerNameOf: () => null }) }));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({ useCampaignMembers: () => ({ data: { value: [] } }) }));
vi.mock("@/composables/notes/usePlayerJournal", () => ({
  useDmAllSharedJournalEntries: () => ({ data: { value: [] } }),
}));
vi.mock("@/composables/rules/useSpecies", () => ({ useAllSpecies: () => ({ data: { value: [] } }), useSpeciesNames: () => () => null }));
// The real labels run over these class rows; only the cached read is replaced.
vi.mock("@/composables/useRowsByIds", async (orig) => ({
  ...(await orig<object>()),
  useRowsByIds: (await import("@/test/classRowsByIds")).classRowsByIds(() => mocks.classes as never[]),
}));
vi.mock("@/composables/party/useCharacterClasses", async (orig) => ({
  ...(await orig<object>()),
  useAllCampaignCharacterClasses: (await import("@/test/classRowsByIds")).campaignClassRows(() => mocks.classes as never[]),
}));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({ useMonstersByIds: () => ({ data: { value: mocks.monsters } }) }));
vi.mock("@/composables/npcs/useNpcs", () => ({ useNpcs: () => ({ data: { value: mocks.npcs } }) }));
vi.mock("@/composables/rules/useOptionalRules", () => ({ useIsRuleEnabled: () => ({ value: false }) }));
const groupDamage = vi.hoisted(() => vi.fn());
vi.mock("@/composables/party/usePartyGroupActions", () => ({
  usePartyGroupActions: () => ({ busy: { value: false }, damage: groupDamage, heal: vi.fn(), condition: vi.fn() }),
}));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));

const globalStubs = {
  RouterLink: true,
  PartyTrackerRow: true,
  PartyCompactRow: true,
  PartyBar: true,
  CompanionCard: true,
  CompanionForm: true,
  PartyPacks: true,
};

describe("PartyTracker", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mocks.partyData = undefined;
    mocks.partyIsError = false;
    mocks.companions = [];
    mocks.classes = [];
    mocks.monsters = new Map();
    mocks.npcs = [];
    mocks.refetch.mockReset();
  });

  it("shows a loading skeleton, not the empty state, while the query has no answer yet (disabled or in-flight)", () => {
    mocks.partyData = undefined;
    mocks.partyIsError = false;
    const wrapper = mount(PartyTracker, { global: { stubs: globalStubs } });
    expect(wrapper.text()).not.toContain("No heroes in your party");
    expect(wrapper.text()).not.toContain("could not be loaded");
    expect(wrapper.find("[role=status]").exists()).toBe(true);
  });

  it("shows an error state with a working Retry control when the query fails", async () => {
    mocks.partyData = undefined;
    mocks.partyIsError = true;
    const wrapper = mount(PartyTracker, { global: { stubs: globalStubs } });
    expect(wrapper.text()).not.toContain("No heroes in your party");
    expect(wrapper.text()).toContain("The party could not be loaded.");
    const retry = wrapper.findAll("button").find((b) => b.text() === "Retry");
    expect(retry).toBeTruthy();
    await retry!.trigger("click");
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
  });

  it("renders the empty state only once the query has actually succeeded with zero rows", () => {
    mocks.partyData = [];
    mocks.partyIsError = false;
    const wrapper = mount(PartyTracker, { global: { stubs: globalStubs } });
    expect(wrapper.text()).toContain("No heroes in your party");
  });

  it("renders the party cards when the query succeeds with rows", () => {
    mocks.partyData = [partyMember({ id: "member-1", name: "Mira" })];
    mocks.partyIsError = false;
    const wrapper = mount(PartyTracker, { global: { stubs: globalStubs } });
    expect(wrapper.text()).not.toContain("No heroes in your party");
    expect(wrapper.text()).not.toContain("could not be loaded");
    expect(wrapper.findComponent({ name: "PartyTrackerRow" }).exists()).toBe(true);
  });

  it("lists a companion whose owner left the active roster under the unassigned ones", () => {
    mocks.partyData = [partyMember({ id: "member-1", name: "Mira" })];
    mocks.companions = [
      { id: "c-owned", name: "Pip", owner_party_member_id: "member-1", source_monster_id: null },
      { id: "c-orphan", name: "Fang", owner_party_member_id: "fallen-1", source_monster_id: null },
    ];
    const wrapper = mount(PartyTracker, { global: { stubs: globalStubs } });
    const cards = wrapper.findAllComponents({ name: "CompanionCard" });
    expect(cards.map((c) => c.props("companion").id)).toEqual(["c-orphan"]);
  });

  const rows = (w: ReturnType<typeof mount>) => w.findAllComponents({ name: "PartyTrackerRow" });
  const order = (w: ReturnType<typeof mount>) => rows(w).map((r) => r.props("member").id);

  it("orders the party by initiative once everyone has rolled, otherwise by table order", () => {
    mocks.partyData = [
      partyMember({ id: "a", sort_order: 0, current_initiative: 8 }),
      partyMember({ id: "b", sort_order: 1, current_initiative: 17 }),
      partyMember({ id: "c", sort_order: 2, current_initiative: 12 }),
    ];
    expect(order(mount(PartyTracker, { global: { stubs: globalStubs } }))).toEqual(["b", "c", "a"]);
    mocks.partyData = [
      partyMember({ id: "a", sort_order: 2, current_initiative: 8 }),
      partyMember({ id: "b", sort_order: 0, current_initiative: 17 }),
      partyMember({ id: "c", sort_order: 1, current_initiative: null }),
    ];
    expect(order(mount(PartyTracker, { global: { stubs: globalStubs } }))).toEqual(["b", "c", "a"]);
  });

  it("a character with no class rows is classless at its own level; one class names it; several are joined with total level", () => {
    mocks.partyData = [
      partyMember({ id: "none", sort_order: 0, level: 4 }),
      partyMember({ id: "one", sort_order: 1, level: 3 }),
      partyMember({ id: "multi", sort_order: 2, level: 3 }),
    ];
    mocks.classes = [
      { party_member_id: "one", class_name: "Wizard", levels: 3, is_primary: true, sort_order: 0 },
      { party_member_id: "multi", class_name: "Fighter", levels: 2, is_primary: true, sort_order: 0 },
      { party_member_id: "multi", class_name: "Rogue", levels: 1, is_primary: false, sort_order: 1 },
    ];
    const w = mount(PartyTracker, { global: { stubs: globalStubs } });
    const info = Object.fromEntries(rows(w).map((r) => [r.props("member").id, [r.props("classLabel"), r.props("levelDisplay")]]));
    expect(info).toEqual({ none: ["", 4], one: ["Wizard", 3], multi: ["Fighter 2 / Rogue 1", 3] });
  });

  it("does not fall back to a stale party_members.class mirror for a character with no class rows (#1291)", () => {
    mocks.partyData = [partyMember({ id: "none", level: 4, ...({ class: "Fighter" } as object) })];
    const w = mount(PartyTracker, { global: { stubs: globalStubs } });
    expect(rows(w)[0]!.props("classLabel")).toBe("");
  });

  it("links a companion to the monster or NPC it was built from, and to nothing otherwise", () => {
    mocks.partyData = [partyMember({ id: "m" })];
    mocks.monsters = new Map([["mon-1", { name: "Wolf" }]]);
    mocks.npcs = [{ id: "npc-1", name: "Old Tom" }];
    mocks.companions = [
      { id: "c1", name: "A", owner_party_member_id: null, source_type: "monster", source_monster_id: "mon-1", source_npc_id: null },
      { id: "c2", name: "B", owner_party_member_id: null, source_type: "npc", source_monster_id: null, source_npc_id: "npc-1" },
      { id: "c3", name: "C", owner_party_member_id: null, source_type: "custom", source_monster_id: null, source_npc_id: null },
    ];
    const cards = mount(PartyTracker, { global: { stubs: globalStubs } }).findAllComponents({ name: "CompanionCard" });
    expect(cards.map((c) => [c.props("sourceName"), c.props("sourceLink")])).toEqual([
      ["Wolf", "/bestiary/mon-1"],
      ["Old Tom", "/npcs/npc-1"],
      ["", ""],
    ]);
  });

  it("gives each character only their own companions", () => {
    mocks.partyData = [partyMember({ id: "m1", sort_order: 0 }), partyMember({ id: "m2", sort_order: 1 })];
    mocks.companions = [
      { id: "c1", name: "A", owner_party_member_id: "m1", source_monster_id: null },
      { id: "c2", name: "B", owner_party_member_id: "m2", source_monster_id: null },
    ];
    const w = mount(PartyTracker, { global: { stubs: globalStubs } });
    expect(rows(w).map((r) => (r.props("companions") as { id: string }[]).map((c) => c.id))).toEqual([["c1"], ["c2"]]);
  });

  // Bug: the compact layout still draws the full cards, so a session opens on two heroes a screen (#1437).
  it("draws one compact row per hero, in table order, in the rows layout", () => {
    mocks.partyData = [partyMember({ id: "b", sort_order: 1 }), partyMember({ id: "a", sort_order: 0 })];
    const w = mount(PartyTracker, { props: { layout: "rows" }, global: { stubs: globalStubs } });
    expect(w.findAllComponents({ name: "PartyCompactRow" }).map((r) => r.props("member").id)).toEqual(["a", "b"]);
    expect(rows(w)).toHaveLength(0);
  });

  // Bug: the hero whose card asked for a companion is dropped on the way to the form (#1437).
  it("opens the companion form for the hero whose card asked, and for nobody from the unassigned list", async () => {
    mocks.partyData = [partyMember({ id: "m1", sort_order: 0 }), partyMember({ id: "m2", sort_order: 1 })];
    const w = mount(PartyTracker, { global: { stubs: globalStubs } });
    rows(w)[1]!.vm.$emit("open-companion-form", null, "m2");
    await w.vm.$nextTick();
    const form = () => w.findComponent({ name: "CompanionForm" });
    expect(form().props("defaultOwnerId")).toBe("m2");
    (w.vm as unknown as { openCompanionForm: (c: null) => void }).openCompanionForm(null);
    await w.vm.$nextTick();
    expect(form().props("defaultOwnerId")).toBeNull();
  });

  // Bug: a hero who left the roster stays picked and is damaged with the rest.
  it("drops a picked hero who leaves the roster from the group action", async () => {
    mocks.partyData = [partyMember({ id: "a", sort_order: 0 }), partyMember({ id: "b", sort_order: 1 })];
    const roster = shallowRef(mocks.partyData);
    mocks.roster = roster;
    const w = mount(PartyTracker, { global: { stubs: globalStubs } });
    await w.findAll("button").find((x) => x.text() === "Select")!.trigger("click");
    rows(w)[0]!.vm.$emit("toggle-select");
    rows(w)[1]!.vm.$emit("toggle-select");
    roster.value = [roster.value[1]!];
    await w.vm.$nextTick();
    const bar = w.findComponent({ name: "GroupActionBar" });
    bar.vm.$emit("damage", { amount: 4, savedIds: [] });
    // Back again (revived, returned): not still picked.
    roster.value = [partyMember({ id: "a", sort_order: 0 }), ...roster.value];
    await w.vm.$nextTick();
    bar.vm.$emit("damage", { amount: 4, savedIds: [] });
    const picked = (call: number) => groupDamage.mock.calls[call]![0].map((m: PartyMember) => m.id);
    expect([picked(0), picked(1)]).toEqual([["b"], ["b"]]);
    mocks.roster = undefined;
  });
});
