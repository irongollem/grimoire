import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RunCombatant } from "@/types/encounter.types";
import { NO_OCCLUDERS } from "@/lib/battlemap/occlusion";
import { useFlanking } from "./useFlanking";

const state = vi.hoisted(() => ({ on: null as unknown, combatants: [] as unknown[], occluders: null as unknown }));

vi.mock("@/composables/rules/useOptionalRules", async () => {
  const { ref } = await import("vue");
  state.on = ref(true);
  return { useIsRuleEnabled: () => state.on };
});
vi.mock("@/stores/encounterRun", () => ({
  useEncounterRunStore: () => ({
    get combatants() {
      return state.combatants;
    },
    factions: [
      { id: "p", hostile_to: ["m"] },
      { id: "m", hostile_to: ["p"] },
    ],
    get occluders() {
      return state.occluders;
    },
  }),
}));

const person = (id: string, faction: string, x: number): RunCombatant =>
  ({ instance_id: id, type: "monster", name: id, faction_id: faction, initiative: 10, hp: 10, max_hp: 10, ac: "12", conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, position: { x, y: 0 }, size: "medium" }) as RunCombatant;

describe("useFlanking", () => {
  const attacker = person("a", "p", 0);
  const enemy = person("e", "m", 1);
  const ally = person("b", "p", 2);

  beforeEach(() => {
    (state.on as { value: boolean }).value = true;
    state.combatants = [attacker, enemy, ally];
    state.occluders = NO_OCCLUDERS;
  });

  it("names the ally the fight shows opposite the attacker", () => {
    expect(useFlanking().flanking.flankingFor?.(attacker, enemy)).toEqual({ ally: "b" });
  });

  // Bug caught: the rule flag not read, so a table without Flanking rolled its melee attacks with advantage.
  it("says nothing at a table that does not play with the rule", () => {
    (state.on as { value: boolean }).value = false;
    expect(useFlanking().flanking.flankingFor?.(attacker, enemy)).toBeUndefined();
  });

  // Bug caught: with no map screen showing, its walls unread were taken as open ground, so an ally behind a wall gave advantage.
  it("offers the advantage to tick when the map's walls have not been read", () => {
    state.occluders = null;
    expect(useFlanking().flanking.flankingFor?.(attacker, enemy)).toBe("unknown");
  });

  it("offers the advantage to tick when a creature has no place on the map", () => {
    const { position: _position, ...unplaced } = attacker;
    expect(useFlanking().flanking.flankingFor?.(unplaced as RunCombatant, enemy)).toBe("unknown");
  });
});
