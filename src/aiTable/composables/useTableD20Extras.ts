import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { useJackOfAllTrades } from "@/composables/party/useJackOfAllTrades";
import { levelsSpent } from "@/lib/party/classLabel";
import type { D20Extras } from "@/rules/d20";
import { activeToggles } from "@/rules/features/characterFeatures";
import type { PartyMember } from "@/types/party.types";

/**
 * What the played character brings to a d20 beyond its conditions: the features its classes grant, its level (the levels
 * its class rows spend), proficiency bonus and scores. Null until the grants and the class rows have loaded: a roll
 * composed without them would miss a feature's advantage or an effect that scales with level.
 */
export function useTableD20Extras(member: MaybeRefOrGetter<PartyMember | null | undefined>) {
  const { jack } = useJackOfAllTrades(member);
  const classes = useCharacterClasses(computed(() => toValue(member)?.id ?? null));
  return computed<D20Extras | null>(() => {
    const m = toValue(member);
    if (!m || classes.data.value === undefined) return null;
    return {
      features: jack.value.features,
      level: levelsSpent(classes.data.value),
      proficiencyBonus: m.proficiency_bonus,
      toggles: [...activeToggles(m.class_choices)],
      abilityScores: { str: m.str, dex: m.dex, con: m.con, int: m.int, wis: m.wis, cha: m.cha },
    };
  });
}
