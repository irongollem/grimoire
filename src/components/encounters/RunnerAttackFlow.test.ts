// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RunnerAttackFlow from "./RunnerAttackFlow.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";
import type { AttackStructure, StatBlockEntry } from "@/types/statBlock.types";

vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2014") }) }));

function creature(id: string, extra: Partial<RunCombatant> = {}): RunCombatant {
  return {
    instance_id: id, type: "monster", name: id, faction_id: "enemy", initiative: 10, hp: 30, max_hp: 30, ac: "12",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, ...extra,
  };
}

const bow: AttackStructure = { delivery: "ranged", bonus: 4, range: { normal: 80, long: 320 }, hit: [{ dice: "1d6+2", type: "piercing" }] };
const entry: StatBlockEntry = { name: "Shortbow", description: "", structured: { kind: "attack", source: "manual", attack: bow } };

// A feature whose advantage waits on the attack being a spell attack, which the fight does not state: it is offered, not applied.
const spellSight = { feature: { id: "ss", name: "Spell Sight" }, classLevel: 1, mechanics: { passive: [{ kind: "d20_mode", test: { roll: "attack", with: "spell" }, mode: "advantage" }] } };

function mountFlow(attack: AttackStructure = bow, dmMode: "normal" | "advantage" = "normal", features: unknown[] = [], silent = false, rolled: unknown = null) {
  const store = useEncounterRunStore();
  const resolution = { armorClassFor: () => 12, creatureFor: (c: RunCombatant) => (c.instance_id === "archer" ? { features } : {}), resolveAttack: vi.fn().mockResolvedValue(rolled) };
  const wrapper = mount(RunnerAttackFlow, {
    props: { attacker: store.combatants[0], entry: { ...entry, structured: { ...entry.structured, attack } }, attack, resolution: resolution as never, dmMode, silent },
    global: { stubs: { RunnerResolveTargets: true, RunnerAttackOutcome: true, RunnerSaveFlow: true, RunnerDamageAmounts: true, RunnerAppliedLine: true } },
  });
  return { wrapper, resolution };
}

describe("RunnerAttackFlow: the ranged-attack rules", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    const store = useEncounterRunStore();
    store.combatants = [
      creature("archer", { position: { x: 0, y: 0 }, initiative: 15 }),
      creature("hero", { faction_id: "players", type: "player", position: { x: 4, y: 0 } }),
    ];
  });

  it("says before the roll that a foe within 5 feet of the archer gives disadvantage", () => {
    // PHB 2014 ch. 9 "Ranged Attacks in Close Combat". Bug caught: the DM only learning of it from the roll, or never.
    const store = useEncounterRunStore();
    store.combatants.push(creature("guard", { faction_id: "players", position: { x: 1, y: 0 } }));
    const { wrapper } = mountFlow();
    expect(wrapper.get("[data-testid='attack-mode']").text()).toContain("Disadvantage");
    expect(wrapper.get("[data-testid='attack-mode']").text()).toContain("Ranged attack with an enemy within 5 ft");
  });

  it("says before the roll that a target beyond the normal range gives disadvantage", () => {
    // PHB 2014 ch. 9 "Long Range": 80 ft normal, the target is 100 ft off. Bug caught: long range never shown.
    useEncounterRunStore().combatants[1].position = { x: 20, y: 0 };
    const { wrapper } = mountFlow();
    expect(wrapper.get("[data-testid='attack-mode']").text()).toContain("Long range");
  });

  it("shows nothing inside the normal range with nobody beside the archer", () => {
    // Bug caught: disadvantage on every ranged attack.
    const { wrapper } = mountFlow();
    expect(wrapper.find("[data-testid='attack-mode']").exists()).toBe(false);
  });

  it("cancels the DM's advantage against the computed disadvantage and still shows nothing odd", () => {
    // PHB 2014 ch. 9 "Advantage and Disadvantage": one of each cancels. Bug caught: the DM's advantage winning outright.
    useEncounterRunStore().combatants[1].position = { x: 20, y: 0 };
    const { wrapper } = mountFlow(bow, "advantage");
    expect(wrapper.find("[data-testid='attack-mode']").exists()).toBe(false);
  });

  it("hands the facts to the roll itself", async () => {
    // Bug caught: the panel showing disadvantage while the roll was made without it.
    useEncounterRunStore().combatants[1].position = { x: 20, y: 0 };
    const { wrapper, resolution } = mountFlow();
    await wrapper.get("[data-testid='roll-attack']").trigger("click");
    expect(resolution.resolveAttack).toHaveBeenCalledWith(expect.objectContaining({ longRange: true, hostileWithinFiveFeetOfAttacker: false }));
  });

  it("applies nothing to a melee attack", () => {
    // Bug caught: a claw rolled with disadvantage because a foe stands beside it.
    const store = useEncounterRunStore();
    store.combatants.push(creature("guard", { faction_id: "players", position: { x: 1, y: 0 } }));
    const claw: AttackStructure = { delivery: "melee", bonus: 4, reach: 5, hit: [{ dice: "1d6", type: "slashing" }] };
    const { wrapper } = mountFlow(claw);
    expect(wrapper.find("[data-testid='attack-mode']").exists()).toBe(false);
  });
});

describe("RunnerAttackFlow: offers the DM may accept", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useEncounterRunStore().combatants = [
      creature("archer", { position: { x: 0, y: 0 }, initiative: 15 }),
      creature("hero", { faction_id: "players", type: "player", position: { x: 4, y: 0 } }),
      creature("mage", { faction_id: "players", type: "player", position: { x: 5, y: 0 } }),
    ];
  });

  // Bug caught: an effect waiting on an unstated fact silently dropped, so the DM never learns it might apply.
  it("lists an effect that waits on an unstated fact as a tick before the roll, and applies nothing yet", () => {
    const { wrapper } = mountFlow(bow, "normal", [spellSight]);
    expect(wrapper.get("[data-testid='attack-offers']").text()).toContain("Spell Sight");
    expect(wrapper.find("[data-testid='attack-mode']").exists()).toBe(false);
  });

  // Bug caught: a ticked offer shown but never reaching the roll, or vanishing from the list the moment it is accepted.
  it("joins the ticked offer to the pre-roll and to the roll itself, and keeps it listed", async () => {
    const { wrapper, resolution } = mountFlow(bow, "normal", [spellSight]);
    await wrapper.get("[data-testid='attack-offers'] input").setValue(true);
    expect(wrapper.get("[data-testid='attack-mode']").text()).toContain("Advantage");
    expect(wrapper.find("[data-testid='attack-offers']").exists()).toBe(true);
    await wrapper.get("[data-testid='roll-attack']").trigger("click");
    expect(resolution.resolveAttack.mock.calls[0][0].accepted).toHaveLength(1);
  });

  // Bug caught: a tick made for one target carrying over to the next.
  it("clears the ticks when the target changes", async () => {
    const { wrapper } = mountFlow(bow, "normal", [spellSight]);
    await wrapper.get("[data-testid='attack-offers'] input").setValue(true);
    await wrapper.findComponent({ name: "RunnerResolveTargets" }).vm.$emit("update:modelValue", ["mage"]);
    expect(wrapper.find("[data-testid='attack-mode']").exists()).toBe(false);
  });

  it("offers nothing to a creature that holds no such feature", () => {
    expect(mountFlow().wrapper.find("[data-testid='attack-offers']").exists()).toBe(false);
  });

  // Bug caught: the pre-roll read off the attacker as it was when the panel opened, so a condition added since never showed.
  it("reads the attacker's conditions as the fight holds them now", async () => {
    const { wrapper } = mountFlow();
    expect(wrapper.find("[data-testid='attack-mode']").exists()).toBe(false);
    useEncounterRunStore().applyCondition("archer", { name: "Poisoned" });
    await wrapper.vm.$nextTick();
    expect(wrapper.get("[data-testid='attack-mode']").text()).toContain("Poisoned");
  });
});

describe("RunnerAttackFlow: the weapon's own magic (#1359)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useEncounterRunStore().combatants = [creature("archer", { position: { x: 0, y: 0 }, initiative: 15 }), creature("hero", { faction_id: "players", type: "player", position: { x: 4, y: 0 } })];
  });
  const magicalTicked = (wrapper: ReturnType<typeof mountFlow>["wrapper"]): boolean => {
    const box = wrapper.findAll("input[type='checkbox']").find((b) => b.element.parentElement?.textContent?.includes("Magical"));
    if (box === undefined) throw new Error("no Magical checkbox");
    return (box.element as HTMLInputElement).checked;
  };

  // PHB 2014 ch. 9 "Damage Resistance": a magic weapon's damage counts as magical. Bug caught: the DM having to tick Magical by hand for every swing of a +1 sword.
  it("starts Magical ticked for a magical weapon and unticked for a plain one", () => {
    const magic = mountFlow({ ...bow, weapon: { magical: true, critFrom: 20, extra: [] } }).wrapper;
    expect(magicalTicked(magic)).toBe(true);
    const plain = mountFlow({ ...bow, weapon: { magical: false, critFrom: 20, extra: [] } }).wrapper;
    expect(magicalTicked(plain)).toBe(false);
  });
});

describe("RunnerAttackFlow: the hidden mark", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useEncounterRunStore().combatants = [creature("archer", { initiative: 15 }), creature("hero", { faction_id: "players", type: "player" })];
  });
  const miss = () => ({ hit: false, critical: false, mode: "normal", reasons: [] as string[], target: useEncounterRunStore().combatants[1] });

  // Bug caught: the mark read live from the switch, so flipping it back after a hidden roll wiped the mark (or flipping it on tagged a posted roll).
  it("tags an attack rolled hidden and keeps the tag when the switch is turned back", async () => {
    const { wrapper } = mountFlow(bow, "normal", [], true, miss());
    await wrapper.get("[data-testid='roll-attack']").trigger("click");
    await vi.waitFor(() => expect(wrapper.find("[data-testid='hidden-tag']").exists()).toBe(true));
    await wrapper.setProps({ silent: false });
    expect(wrapper.find("[data-testid='hidden-tag']").exists()).toBe(true);
  });

  it("does not tag an attack that was posted, even if the switch is turned on afterwards", async () => {
    const { wrapper } = mountFlow(bow, "normal", [], false, miss());
    await wrapper.get("[data-testid='roll-attack']").trigger("click");
    await vi.waitFor(() => expect(wrapper.find("[data-testid='attack-mode']").exists()).toBe(false));
    await wrapper.setProps({ silent: true });
    expect(wrapper.find("[data-testid='hidden-tag']").exists()).toBe(false);
  });
});
