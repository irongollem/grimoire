import { atTheirMaximum } from "@/rules/hpMax";
import type { RulesetKey } from "@/types/ruleset.types";
import type { FactionDef, RunCombatant } from "@/types/encounter.types";
import { healthWord } from "@/lib/encounters/healthWord";
import { areHostile } from "@/rules/fight/sides";
import { hiddenFromPlayers } from "@/rules/fight/stances";

export type SeenHealth =
  | { kind: "numbers"; hp: number; maxHp: number }
  | { kind: "word"; word: string };

export interface SeenCombatant {
  instanceId: string;
  name: string;
  isYou: boolean;
  side: "you" | "foe" | "other";
  health: SeenHealth;
  /** A party member the AI plays: the party knows its own, so they show as numbers, and the roster says they act alone. */
  ally?: true;
}

/**
 * The fight as the player's character sees it: their own hit points as numbers, everyone else as a word.
 * A hidden creature is not in the list at all; an unseen one is only "???". Order is kept.
 */
export function asThePlayerSees(
  combatants: readonly RunCombatant[],
  playedInstanceId: string,
  factions: readonly Pick<FactionDef, "id" | "hostile_to">[],
  ruleset: RulesetKey,
): SeenCombatant[] {
  const played = combatants.find((c) => c.instance_id === playedInstanceId);
  const seen: SeenCombatant[] = [];
  // Hit points are read against each maximum with its own conditions on it (2014 Exhaustion 4 halves it).
  for (const c of atTheirMaximum(combatants, ruleset)) {
    if (c.reveal_state === "hidden") continue;
    // A foe that took the Hide action is left out until it is found (#1021 row 13).
    if (hiddenFromPlayers(c)) continue;
    const isYou = c.instance_id === playedInstanceId;
    const side: SeenCombatant["side"] = isYou
      ? "you"
      : played !== undefined && areHostile(factions, played.faction_id, c.faction_id)
        ? "foe"
        : "other";
    const ally = !isYou && side === "other" && c.type === "player" && c.party_member_id !== undefined && c.party_member_id !== null && played !== undefined && c.faction_id === played.faction_id;
    if (c.reveal_state === "unseen") {
      seen.push({ instanceId: c.instance_id, name: "???", isYou, side, health: { kind: "word", word: "Unknown" } });
      continue;
    }
    seen.push({
      instanceId: c.instance_id,
      name: c.name,
      isYou,
      side,
      ...(ally ? { ally: true as const } : {}),
      health: isYou || ally ? { kind: "numbers", hp: c.hp, maxHp: c.max_hp } : { kind: "word", word: healthWord(c.hp, c.max_hp) },
    });
  }
  return seen;
}
