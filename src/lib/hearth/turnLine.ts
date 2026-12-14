import { sortCombatantsByInitiative } from "@/rules/combatantSort";
import { nextTurnIndex } from "@/rules/turnOrder";
import type { EncounterState } from "@/types/encounter.types";

export interface CombatTurnLine {
  round: number;
  status: "your-turn" | "up-next" | "waiting";
}

type TurnState = Pick<
  EncounterState,
  "is_running" | "current_round" | "active_combatant_index" | "active_combatant_instance_id" | "combatants_live"
>;

/**
 * "Where am I in the fight" for the Hearth, with PlayerEncounterPanel's rules:
 * the canonical initiative sort and the same active-combatant lookup (instance id
 * first, then the index into the sorted list). It names nobody, so a hidden
 * monster cannot be given away here.
 */
export function combatTurnLine(
  state: TurnState | null | undefined,
  myPartyMemberId: string | null | undefined,
): CombatTurnLine | null {
  if (!state || !state.is_running) return null;
  const round = state.current_round;

  const sorted = sortCombatantsByInitiative(state.combatants_live);
  const activeId = state.active_combatant_instance_id;
  const active = activeId
    ? (sorted.find((c) => c.instance_id === activeId) ?? null)
    : (sorted[state.active_combatant_index] ?? null);

  const myIdx = myPartyMemberId ? sorted.findIndex((c) => c.party_member_id === myPartyMemberId) : -1;
  if (myIdx === -1) return { round, status: "waiting" };

  const mine = sorted[myIdx];
  if (active?.instance_id === mine.instance_id) return { round, status: "your-turn" };
  const activeIdx = active ? sorted.indexOf(active) : -1;
  const isNext = activeIdx !== -1 && nextTurnIndex(sorted, activeIdx, round)?.sortedIndex === myIdx;
  return { round, status: isNext ? "up-next" : "waiting" };
}
