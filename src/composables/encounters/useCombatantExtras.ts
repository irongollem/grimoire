import { useCampaignGrants } from "@/composables/features/useGrantedClassFeatures";
import { memberD20Extras, wornForm } from "@/composables/encounters/runnerD20";
import { gearSettled } from "@/composables/party/d20Gear";
import { useWornGear } from "@/composables/party/useWornGear";
import { useCarryBurden } from "@/composables/party/useCarryBurden";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { D20Extras } from "@/rules/d20";
import type { RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";

/**
 * What the rules know of a party-side combatant besides its conditions, for a roll made outside the action resolver (the
 * initiative roll, #911 wave 4): its features, level, proficiency bonus and scores, the beast's STR, DEX and CON in a Wild Shape
 * form. Resolves once the campaign's grants and worn gear have loaded, so a roll is never scored on a half-loaded answer; `{}` for a
 * creature that is not a party member.
 */
export function useCombatantExtras(members: () => readonly PartyMember[] | undefined) {
  const store = useEncounterRunStore();
  const grants = useCampaignGrants();
  const { wornGearFor, isReady: gearReady } = useWornGear();
  const { burdenFor } = useCarryBurden();

  async function extrasFor(c: RunCombatant): Promise<D20Extras> {
    if (!c.party_member_id) return {};
    const member = (members() ?? []).find((m) => m.id === c.party_member_id);
    if (!member) return {};
    await grants.settled();
    await gearSettled(gearReady);
    const granted = grants.grantedFor(member);
    return memberD20Extras(member, granted, wornForm(c, store.availableMonsters), { worn: wornGearFor(member.id), ready: gearReady.value, burden: burdenFor(member, granted === undefined ? [] : engineFeaturesOf(granted)) });
  }

  return { extrasFor };
}
