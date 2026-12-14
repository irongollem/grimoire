// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import type { Monster } from "@/types/monster.types";
import type { RunCombatant } from "@/types/encounter.types";

import RunnerMonsterPanel from "./RunnerMonsterPanel.vue";

const combatant = (over: Partial<RunCombatant> = {}): RunCombatant => ({
  instance_id: "ogre", type: "monster", name: "Ogre", faction_id: "enemy", initiative: 10, hp: 20, max_hp: 30, ac: "12",
  conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, ...over,
});
const ogre = (actions: unknown[]) => ({ id: "ogre", name: "Ogre", size: "large", monster_type: "giant", stat_block: { actions, speed: "30 ft.", defenses: { resistances: [], vulnerabilities: [], immunities: [], condition_immunities: [] } } }) as unknown as Monster;

function mountPanel(c: RunCombatant, m: Monster) {
  return mount(RunnerMonsterPanel, {
    props: { combatant: c, monster: m },
    global: { stubs: { RunnerRunForMe: { template: "<div data-testid='run-for-me' />" }, RunnerActionList: true, AbilityScoreTable: true, SpellcastingList: true, RunnerLegendaryActions: true } },
  });
}

describe("RunnerMonsterPanel run-for-me", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("fails if a creature with Actions is not offered Run this turn for me", () => {
    expect(mountPanel(combatant(), ogre([{ name: "Greatclub" }])).find("[data-testid=run-for-me]").exists()).toBe(true);
  });

  it("fails if a creature with no Actions is offered a turn the server cannot build", () => {
    expect(mountPanel(combatant(), ogre([])).find("[data-testid=run-for-me]").exists()).toBe(false);
  });

  it("fails if a party-side combatant is offered Run this turn for me", () => {
    expect(mountPanel(combatant({ type: "player" }), ogre([{ name: "Greatclub" }])).find("[data-testid=run-for-me]").exists()).toBe(false);
  });
});

describe("RunnerMonsterPanel order", () => {
  const block = {
    id: "ogre", name: "Ogre", size: "large", monster_type: "giant", alignment: "chaotic evil",
    stat_block: {
      str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7, senses: "darkvision 60 ft.", languages: "Common, Giant", speed: "40 ft.",
      skills: { perception: 2 },
      actions: [{ name: "Greatclub" }],
      defenses: { resistances: [], vulnerabilities: [{ types: ["fire"] }], immunities: [], condition_immunities: [] },
    },
  } as unknown as Monster;

  function mountFull() {
    return mount(RunnerMonsterPanel, {
      props: { combatant: combatant(), monster: block },
      global: { stubs: { RunnerRunForMe: true, RunnerActionList: { template: "<div data-testid='actions' />" }, SpellcastingList: true, RunnerLegendaryActions: true, AbilityScoreTable: { template: "<div data-testid='scores' />" } } },
    });
  }

  // Bug: scores, saves and skills folded behind a toggle, as if they were rarely needed.
  it("fails if scores, skills and defenses need a click to appear", () => {
    const w = mountFull();
    expect(w.find("[data-testid=scores]").exists()).toBe(true);
    expect(w.find(".detail-check-btn").exists()).toBe(true);
    expect(w.text()).toContain("Vulnerabilities");
    expect(w.find("[data-testid=panel-details-toggle]").exists()).toBe(false);
  });

  it("fails if the order is not scores, skills, defenses, actions, then senses, languages and alignment", () => {
    const w = mountFull();
    const html = w.html().replace(/\s+/g, "");
    const at = (needle: string) => html.indexOf(needle);
    const order = [at("data-testid=\"scores\""), at(">Perception<"), at(">Vulnerabilities<"), at('data-testid="actions"'), at(">Alignment<"), at(">Senses<"), at(">Languages<")];
    expect(order, html).not.toContain(-1);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});
