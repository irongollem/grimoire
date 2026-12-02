// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h as vh, ref } from "vue";
import type { EffectPrompt } from "@/rules/effectPrompts";
import type { RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";

const h = vi.hoisted(() => ({ prompts: vi.fn(), promptRoll: vi.fn(), inFight: [] as unknown[] }));

vi.mock("@/composables/encounters/useEncounterLive", () => ({ liveState: { value: null } }));
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: vi.fn() } }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ linkedPartyMemberId: null }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: (_e: unknown, m: string) => m }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2024") }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: h.promptRoll }) }));
vi.mock("@/composables/party/useRollsAtTheRoll", () => ({
  useRollsAtTheRoll: () => async (_m: unknown, roll: (r: unknown) => Promise<unknown>, inFight?: unknown) => {
    h.inFight.push(inFight);
    return roll({ creature: () => ({ conditions: [], abilityScores: { con: 12 } }), save: () => "normal", args: () => ({ modifier: 1 }) });
  },
}));
vi.mock("@/rules/characterChecks", () => ({ savingThrowEntries: () => ({ con: { bonus: 1 } }) }));
vi.mock("@/rules/effectPrompts", () => ({ effectPrompts: h.prompts }));

import { useTurnPrompts } from "./useEventSaves";

const prompt = (key: string, dc = 13): EffectPrompt => ({ key, ability: "con", dc, from: "Cold: Frozen", onFail: [] });
const hero = { id: "pm-1" } as PartyMember;
const heroCombatant = { instance_id: "h1", conditions: [], party_member_id: "pm-1" } as unknown as RunCombatant;

function harness(active: { value: RunCombatant | null }, turn: { value: string }) {
  let api!: ReturnType<typeof useTurnPrompts>;
  const w = mount(
    defineComponent({
      setup() {
        api = useTurnPrompts({ combatant: () => active.value, member: () => (active.value === null ? null : hero), turnKey: () => turn.value });
        return () => vh("div");
      },
    }),
  );
  return { w, api: () => api };
}

beforeEach(() => {
  h.inFight = [];
  h.prompts.mockReset().mockImplementation((_s: unknown, trigger: string) => (trigger === "turn_start" ? [prompt("a")] : trigger === "turn_end" ? [prompt("b")] : []));
  h.promptRoll.mockReset().mockResolvedValue({ total: 12 });
});

describe("useTurnPrompts", () => {
  // Bug caught: the saves showed on everyone's turn, because the prompts were read for whoever was in the list and not the active one.
  it("reads nothing while nobody is active, and the start and end saves once someone is", async () => {
    const active = ref<RunCombatant | null>(null);
    const { api } = harness(active, ref("1:0"));
    await flushPromises();
    expect(api().prompts.value).toEqual({ start: [], end: [] });
    expect(h.prompts).not.toHaveBeenCalled();
    active.value = heroCombatant;
    await flushPromises();
    expect(api().prompts.value.start.map((p) => p.key)).toEqual(["a"]);
    expect(api().prompts.value.end.map((p) => p.key)).toEqual(["b"]);
    active.value = null;
    await flushPromises();
    expect(api().prompts.value).toEqual({ start: [], end: [] });
  });

  // Bug caught: last turn's results stayed on the card when the turn came round again, so a save looked already rolled.
  it("clears what was rolled when the turn moves", async () => {
    const active = ref<RunCombatant | null>(heroCombatant);
    const turn = ref("1:0");
    const { api } = harness(active, turn);
    await flushPromises();
    await api().roll(prompt("a", 13));
    expect(api().results.value.a).toEqual({ total: 12, passed: false });
    turn.value = "2:0";
    await flushPromises();
    expect(api().results.value).toEqual({});
  });

  // Bug caught: the verdict used > instead of >=, failing a save that met the DC exactly.
  it("passes a save that meets the DC exactly", async () => {
    const { api } = harness(ref<RunCombatant | null>(heroCombatant), ref("1:0"));
    await flushPromises();
    await api().roll(prompt("a", 12));
    expect(api().results.value.a.passed).toBe(true);
  });

  describe("what the fight's events put on the creature", () => {
    const withEffect = { ...heroCombatant, fight_effects: [{ id: "p1", label: "Cave-in", shown: true, effects: [{ kind: "note", text: "Rubble" }] }] } as unknown as RunCombatant;

    // Bug caught: on the DM's screen a character's fight effects were never read: a save an event put on it never came up, and one
    // the DM rolled ignored the event's disadvantage.
    it("reads and rolls with the combatant on the DM's screen", async () => {
      let api!: ReturnType<typeof useTurnPrompts>;
      mount(defineComponent({ setup() { api = useTurnPrompts({ combatant: () => withEffect, member: () => hero, effectsOnCombatant: true, turnKey: () => "1:0" }); return () => vh("div"); } }));
      await flushPromises();
      expect(api.prompts.value.start).toHaveLength(1);
      await api.roll(prompt("a"));
      expect(h.inFight).toEqual([withEffect, withEffect]);
    });

    // Bug caught: a player's phone counted an effect twice, once from the combatant and once from its own held effects, asking for the save twice.
    it("does not read them a second time on a player's own phone", async () => {
      let api!: ReturnType<typeof useTurnPrompts>;
      mount(defineComponent({ setup() { api = useTurnPrompts({ combatant: () => withEffect, member: () => hero, turnKey: () => "1:0" }); return () => vh("div"); } }));
      await flushPromises();
      await api.roll(prompt("a"));
      expect(h.inFight).toEqual([undefined, undefined]);
    });
  });
});
