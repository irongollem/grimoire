// Who is surprised when a fight begins (#1437). Pure and edge-importable: `encounter-command` marks them as it starts
// combat.

import type { RunCombatant } from "../../types/encounter.types.ts";
import { enemyFactionIds, type FactionSides } from "./sides.ts";

/** The party is the heroes and their allies; the enemies are whoever is hostile to them. Neutrals are neither. */
export type SurpriseSide = "party" | "enemies";

export const SURPRISE_SIDES: readonly SurpriseSide[] = ["party", "enemies"];
const PARTY_FACTIONS = new Set(["players", "ally"]);

/** Who still has to be marked surprised. A combatant the DM already marked is left out, so marking never lifts a mark. */
export function toSurprise(
  combatants: readonly Pick<RunCombatant, "instance_id" | "faction_id" | "surprised">[],
  factions: FactionSides,
  sides: readonly SurpriseSide[],
): string[] {
  const enemies = enemyFactionIds(factions);
  return combatants
    .filter((c) => !c.surprised)
    .filter((c) => (sides.includes("party") && PARTY_FACTIONS.has(c.faction_id)) || (sides.includes("enemies") && enemies.has(c.faction_id)))
    .map((c) => c.instance_id);
}
