// How fast a combatant is, as the fight asks it: the base its stat block, its sheet or its Wild Shape form gives, then
// what the rule engine finds on it (`creatureSpeeds`). One answer for the browser's runner, the AI table and the fight
// server. Pure and edge-importable (relative `.ts` imports only).
import type { Companion } from "../../types/companion.types.ts";
import type { RunCombatant } from "../../types/encounter.types.ts";
import type { Monster } from "../../types/monster.types.ts";
import type { NpcListRow } from "../../types/npc.types.ts";
import type { PartyMember } from "../../types/party.types.ts";
import type { RulesetKey } from "../../types/ruleset.types.ts";
import type { D20Extras } from "../d20.ts";
import { withFightEffects } from "./fightEffects.ts";
import { creatureSpeeds, memberBaseSpeeds, printedSpeeds, type BaseSpeeds, type CreatureSpeeds, type OriginSpeeds } from "./creatureSpeed.ts";

/** A party member as the speed reads it. `origin_grants` is absent where the caller did not read it: the species' other movements are then unknown, the walk is still the member's own. */
export type SpeedMember = Pick<PartyMember, "id" | "speed"> & { origin_grants?: { species: OriginSpeeds | null } };

export interface SpeedSources {
  monsters: readonly Pick<Monster, "id" | "stat_block">[];
  npcs: readonly Pick<NpcListRow, "id" | "stat_block">[];
  members: readonly SpeedMember[];
  /** A screen that has not read the companions passes none, and a companion's speed is then unknown. */
  companions?: readonly Pick<Companion, "id" | "stat_block">[];
}

/** The base a combatant starts from, or null when nothing on the board says. A wild-shaped character starts from the form's block, never its own sheet. */
function baseOf(c: RunCombatant, sources: SpeedSources): BaseSpeeds | null {
  if (c.wildshape) return printedSpeeds(sources.monsters.find((m) => m.id === c.wildshape?.monster_id)?.stat_block?.speed);
  if (c.party_member_id) {
    const member = sources.members.find((m) => m.id === c.party_member_id);
    if (member === undefined) return null;
    return memberBaseSpeeds(member.speed, member.origin_grants === undefined ? null : member.origin_grants.species);
  }
  if (c.monster_id) return printedSpeeds(sources.monsters.find((m) => m.id === c.monster_id)?.stat_block?.speed);
  if (c.npc_id) return printedSpeeds(sources.npcs.find((n) => n.id === c.npc_id)?.stat_block?.speed);
  if (c.companion_id) return printedSpeeds(sources.companions?.find((x) => x.id === c.companion_id)?.stat_block?.speed);
  return c.stat_block ? printedSpeeds(c.stat_block.speed) : null;
}

/**
 * The speeds of a combatant with its own conditions on them (a Grappled creature stands at 0), or null when nothing says its
 * base: the move counter then shows feet only, with no Dash colouring, and never guesses a speed. `extras` is what the caller
 * knows of the creature besides its conditions (`memberD20Extras`: features, worn gear, scores); `{}` for one it knows nothing of.
 */
export function combatantSpeeds(c: RunCombatant, sources: SpeedSources, input: { extras: D20Extras; ruleset: RulesetKey }): CreatureSpeeds | null {
  const base = baseOf(c, sources);
  if (base === null) return null;
  return creatureSpeeds({ base, creature: withFightEffects({ ...input.extras, conditions: c.conditions }, c), ruleset: input.ruleset });
}
