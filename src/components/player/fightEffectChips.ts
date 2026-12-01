import type { RunCombatant } from "@/types/encounter.types";

/** What a fight effect on a combatant reads as for someone who is not the DM, or null when it reads as nothing at all. */
export interface FightEffectChip {
  id: string;
  label: string;
}

/**
 * The chips a player's list shows for what the fight's events have put on a combatant (#911 wave 7). An event whose name the players
 * may not read comes with no label: it stays out of everyone's rows, except the character it is on, who is told something is
 * going on ("Something in this fight") and nothing more.
 */
export function fightEffectChips(combatant: Pick<RunCombatant, "fight_effects">, isOwn: boolean): FightEffectChip[] {
  const out: FightEffectChip[] = [];
  for (const fx of combatant.fight_effects ?? []) {
    const label = typeof fx.label === "string" ? fx.label.trim() : "";
    if (label === "" || fx.shown === false) {
      if (isOwn) out.push({ id: fx.id, label: "Something in this fight" });
      continue;
    }
    out.push({ id: fx.id, label });
  }
  return out;
}
