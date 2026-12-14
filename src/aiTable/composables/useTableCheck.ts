import { d20GearOf } from "@/composables/party/d20Gear";
import { useWornGear } from "@/composables/party/useWornGear";
import { useCarryBurden } from "@/composables/party/useCarryBurden";
import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { useJackOfAllTrades } from "@/composables/party/useJackOfAllTrades";
import { useWildshapeForm } from "@/composables/party/useWildshapeForm";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { checkBonus, DEATH_SAVE, type CheckBonus } from "@/aiTable/lib/checkBonus";
import type { RollAsk } from "@/aiTable/lib/soloTypes";
import { characterScores } from "@/rules/armorClass";
import { levelsSpent } from "@/lib/party/classLabel";
import type { PartyMember } from "@/types/party.types";

/**
 * What the played character adds to the roll the table asked for, from the sheet's own rules (`checkBonus`). Null
 * until the character, its class rows and its worn gear have loaded: Jack of All Trades and a ring hang on them, and a bonus shown short for
 * a moment is a number the player would roll on.
 */
export function useTableCheck(member: MaybeRefOrGetter<PartyMember | null | undefined>, ask: MaybeRefOrGetter<RollAsk | typeof DEATH_SAVE | null>) {
  const { ruleset } = useTableRuleset();
  const { activeWildshape, beastMonster } = useWildshapeForm(member);
  const { jack } = useJackOfAllTrades(member);
  const { wornGearFor, isReady: gearReady } = useWornGear();
  const { burdenFor } = useCarryBurden();
  const classes = useCharacterClasses(computed(() => toValue(member)?.id ?? null));

  return computed<CheckBonus | null>(() => {
    const m = toValue(member);
    const asked = toValue(ask);
    if (!m || asked === null || asked === undefined || classes.data.value === undefined || !gearReady.value) return null;
    // What the worn gear and held features set or raise, then a Wild Shape form's Str, Dex and Con over them.
    const form = activeWildshape.value !== null ? (beastMonster.value?.stat_block ?? null) : null;
    const scores = characterScores(m, { worn: wornGearFor(m.id), features: jack.value.features, form });
    return checkBonus(asked, { member: m, scores, jack: jack.value, level: levelsSpent(classes.data.value), ruleset: ruleset.value, gear: d20GearOf(wornGearFor(m.id), { ready: true, shaped: activeWildshape.value !== null, burden: burdenFor(m, jack.value.features) }) });
  });
}
