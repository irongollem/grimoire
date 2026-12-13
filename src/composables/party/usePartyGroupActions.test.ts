import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePartyGroupActions } from "./usePartyGroupActions";
import type { PartyMember } from "@/types/party.types";

const update = vi.hoisted(() => vi.fn());
const afterDamage = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ known: true, testRun: false }));
vi.mock("@/composables/encounters/useTestRun", () => ({ useTestRun: () => ({ active: () => state.testRun }) }));
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: update }) }));
vi.mock("@/composables/party/useConcentration", async (orig) => ({
  ...(await orig<object>()),
  useConcentration: () => ({ concentrationAfterDamage: afterDamage, endConcentration: vi.fn() }),
}));
vi.mock("@/composables/party/useHpMax", () => ({
  HP_MAX_UNKNOWN: "unknown",
  useHpMax: () => ({ hpFor: () => ({ max: 20 }), readyToWrite: () => Promise.resolve(state.known) }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ info: vi.fn(), success: vi.fn(), error: vi.fn() }) }));

const hero = (id: string, over: Partial<PartyMember> = {}) =>
  ({ id, name: id, current_hp: 20, temp_hp: 0, conditions: [], death_save_successes: 0, death_save_failures: 0, ...over }) as unknown as PartyMember;
const writtenHp = () => update.mock.calls.map(([{ id, update: u }]) => [id, u.current_hp]);

beforeEach(() => {
  setActivePinia(createPinia());
  update.mockReset().mockResolvedValue(undefined);
  afterDamage.mockReset().mockResolvedValue(undefined);
  state.known = true;
  state.testRun = false;
});

describe("usePartyGroupActions", () => {
  // Bug: a made save takes the full hit, or half is rounded up.
  it("takes half, rounded down, from the heroes who saved", async () => {
    await usePartyGroupActions().damage([hero("a"), hero("b")], { amount: 7, savedIds: ["a"] });
    expect(writtenHp()).toEqual([
      ["a", 17],
      ["b", 13],
    ]);
  });

  // Bug: two concentration prompts open at once and the second replaces the first.
  it("asks the next concentration save only when the last one is answered", async () => {
    let answer = () => {};
    afterDamage.mockImplementationOnce(() => new Promise<void>((resolve) => (answer = resolve)));
    const actions = usePartyGroupActions();
    const done = actions.damage([hero("a"), hero("b")], { amount: 4, savedIds: [] });
    await vi.waitFor(() => expect(afterDamage).toHaveBeenCalled());
    expect(update).toHaveBeenCalledTimes(2);
    expect(afterDamage).toHaveBeenCalledTimes(1);
    // A second press while the dice are out must not hit anyone twice.
    await actions.damage([hero("a")], { amount: 4, savedIds: [] });
    expect(update).toHaveBeenCalledTimes(2);
    answer();
    await done;
    expect(afterDamage).toHaveBeenCalledTimes(2);
  });

  // Bug: one refused write stops the loop and the rest of the party takes no damage.
  it("goes on to the next hero when a write fails", async () => {
    update.mockRejectedValueOnce(new Error("no"));
    await usePartyGroupActions().damage([hero("a"), hero("b")], { amount: 4, savedIds: [] });
    expect(update).toHaveBeenCalledTimes(2);
  });

  // Bug: a party heal stands the dead back up.
  it("heals the living and skips the dead", async () => {
    await usePartyGroupActions().heal([hero("dead", { current_hp: 0, death_save_failures: 3 }), hero("hurt", { current_hp: 5 })], 6);
    expect(writtenHp()).toEqual([["hurt", 11]]);
  });

  // Bug: with features still loading, hit points are saved capped to the hit dice maximum.
  it("writes nothing before the maximum is known", async () => {
    state.known = false;
    await usePartyGroupActions().damage([hero("a")], { amount: 4, savedIds: [] });
    expect(update).not.toHaveBeenCalled();
  });

  // Bug: a rehearsal rolls concentration saves and reports damage that was never written.
  it("does nothing in a test run", async () => {
    state.testRun = true;
    await usePartyGroupActions().damage([hero("a")], { amount: 4, savedIds: [] });
    expect(update).not.toHaveBeenCalled();
    expect(afterDamage).not.toHaveBeenCalled();
  });
});
