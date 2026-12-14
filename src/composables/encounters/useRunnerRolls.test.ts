import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import type { RollResult } from "@/lib/dice/dice";
import type { RunCombatant } from "@/types/encounter.types";
import type { CheckMode } from "@/components/encounters/RunnerRollModeToggle.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { ANY_CHECK } from "@/test/jackOfAllTrades";

const promptRoll = vi.fn();
const ruleset = ref<"2014" | "2024">("2014");
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset }) }));

import { abilityCheckAsk, abilitySaveAsk, attackAsk, statBlockSkillAsk } from "./runnerD20";
import { useRunnerRolls } from "./useRunnerRolls";

const d20 = (kept: number): RollResult => ({ total: kept, label: "", modifier: 0, breakdown: [{ val: kept, dropped: false }], isCrit: false, isFumble: false });

function goblin(conditions: RunCombatant["conditions"] = []): RunCombatant {
  return {
    instance_id: "gob", type: "monster", name: "Goblin", faction_id: "e", initiative: 10, hp: 7, max_hp: 7, ac: "15",
    conditions, curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 2,
  };
}

function rolls(c: RunCombatant | null, mode: CheckMode = "normal", extras?: () => Promise<Record<string, unknown>>) {
  const store = useEncounterRunStore();
  store.combatants = c ? [c] : [];
  return useRunnerRolls({ senderName: () => "Goblin", rollMode: ref(mode), silent: () => false, combatant: () => c, extras });
}

describe("useRunnerRolls: a d20 the creature rolls asks the rule engine", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    promptRoll.mockReset().mockResolvedValue(d20(10));
    ruleset.value = "2014";
  });

  // Bug caught: the stat-block skill button sending a plain number, so a poisoned goblin rolled straight and the DM had to remember.
  it("rolls a poisoned goblin's skill check at disadvantage and says why", async () => {
    const r = rolls(goblin([{ name: "Poisoned" }]));
    await r.rollD20(statBlockSkillAsk("stealth", "Stealth", 6));
    const args = promptRoll.mock.calls[0][0];
    expect(args.modes).toEqual(["disadvantage"]);
    expect(args.mode).toBeUndefined();
    expect(args.modifier).toBe(6);
    expect(args.reasons.join(" ")).toContain("Poisoned");
    expect(r.lastCheck.value?.note).toBe("Disadvantage · Poisoned");
  });

  // Bug caught: the DM's toggle decided before the conditions were asked, so advantage beat Poisoned instead of cancelling.
  it("hands the DM's advantage and Poisoned over as two sources, shown as cancelled, never a mode already decided", async () => {
    const r = rolls(goblin([{ name: "Poisoned" }]), "advantage");
    await r.rollD20(abilityCheckAsk("dex", "DEX", 2));
    const args = promptRoll.mock.calls[0][0];
    expect([...args.modes].sort()).toEqual(["advantage", "disadvantage"]);
    expect(args.mode).toBeUndefined();
    expect(r.lastCheck.value?.note).toContain("(advantage)");
    expect(r.lastCheck.value?.note).not.toContain("Disadvantage ·");
  });

  // Bug caught: Restrained read as disadvantage on every save instead of Dexterity saves only.
  it("gives a restrained creature's Dex save disadvantage but not its Wis save", async () => {
    const r = rolls(goblin([{ name: "Restrained" }]));
    await r.rollD20(abilitySaveAsk("dex", "DEX", 2));
    await r.rollD20(abilitySaveAsk("wis", "WIS", -1));
    expect(promptRoll.mock.calls[0][0].modes).toEqual(["disadvantage"]);
    expect(promptRoll.mock.calls[1][0].modes).toEqual([]);
  });

  // Bug caught: an attack from the runner's panel ignoring the attacker's own conditions.
  it("rolls a poisoned creature's attack at disadvantage", async () => {
    const r = rolls(goblin([{ name: "Poisoned" }]));
    const onResolved = vi.fn();
    await r.rollD20(attackAsk("Scimitar", 4, { delivery: "melee", with: "weapon" }, onResolved));
    expect(promptRoll.mock.calls[0][0]).toMatchObject({ modes: ["disadvantage"], modifier: 4, label: "Scimitar Attack" });
    expect(onResolved).toHaveBeenCalledWith(true, false, false);
  });

  // Bug caught: the runner's attack rolled with the 20-only range, so a keen blade's 19 was no critical, and told the panel nothing of a natural 20.
  it("rolls an attack with the weapon's critical range and tells the caller whether the d20 fell on 20", async () => {
    const onResolved = vi.fn();
    promptRoll.mockResolvedValue({ ...d20(19), isCrit: true });
    await rolls(goblin()).rollD20(attackAsk("Keen", 4, { with: "weapon" }, onResolved, 19));
    expect(promptRoll.mock.calls[0][0].critFrom).toBe(19);
    expect(onResolved).toHaveBeenCalledWith(true, true, false);
    promptRoll.mockResolvedValue({ ...d20(20), isCrit: true });
    await rolls(goblin()).rollD20(attackAsk("Keen", 4, { with: "weapon" }, onResolved, 19));
    expect(onResolved).toHaveBeenLastCalledWith(true, true, true);
  });

  // Bug caught: a check handed a critical range, so a Champion's 19 critted a skill check.
  it("hands a check no critical range", async () => {
    await rolls(goblin()).rollD20(abilityCheckAsk("dex", "DEX", 2));
    expect(promptRoll.mock.calls[0][0].critFrom).toBeUndefined();
  });

  // Bug caught: a cancelled prompt reported as a roll, so ammunition was spent and Hidden cleared for nothing.
  it("tells the caller a cancelled prompt was not rolled", async () => {
    promptRoll.mockResolvedValue(null);
    const onResolved = vi.fn();
    await rolls(goblin()).rollD20(attackAsk("Bow", 4, {}, onResolved));
    expect(onResolved).toHaveBeenCalledWith(false, undefined, undefined);
  });

  // Bug caught: 2024 Exhaustion (-2 per level to every d20 test) missing from the runner's checks.
  it("lowers a monster's check by 2024 Exhaustion, and not under the 2014 rules", async () => {
    ruleset.value = "2024";
    await rolls(goblin([{ name: "Exhaustion", level: 2 }])).rollD20(statBlockSkillAsk("stealth", "Stealth", 6));
    expect(promptRoll.mock.calls[0][0].modifier).toBe(2);
    ruleset.value = "2014";
    await rolls(goblin([{ name: "Exhaustion", level: 2 }])).rollD20(statBlockSkillAsk("stealth", "Stealth", 6));
    expect(promptRoll.mock.calls[1][0].modifier).toBe(6);
  });

  // Bug caught: Jack of All Trades added by the panel AND by the engine (+2), or lost when the grants had not settled.
  it("counts a character's Jack of All Trades once on an unproficient plain check", async () => {
    const extras = async () => ({ features: ANY_CHECK.features, proficiencyBonus: 3, level: 2 });
    await rolls(goblin(), "normal", extras).rollD20(abilityCheckAsk("dex", "DEX", 3, { proficient: false }));
    expect(promptRoll.mock.calls[0][0].modifier).toBe(4);
  });

  it("does not add Jack of All Trades to a proficient check", async () => {
    const extras = async () => ({ features: ANY_CHECK.features, proficiencyBonus: 3, level: 2 });
    await rolls(goblin(), "normal", extras).rollD20({ test: { roll: "check", ability: "dex", skill: "stealth", proficient: true }, base: 6, label: "Stealth" });
    expect(promptRoll.mock.calls[0][0].modifier).toBe(6);
  });

  // Bug caught: rolling before the grants loaded and scoring the character without its features.
  it("waits for the character's features before it asks the prompt", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const extras = async () => { await gate; return { features: ANY_CHECK.features, proficiencyBonus: 3 }; };
    const pending = rolls(goblin(), "normal", extras).rollD20(abilityCheckAsk("dex", "DEX", 3, { proficient: false }));
    await Promise.resolve();
    expect(promptRoll).not.toHaveBeenCalled();
    release();
    await pending;
    expect(promptRoll.mock.calls[0][0].modifier).toBe(4);
  });
});

describe("useRunnerRolls: a trap's roll has no creature behind it", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    promptRoll.mockReset().mockResolvedValue(d20(10));
    ruleset.value = "2024";
  });

  // Bug caught: the selected combatant's Poisoned or Exhaustion leaking into a trap's detection or save roll.
  it("keeps only the DM's mode, whatever the selected combatant suffers", async () => {
    const r = rolls(goblin([{ name: "Poisoned" }, { name: "Exhaustion", level: 3 }]), "advantage");
    await r.rollTrapD20(0, "Perception (Detection)");
    const args = promptRoll.mock.calls[0][0];
    expect(args).toMatchObject({ mode: "advantage", modifier: 0 });
    expect(args.modes).toBeUndefined();
    expect(args.reasons).toBeUndefined();
  });
});

describe("useRunnerRolls: the hidden mark", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    promptRoll.mockReset().mockResolvedValue(d20(10));
  });

  // Bug caught: the mark read when the banner is drawn, so it followed the switch instead of the roll.
  it("sets hidden from the silent option at the moment of the roll, for a d20, a trap d20 and damage", async () => {
    let silent = true;
    const store = useEncounterRunStore();
    store.combatants = [goblin()];
    const r = useRunnerRolls({ senderName: () => "Goblin", rollMode: ref("normal"), silent: () => silent, combatant: () => goblin() });
    await r.rollD20(abilityCheckAsk("dex", "DEX", 2));
    expect(r.lastCheck.value?.hidden).toBe(true);
    expect(promptRoll.mock.calls[0][0].silent).toBe(true);
    await r.rollTrapD20(3, "Trap");
    expect(r.lastCheck.value?.hidden).toBe(true);
    await r.rollActionDamage("1d6+2", "Bite");
    expect(r.lastCheck.value?.hidden).toBe(true);
    silent = false;
    expect(r.lastCheck.value?.hidden).toBe(true);
    await r.rollTrapD20(3, "Trap");
    expect(r.lastCheck.value?.hidden).toBe(false);
  });
});
