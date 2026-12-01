import { computed, type ComputedRef } from "vue";
import { useParty } from "@/composables/party/useParty";
import { useMembersSpeciesFeatures } from "@/composables/features/useSpeciesGrants";
import { ruleExtrasOf } from "@/rules/ruleEffects";
import { characterSenses, type CharacterSenses } from "@/rules/characterSenses";

/**
 * The senses of every party member the caller can read, from one species lookup. Returns a function from a
 * combatant's `party_member_id` to that member's senses; null for an unknown or unreadable member (the caller then
 * assumes no senses).
 */
export function usePartySenses(): ComputedRef<(partyMemberId: string | null | undefined) => CharacterSenses | null> {
  const { data: party } = useParty();
  const featuresOf = useMembersSpeciesFeatures(() => party.value ?? []);
  return computed(() => {
    const members = new Map((party.value ? party.value : []).map((m) => [m.id, m]));
    return (partyMemberId) => {
      const member = partyMemberId ? members.get(partyMemberId) : undefined;
      if (!member) return null;
      return characterSenses({ features: featuresOf.value(member), ruleset: member.ruleset, senses: member.senses, rules: ruleExtrasOf(member.rule_effects).rules });
    };
  });
}
