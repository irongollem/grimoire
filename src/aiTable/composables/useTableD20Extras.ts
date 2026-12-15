import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { useJackOfAllTrades } from "@/composables/party/useJackOfAllTrades";
import { useWildshapeForm } from "@/composables/party/useWildshapeForm";
import { useWornGear } from "@/composables/party/useWornGear";
import { useCarryBurden } from "@/composables/party/useCarryBurden";
import { levelsSpent } from "@/lib/party/classLabel";
import { d20GearOf } from "@/composables/party/d20Gear";
import { characterScores } from "@/rules/armorClass";
import { ruleExtrasOf } from "@/rules/ruleEffects";
import type { D20Extras } from "@/rules/d20";
import { activeToggles } from "@/rules/features/characterFeatures";
import type { PartyMember } from "@/types/party.types";

/**
 * What the played character brings to a d20 beyond its conditions: the features its classes grant, its level (the levels
 * its class rows spend), proficiency bonus and scores. Null until the grants, the class rows and the worn gear have loaded: a roll
 * composed without them would miss a feature's advantage or an effect that scales with level. What the worn gear does joins as
 * `items` and `wearing` (none while a Wild Shape form is worn), so a Ring of Protection counts once, in the engine's answer.
 */
export function useTableD20Extras(member: MaybeRefOrGetter<PartyMember | null | undefined>) {
  const { jack } = useJackOfAllTrades(member);
  const { activeWildshape, beastMonster } = useWildshapeForm(member);
  const { wornGearFor, isReady: gearReady } = useWornGear();
  const { burdenFor } = useCarryBurden();
  const classes = useCharacterClasses(computed(() => toValue(member)?.id ?? null));
  return computed<D20Extras | null>(() => {
    const m = toValue(member);
    if (!m || classes.data.value === undefined || !gearReady.value) return null;
    return {
      features: jack.value.features,
      level: levelsSpent(classes.data.value),
      proficiencyBonus: m.proficiency_bonus,
      toggles: [...activeToggles(m.class_choices)],
      abilityScores: characterScores(m, { worn: wornGearFor(m.id), features: jack.value.features, form: activeWildshape.value !== null ? (beastMonster.value?.stat_block ?? null) : null }),
      // A DM's ruling for the next roll is read too: the card shows it and claims it, and the attack drops what the card did not win (`claimedExtras`).
      ...ruleExtrasOf(m.rule_effects, { nextRoll: true }),
      ...d20GearOf(wornGearFor(m.id), { ready: true, shaped: activeWildshape.value !== null, burden: burdenFor(m, jack.value.features) }),
    };
  });
}
