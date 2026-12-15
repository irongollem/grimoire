// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, effectScope, h, nextTick, watch } from "vue";
import type { RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";

const usage = vi.hoisted(() => ({ count: vi.fn() }));
vi.mock("@/lib/usage/usageBuffer", () => ({ count: usage.count }));
const mocks = vi.hoisted(() => ({
  store: undefined as unknown as {
    sortedCombatants: unknown[];
    activeIndex: number;
    adjustHp: ReturnType<typeof vi.fn>;
    applyCondition: ReturnType<typeof vi.fn>;
    setConditions: ReturnType<typeof vi.fn>;
    endConcentration: ReturnType<typeof vi.fn>;
  },
  party: [] as unknown[],
  updateMember: vi.fn<(u: unknown) => Promise<void>>(async () => {}),
  promptRoll: vi.fn<(r: unknown) => Promise<null>>(async () => null),
}));

vi.mock("@/stores/encounterRun", async () => {
  const { reactive } = await import("vue");
  mocks.store = reactive({
    sortedCombatants: [] as unknown[],
    activeIndex: 0,
    adjustHp: vi.fn(() => null),
    applyCondition: vi.fn(),
    setConditions: vi.fn(),
    endConcentration: vi.fn(),
  });
  return { useEncounterRunStore: () => mocks.store };
});
vi.mock("@/composables/party/useParty", () => ({
  useParty: () => ({ data: { value: mocks.party } }),
  useUpdatePartyMember: () => ({ mutateAsync: mocks.updateMember }),
}));
// The real concentration rules run; only what they reach out to is faked.
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));
vi.mock("@/composables/party/useSpeaker", () => ({ useSeatedSpeaker: () => ({ speakerName: () => "DM" }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendFlavorMessage: async () => {} }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: mocks.promptRoll }) }));
vi.mock("@/composables/party/useRollsAtTheRoll", () => ({
  useRollsAtTheRoll: () => async (_m: unknown, roll: (r: unknown) => unknown) =>
    roll({ args: () => ({}), save: () => ({}), saveEntry: () => ({ bonus: 0 }) }),
}));
vi.mock("@/composables/party/useHpMax", async () => (await import("@/test/hpMaxFake")).hpMaxFake());
vi.mock("@/composables/party/useArmorClass", () => ({ useArmorClass: () => ({ acFor: () => 10 }) }));
vi.mock("@/composables/encounters/useDiscoveredMonsters", () => ({ useAutoDiscoverMonsters: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ info: vi.fn(), error: vi.fn() }) }));

import { provideRunnerGroupActions, useInjectedRunnerGroupActions, useRunnerGroupActions } from "./useRunnerGroupActions";

const monster = (id: string): RunCombatant =>
  ({ instance_id: id, type: "monster", name: id, hp: 20, max_hp: 20, conditions: [] }) as unknown as RunCombatant;
const pc = (id: string, pm: string): RunCombatant => ({ ...monster(id), type: "player", party_member_id: pm });
const sheet = (id: string, hp: number): PartyMember =>
  ({
    id,
    name: id,
    current_hp: hp,
    temp_hp: 0,
    conditions: [],
    wildshape_state: null,
    concentration: { spellName: "Bless" },
  }) as unknown as PartyMember;

function setup(combatants: RunCombatant[], picked = combatants) {
  mocks.store.sortedCombatants = combatants;
  const api = effectScope().run(() => useRunnerGroupActions())!;
  api.selection.selectAll(picked.map((c) => c.instance_id));
  return api;
}

beforeEach(() => {
  mocks.store.adjustHp.mockClear();
  usage.count.mockClear();
  mocks.store.applyCondition.mockClear();
  mocks.store.endConcentration.mockClear();
  mocks.updateMember.mockClear();
  mocks.promptRoll.mockClear();
  mocks.party = [];
});

describe("useRunnerGroupActions usage counts (#1437 d1)", () => {
  // Bug caught: a group hit or heal counted once per creature, so one heal on six creatures read as six.
  it("counts a hit on three creatures as one damage", async () => {
    await setup([monster("a"), monster("b"), monster("c")]).damage({ amount: 8, savedIds: [] });
    expect(usage.count.mock.calls).toEqual([["action", "damage"]]);
  });

  it("counts a heal on three creatures as one heal", async () => {
    await setup([monster("a"), monster("b"), monster("c")]).heal(5);
    expect(usage.count.mock.calls).toEqual([["action", "heal"]]);
  });

  // Bug caught: a press that touched nobody counted as a heal.
  it("counts nothing when nobody is picked, or every picked creature is dead", async () => {
    await setup([monster("a")], []).heal(5);
    mocks.store.adjustHp.mockReturnValueOnce("healing-refused-dead");
    await setup([monster("a")]).heal(5);
    expect(usage.count).not.toHaveBeenCalled();
  });
});

describe("useRunnerGroupActions damage", () => {
  // Bug caught: an await between hits (a concentration save asked mid-loop) splits the hit over several server batches.
  it("sends every picked combatant's damage before anything is awaited", async () => {
    mocks.party = [sheet("pm", 30)];
    const api = setup([pc("a", "pm"), monster("b"), monster("c")]);
    const done = api.damage({ amount: 8, savedIds: [] });
    expect(mocks.store.adjustHp.mock.calls.map((c) => [c[0], c[1]])).toEqual([["a", -8], ["b", -8], ["c", -8]]);
    await done;
  });

  // Bug caught: the save ignored, or half rounded up.
  it("deals half, rounded down, to a combatant who saved", async () => {
    const api = setup([monster("b"), monster("c")]);
    await api.damage({ amount: 9, savedIds: ["c"] });
    expect(mocks.store.adjustHp.mock.calls.map((c) => c[1])).toEqual([-9, -4]);
  });

  // Bug caught: a character dropped by the group hit kept concentrating (or was asked a save), a standing one was not asked.
  it("ends a dropped character's concentration and asks a standing one for a save", async () => {
    mocks.party = [sheet("down", 5), sheet("up", 30)];
    const api = setup([pc("a", "down"), pc("b", "up")]);
    await api.damage({ amount: 8, savedIds: [] });
    expect(mocks.updateMember.mock.calls).toEqual([[{ id: "down", update: { concentration: null } }]]);
    expect(mocks.promptRoll).toHaveBeenCalledTimes(1);
  });

  // Bug caught: a monster looked up on the party's sheets and prompted for a save.
  it("asks nothing of any sheet for a monster", async () => {
    mocks.party = [sheet("pm", 5)];
    const api = setup([monster("b")]);
    await api.damage({ amount: 8, savedIds: [] });
    expect(mocks.updateMember).not.toHaveBeenCalled();
    expect(mocks.promptRoll).not.toHaveBeenCalled();
  });
});

describe("useRunnerGroupActions double press", () => {
  // Bug caught: a second press while a save is being asked dealing the damage twice.
  it("ignores a second press while the first is still asking", async () => {
    let answer = () => {};
    mocks.promptRoll.mockImplementationOnce(() => new Promise<null>((resolve) => (answer = () => resolve(null))));
    mocks.party = [sheet("pm", 30)];
    const api = setup([pc("a", "pm"), monster("b")]);
    const first = api.damage({ amount: 8, savedIds: [] });
    await vi.waitFor(() => expect(mocks.promptRoll).toHaveBeenCalled());
    await api.damage({ amount: 8, savedIds: [] });
    expect(mocks.store.adjustHp).toHaveBeenCalledTimes(2);
    answer();
    await first;
  });
});

describe("useRunnerGroupActions condition", () => {
  // Bug caught: a group Stunned left a character or a monster concentrating.
  it("ends concentration on the sheet for a character and in the fight for a monster", async () => {
    mocks.party = [sheet("pm", 30)];
    const api = setup([pc("a", "pm"), monster("b")]);
    await api.condition("Stunned");
    expect(mocks.updateMember.mock.calls).toEqual([[{ id: "pm", update: { concentration: null } }]]);
    expect(mocks.store.endConcentration.mock.calls).toEqual([["b"]]);
  });

  // Bug caught: the group pick replaced a condition already there, losing its source and end.
  it("leaves a condition a combatant already has as it is", async () => {
    const poisoned = { ...monster("b"), conditions: [{ name: "Poisoned" }] } as unknown as RunCombatant;
    const api = setup([poisoned, monster("c")]);
    await api.condition("Poisoned");
    expect(mocks.store.applyCondition.mock.calls).toEqual([["c", { name: "Poisoned" }]]);
  });
});

describe("useRunnerGroupActions selection", () => {
  // Bug caught: a combatant removed mid-pick stayed counted, and came back picked when the same id did.
  it("drops a combatant who leaves the fight from the pick", async () => {
    const api = setup([monster("b"), monster("c")]);
    mocks.store.sortedCombatants = [monster("c")];
    await nextTick();
    expect([...api.selection.selectedIds.value]).toEqual(["c"]);
  });
});

describe("useRunnerGroupActions one shared pick", () => {
  // Bug caught: the map's pick replaced by ids that are not in the fight left a ghost counted and acted on.
  it("selectAll replaces the pick and ignores ids not in the fight", () => {
    const api = setup([monster("a"), monster("b"), monster("c")], [monster("a")]);
    api.selectAll(["c", "ghost", "b"]);
    expect(api.ids.value).toEqual(["b", "c"]);
    expect([...api.selection.selectedIds.value].sort()).toEqual(["b", "c"]);
  });

  // Bug caught: selectAll writing a new Set for an unchanged pick, so map update -> read back -> update loops forever.
  it("selectAll with the same ids does not wake a watcher", async () => {
    const api = setup([monster("a"), monster("b")], [monster("a"), monster("b")]);
    const seen = vi.fn();
    effectScope().run(() => watch(api.selection.selectedIds, seen));
    api.selectAll(["b", "a"]);
    await nextTick();
    expect(seen).not.toHaveBeenCalled();
  });

  // Bug caught: the pick cleared when the turn moved on, so the DM lost a group mid-round.
  it("keeps the pick through a turn change", async () => {
    const api = setup([monster("a"), monster("b")], [monster("a")]);
    mocks.store.activeIndex = 1;
    await nextTick();
    expect(api.ids.value).toEqual(["a"]);
  });

  // Bug caught: the roster and the map each building their own pick, so a tick in one never showed in the other.
  it("hands every descendant the one pick the ancestor made", () => {
    mocks.store.sortedCombatants = [monster("a"), monster("b")];
    let provided: ReturnType<typeof provideRunnerGroupActions> | undefined;
    let injected: ReturnType<typeof useInjectedRunnerGroupActions> | undefined;
    const Child = defineComponent({ setup: () => ((injected = useInjectedRunnerGroupActions()), () => h("i")) });
    const Parent = defineComponent({ setup: () => ((provided = provideRunnerGroupActions()), () => h(Child)) });
    createApp(Parent).mount(document.createElement("div"));
    provided!.selectAll(["b"]);
    expect(injected!.ids.value).toEqual(["b"]);
  });

  // Bug caught: a screen without the provider silently getting no pick instead of failing loudly.
  it("throws when nothing provided the pick", () => {
    const Lonely = defineComponent({ setup: () => (useInjectedRunnerGroupActions(), () => h("i")) });
    const app = createApp(Lonely);
    app.config.warnHandler = () => {};
    expect(() => app.mount(document.createElement("div"))).toThrow(/provideRunnerGroupActions/);
  });
});
