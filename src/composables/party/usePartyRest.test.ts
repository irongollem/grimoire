import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { usePartyRest } from "./usePartyRest";
import type { RestOutcome } from "./useTakeRest";
import type { PartyMember } from "@/types/party.types";

const calls = vi.hoisted(() => ({
  takeRest: vi.fn(),
  update: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  slow: false,
  party: [] as unknown[],
  prompts: vi.fn(),
}));

vi.mock("@/composables/party/useTakeRest", () => ({ useTakeRest: () => ({ takeRest: calls.takeRest }) }));
vi.mock("@/composables/party/useRestSaves", () => ({ useRestSaves: () => ({ promptsFor: calls.prompts, rollSave: vi.fn() }) }));
vi.mock("@/composables/party/useHpMax", () => ({ HP_MAX_UNKNOWN: "unknown", useHpMax: () => ({ readyToWrite: () => Promise.resolve(true) }) }));
vi.mock("@/composables/party/useParty", () => ({
  useParty: () => ({ data: ref(calls.party) }),
  useUpdatePartyMember: () => ({ mutateAsync: calls.update }),
}));
vi.mock("@/composables/rules/useOptionalRules", () => ({
  useOptionalRules: () => ({ data: ref([]), suspense: vi.fn() }),
  isRuleEffectivelyEnabled: (_rows: unknown, key: string) => key === "slow_natural_healing" && calls.slow,
}));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ success: calls.success, error: calls.error, info: calls.info, fromError: (e: Error) => e.message }),
}));

const hero = (name: string, over: Partial<PartyMember> = {}) =>
  ({ id: name, name, current_hp: 5, death_save_successes: 0, death_save_failures: 0, rest_called: null, ...over }) as PartyMember;
const rested: RestOutcome = { status: "rested", recharged: [] };
const trio = () => [hero("Ash"), hero("Bo"), hero("Cy")];
const restedIds = () => calls.takeRest.mock.calls.map(([m]) => (m as PartyMember).id);

beforeEach(() => {
  setActivePinia(createPinia());
  for (const fn of [calls.takeRest, calls.update, calls.success, calls.error, calls.info, calls.prompts]) fn.mockReset();
  calls.takeRest.mockResolvedValue(rested);
  calls.prompts.mockResolvedValue([]);
  calls.slow = false;
  calls.party = [];
});

describe("usePartyRest long rest", () => {
  // Bug caught: one refused hero stopping the loop, or nobody being told who is still tired.
  it("rests the heroes around a refused one and names the refused one", async () => {
    calls.takeRest.mockImplementation(async (m: PartyMember) => (m.id === "Bo" ? { status: "rest-refused", error: new Error("no") } : rested));
    await usePartyRest().longRest(trio());
    expect(restedIds()).toEqual(["Ash", "Bo", "Cy"]);
    expect(calls.error).toHaveBeenCalledTimes(1);
    expect(calls.error.mock.calls[0][0]).toContain("Long rest taken by Ash, Cy.");
    expect(calls.error.mock.calls[0][0]).toContain("Bo did not rest and can try again.");
  });

  // Bug caught: a rest the server took being taken again because the sheet write failed, ticking every tracker twice.
  it("never retries a hero whose sheet was not saved, and says not to", async () => {
    calls.takeRest.mockImplementation(async (m: PartyMember) => (m.id === "Bo" ? { status: "sheet-not-saved", recharged: [], error: new Error("x") } : rested));
    await usePartyRest().longRest(trio());
    expect(restedIds()).toEqual(["Ash", "Bo", "Cy"]);
    expect(calls.error.mock.calls[0][0]).toContain("Bo rested, but hit points and conditions were not saved.");
  });

  // Bug caught: a party long rest bringing a dead hero back with full hit points.
  it("leaves the dead out", async () => {
    await usePartyRest().longRest([hero("Ash"), hero("Bo", { current_hp: 0, death_save_failures: 3 })]);
    expect(restedIds()).toEqual(["Ash"]);
  });

  // Bug caught: under Slow Natural Healing the rest applied with no dice, so nobody could ever spend them.
  it("calls the rest instead under Slow Natural Healing", async () => {
    calls.slow = true;
    await usePartyRest().longRest(trio());
    expect(calls.takeRest).not.toHaveBeenCalled();
    expect(calls.update.mock.calls.map(([a]) => a)).toEqual(trio().map((m) => ({ id: m.id, update: { rest_called: "long" } })));
  });

  // Bug caught: saves of three heroes overwriting one another, so only the last hero was ever asked.
  it("queues each hero's saves and moves on when one is closed", async () => {
    calls.prompts.mockImplementation(async (m: PartyMember) => [{ key: m.id }]);
    const rests = usePartyRest();
    await rests.longRest(trio().slice(0, 2));
    expect(rests.pendingSave.value?.member.id).toBe("Ash");
    rests.closeSaves();
    expect(rests.pendingSave.value?.member.id).toBe("Bo");
  });
});

describe("usePartyRest guards", () => {
  const corpse = () => hero("Bo", { current_hp: 0, death_save_failures: 3 });

  // Bug caught: "Take it now, no dice" or a call reaching a dead hero.
  it("neither rests nor calls a rest for the dead", async () => {
    await usePartyRest().restNow([hero("Ash"), corpse()], "short");
    await usePartyRest().callRest([hero("Cy"), corpse()], "short");
    expect(restedIds()).toEqual(["Ash"]);
    expect(calls.update.mock.calls.map(([a]) => (a as { id: string }).id)).toEqual(["Cy"]);
  });

  // Bug caught: a double press resting everyone twice.
  it("ignores a second press while the first is still resting", async () => {
    let finish = () => {};
    calls.takeRest.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve(rested))));
    const rests = usePartyRest();
    const first = rests.longRest([hero("Ash")]);
    await rests.longRest([hero("Ash")]);
    await vi.waitFor(() => expect(calls.takeRest).toHaveBeenCalled());
    finish();
    await first;
    expect(calls.takeRest).toHaveBeenCalledTimes(1);
  });

  // Bug caught: the DM's take not asking the server to check the call, so it lands beside the player's.
  it("takes a called rest only if it is still called", async () => {
    calls.party = [hero("Ash", { rest_called: "short" })];
    await usePartyRest().takeFor(hero("Ash", { rest_called: "short" }), "short", { hitDice: {}, healing: 0 });
    expect(calls.takeRest.mock.calls[0][3]).toEqual({ onlyIfCalled: true });
  });
});

describe("usePartyRest calls", () => {
  // Bug caught: a short rest called by running the rest RPC, which the hero's own dice would then grant a second time.
  it("writes rest_called and takes no rest", async () => {
    await usePartyRest().callRest(trio(), "short");
    expect(calls.takeRest).not.toHaveBeenCalled();
    expect(calls.update.mock.calls.map(([a]) => a)).toEqual(trio().map((m) => ({ id: m.id, update: { rest_called: "short" } })));
  });

  // Bug caught: a short call replacing the long rest a hero had not taken yet.
  it("does not replace a long call with a short one", async () => {
    await usePartyRest().callRest([hero("Ash", { rest_called: "long" }), hero("Bo")], "short");
    expect(calls.update.mock.calls.map(([a]) => (a as { id: string }).id)).toEqual(["Bo"]);
  });

  // Bug caught: the DM's confirm landing after the player took the rest, so the hero rested twice.
  it("takes nothing for a hero who is no longer waiting", async () => {
    calls.party = [hero("Ash")];
    await usePartyRest().takeFor(hero("Ash", { rest_called: "short" }), "short", { hitDice: {}, healing: 0 });
    expect(calls.takeRest).not.toHaveBeenCalled();
  });
});
