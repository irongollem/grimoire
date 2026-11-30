import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import type { PartyMember } from "@/types/party.types";
import type { RollResult } from "@/lib/dice/dice";

const updateMember = vi.fn(async () => undefined);
const prompts: { counts: Record<number, number>; label: string; modes?: string[]; modifier?: number }[] = [];
const sheet = vi.hoisted(() => ({ rolls: null as unknown }));
const grants = vi.hoisted(() => ({ started: vi.fn() }));
vi.mock("@/composables/party/useRollsAtTheRoll", () => ({
  useRollsAtTheRoll: () => async (_m: unknown, roll: (r: unknown) => Promise<unknown>) => { grants.started(); return roll(sheet.rolls); },
}));
let faces: number[] = [];
/** The natural die of each roll when a floor has raised the kept one (the breakdown shows the raised die). */
const naturals: number[] = [];

vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: updateMember }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll: vi.fn(async () => undefined) }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2014") }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({
  usePromptedRoll: () => ({
    promptRoll: async (ask: { counts: Record<number, number>; label: string; modifier?: number }): Promise<RollResult> => {
      prompts.push(ask);
      const val = faces.shift() as number;
      const natural = naturals.shift();
      return { total: val + (ask.modifier ?? 0), label: ask.label, modifier: ask.modifier ?? 0, breakdown: [{ val, dropped: false }], isCrit: natural === 20, isFumble: natural === 1 };
    },
  }),
}));

import PlayerConditions from "./PlayerConditions.vue";
import { testRolls } from "@/test/characterRolls";

const dying = (conditions: PartyMember["conditions"]) =>
  ({ id: "pm-tam", name: "Tam", current_hp: 0, death_save_successes: 0, death_save_failures: 0, conditions, curses: [] }) as unknown as PartyMember;

async function rollDeathSave(member: PartyMember, extra: Parameters<typeof testRolls>[1] = {}) {
  sheet.rolls = testRolls(member, extra);
  const wrapper = mount(PlayerConditions, { props: { member } });
  const button = wrapper.findAll("button").find((b) => b.text() === "Roll death save");
  await button?.trigger("click");
  await flushPromises();
}

describe("PlayerConditions death save", () => {
  beforeEach(() => {
    updateMember.mockClear();
    prompts.length = 0;
    naturals.length = 0;
  });

  // PHB "Bless": a death saving throw is a saving throw, so a Blessed character rolls the d4 too and adds it: 8 + 2 = 10 succeeds.
  // Bug caught: the boon never asked for, so the 8 is written as a failure.
  it("fails if a Blessed character's death save does not ask for the d4 and count it", async () => {
    faces = [8, 2];
    await rollDeathSave(dying([{ name: "Unconscious" }, { name: "Bless", grants: { attack: "1d4", save: "1d4" } }]));
    expect(prompts.map((p) => p.counts)).toEqual([{ 20: 1 }, { 4: 1 }]);
    expect(updateMember).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ death_save_successes: 1, death_save_failures: 0 }) }));
  });

  // A feature that gives advantage on death saves reaches the prompt as an undecided mode. Bug caught: a death save rolled bare,
  // so the engine's death_save effects were never asked.
  it("fails if a feature's death_save advantage does not reach the prompt", async () => {
    faces = [12];
    const features = [{ feature: { id: "f", name: "Hardy" }, mechanics: { passive: [{ kind: "d20_mode", mode: "advantage", test: { roll: "death_save" } }] } }] as never;
    await rollDeathSave(dying([{ name: "Unconscious" }]), { features });
    expect(prompts[0].modes).toEqual(["advantage"]);
  });

  // A floor on the roll raises the kept die: a natural 1 shows as 10 in the breakdown. The roll's own fumble flag still says natural 1.
  // Bug caught: the natural 1 read from the kept die, so a floored natural 1 counted as a success.
  it("fails if a natural 1 hidden by a floor on the kept die is not two failures", async () => {
    faces = [10];
    naturals.push(1);
    await rollDeathSave(dying([{ name: "Unconscious" }, { name: "Bless", grants: { attack: "1d4", save: "1d4" } }]));
    expect(prompts.map((p) => p.counts)).toEqual([{ 20: 1 }]);
    expect(updateMember).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ death_save_failures: 2 }) }));
  });

  it("reads the grants only when the death save is rolled, not when the card appears", async () => {
    // Bug caught: the card mounted on the player home started the character's grants read at boot.
    grants.started.mockClear();
    sheet.rolls = testRolls(dying([]));
    mount(PlayerConditions, { props: { member: dying([]) } });
    expect(grants.started).not.toHaveBeenCalled();
    faces = [12];
    await rollDeathSave(dying([{ name: "Unconscious" }]));
    expect(grants.started).toHaveBeenCalledTimes(1);
  });

  // A bonus the engine adds (here +2) counts toward the 10: an 8 and +2 is a success. Bug caught: the answer's bonus (and the 2024
  // Exhaustion penalty) left out of the death save's total, so the sheet and the table disagree about the outcome.
  it("fails if what the answer adds to the die is not counted toward the 10", async () => {
    faces = [8];
    const features = [{ feature: { id: "f", name: "Steady" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "death_save" }, add: [{ kind: "flat", value: 2 }] }] } }] as never;
    await rollDeathSave(dying([{ name: "Unconscious" }]), { features });
    expect(updateMember).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ death_save_successes: 1 }) }));
  });

  // A natural 20 or 1 is decided on the d20 alone, and a character with no boon is asked for nothing more. Bug caught: a d4 asked for
  // on a natural 20, or for a character with no boon.
  it("fails if a d4 is asked for on a natural 20 or for a character with no boon", async () => {
    faces = [20];
    await rollDeathSave(dying([{ name: "Unconscious" }, { name: "Bless", grants: { attack: "1d4", save: "1d4" } }]));
    faces = [8];
    await rollDeathSave(dying([{ name: "Unconscious" }]));
    expect(prompts.map((p) => p.counts)).toEqual([{ 20: 1 }, { 20: 1 }]);
  });
});
