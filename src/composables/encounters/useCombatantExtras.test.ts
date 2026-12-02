import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { Monster } from "@/types/monster.types";
import type { PartyMember } from "@/types/party.types";
import type { RunCombatant } from "@/types/encounter.types";
import { useEncounterRunStore } from "@/stores/encounterRun";

const gate = { value: Promise.resolve() as Promise<void> };
vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());
vi.mock("@/composables/features/useGrantedClassFeatures", () => ({
  useCampaignGrants: () => ({ grantedFor: () => [], settled: () => gate.value }),
}));

const gear = vi.hoisted(() => ({ ready: undefined as unknown as { value: boolean } }));
vi.mock("@/composables/party/useWornGear", async () => {
  const { ref } = await import("vue");
  gear.ready = ref(true);
  return { useWornGear: () => ({ wornGearFor: () => [], isReady: gear.ready }) };
});

import { useCombatantExtras } from "./useCombatantExtras";

const pm = { id: "pm", class_choices: {}, level: 5, unspent_levels: 0, proficiency_bonus: 3, str: 8, dex: 14, con: 12, int: 10, wis: 10, cha: 10 } as PartyMember;
const pc = (over: Partial<RunCombatant> = {}) => ({ instance_id: "pc", type: "player", party_member_id: "pm", conditions: [], ...over }) as RunCombatant;

describe("useCombatantExtras", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    gate.value = Promise.resolve();
  });

  // Bug caught: a monster or an unknown member given a character's numbers.
  it("answers nothing for a creature that is not a party member", async () => {
    const { extrasFor } = useCombatantExtras(() => [pm]);
    expect(await extrasFor(pc({ type: "monster", party_member_id: undefined }))).toEqual({});
    expect(await extrasFor(pc({ party_member_id: "other" }))).toEqual({});
  });

  // Bug caught: initiative scored on half-loaded grants.
  it("waits for the grants before it answers", async () => {
    let release: () => void = () => {};
    gate.value = new Promise<void>((resolve) => { release = resolve; });
    const pending = useCombatantExtras(() => [pm]).extrasFor(pc());
    let done = false;
    void pending.then(() => { done = true; });
    await Promise.resolve();
    expect(done).toBe(false);
    release();
    expect(await pending).toMatchObject({ level: 5, proficiencyBonus: 3 });
  });

  // Bug caught: initiative rolled before the inventory lands, so an item's bonus is missed.
  it("waits for the worn gear before it answers", async () => {
    gear.ready.value = false;
    const pending = useCombatantExtras(() => [pm]).extrasFor(pc());
    let done = false;
    void pending.then(() => { done = true; });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(done).toBe(false);
    gear.ready.value = true;
    expect(await pending).toMatchObject({ level: 5 });
  });

  // Bug caught: a wild-shaped druid's initiative reading the druid's own Dexterity.
  it("reads the worn beast's scores", async () => {
    const bear = { id: "bear", stat_block: { str: 19, dex: 10, con: 14 } } as unknown as Monster;
    useEncounterRunStore().availableMonsters = [bear];
    const extras = await useCombatantExtras(() => [pm]).extrasFor(pc({ wildshape: { monster_id: "bear" } as never }));
    expect(extras.abilityScores).toMatchObject({ str: 19, dex: 10, con: 14, wis: 10 });
  });
});
