import { useCampaignGrants } from "@/composables/features/useGrantedClassFeatures";
import { memberD20Extras, wornForm } from "@/composables/encounters/runnerD20";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { D20Extras } from "@/rules/d20";
import type { RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";

/**
 * What the rules know of a party-side combatant besides its conditions, for a roll made outside the action resolver (the
 * initiative roll, #911 wave 4): its features, level, proficiency bonus and scores, the beast's STR, DEX and CON in a Wild Shape
 * form. Resolves once the campaign's grants have loaded, so a roll is never scored on a half-loaded answer; `{}` for a
 * creature that is not a party member.
 */
export function useCombatantExtras(members: () => readonly PartyMember[] | undefined) {
  const store = useEncounterRunStore();
  const grants = useCampaignGrants();

  async function extrasFor(c: RunCombatant): Promise<D20Extras> {
    if (!c.party_member_id) return {};
    const member = (members() ?? []).find((m) => m.id === c.party_member_id);
    if (!member) return {};
    await grants.settled();
    return memberD20Extras(member, grants.grantedFor(member), wornForm(c, store.availableMonsters));
  }

  return { extrasFor };
}
