import { useCampaignGrants } from "@/composables/features/useGrantedClassFeatures";
import { memberD20Extras, wornForm } from "@/composables/encounters/runnerD20";
import { useWornGear } from "@/composables/party/useWornGear";
import { useCarryBurden } from "@/composables/party/useCarryBurden";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { combatantSpeeds } from "@/rules/fight/combatantSpeeds";
import type { CreatureSpeeds } from "@/rules/fight/creatureSpeed";
import type { Companion } from "@/types/companion.types";
import type { RunCombatant } from "@/types/encounter.types";
import type { Monster } from "@/types/monster.types";
import type { NpcListRow } from "@/types/npc.types";
import type { PartyMember } from "@/types/party.types";

/**
 * How fast a combatant is right now: what `combatantSpeeds` makes of its stat block, sheet or Wild Shape form, its conditions
 * and, for a character, the features and worn gear the party screens already hold (never a read of its own). Read in a computed it
 * updates when they arrive; until then a character shows its base and its conditions only.
 */
export function useCombatantSpeeds(sources: {
  members: () => readonly PartyMember[];
  /** The stat blocks on the board, a Wild Shape form's included; a screen with none loaded (a player's phone) passes none, and a shaped character's speed is then unknown. */
  monsters: () => readonly Monster[];
  npcs: () => readonly NpcListRow[];
  companions?: () => readonly Companion[];
}) {
  const grants = useCampaignGrants();
  const { wornGearFor, isReady: gearReady } = useWornGear();
  const { burdenFor } = useCarryBurden();
  const { ruleset } = useTableRuleset();

  /** Null when nothing on the board says its speed. */
  function speedsOf(c: RunCombatant): CreatureSpeeds | null {
    const all = sources.members();
    const member = c.party_member_id === undefined ? undefined : all.find((m) => m.id === c.party_member_id);
    const granted = member === undefined ? undefined : grants.grantedFor(member);
    const extras =
      member === undefined || !grants.ready.value
        ? {}
        : memberD20Extras(member, granted, wornForm(c, sources.monsters()), { worn: wornGearFor(member.id), ready: gearReady.value, burden: burdenFor(member, granted === undefined ? [] : engineFeaturesOf(granted)) });
    return combatantSpeeds(c, { monsters: sources.monsters(), npcs: sources.npcs(), members: all, companions: sources.companions?.() }, { extras, ruleset: ruleset.value });
  }

  /** The walking speed in feet, or null: what a move budget and the Dash colouring are measured against. */
  function walkingFeetOf(c: RunCombatant): number | null {
    const speeds = speedsOf(c);
    return speeds === null ? null : speeds.speeds.walk;
  }

  return { speedsOf, walkingFeetOf };
}
