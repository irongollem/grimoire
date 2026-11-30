import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useMemberArmorClass } from "@/composables/party/useArmorClass";
import { useJackOfAllTrades } from "@/composables/party/useJackOfAllTrades";
import { useMemberHpMax } from "@/composables/party/useHpMax";
import { useWildshapeForm } from "@/composables/party/useWildshapeForm";
import { useHpDisplay } from "@/composables/player/useHpDisplay";
import { useCharacterD20 } from "@/composables/party/useCharacterRolls";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { characterSpeeds, speedLine } from "@/rules/fight/creatureSpeed";
import { effectiveAbilityScores } from "@/rules/characterChecks";
import { characterInitiativeSource, initiativeModifier } from "@/rules/initiative";
import { passiveScore } from "@/rules/skillCheck";
import type { PartyMember } from "@/types/party.types";

/**
 * The numbers a player reads off their character at a glance (AC, initiative,
 * speed, passive Perception, hit points), as they stand right now. While Wild
 * Shaped they are the form's: its AC, speeds and hit points (a 2024 form
 * keeps the character's own, `beast_hp` is null) and its DEX for initiative. The
 * hit point maximum is the rules' answer too (`useMemberHpMax`: hit dice plus what features and gear add), and the current
 * hit points shown never pass it. The
 * speed is the rules' answer (`characterSpeeds`): Fast Movement, heavy armor's
 * penalty and conditions are in it, and the form's own speeds replace the character's.
 * Shared by both Hearth cards so the two can never disagree.
 */
export function useMemberVitals(member: MaybeRefOrGetter<PartyMember>) {
  const { activeWildshape: wildshape, beastMonster } = useWildshapeForm(member);
  const { jack } = useJackOfAllTrades(member);
  const { ac } = useMemberArmorClass(member);

  const scores = computed(() =>
    effectiveAbilityScores(toValue(member), {
      active: wildshape.value !== null,
      statBlock: beastMonster.value?.stat_block,
    }),
  );

  const armorClass = computed(() => wildshape.value?.beast_ac ?? ac.value);
  const initiative = computed(() => initiativeModifier(characterInitiativeSource(toValue(member), jack.value)));
  const { rolls } = useCharacterD20(member);
  const { ruleset } = useTableRuleset();
  const speed = computed(() => {
    const m = toValue(member);
    return speedLine(
      characterSpeeds({
        member: m,
        form: wildshape.value ? { speed: beastMonster.value?.stat_block?.speed } : null,
        creature: rolls.creature(),
        ruleset: ruleset.value,
      }),
    );
  });
  const passivePerception = computed(() =>
    passiveScore(toValue(member), "perception", jack.value, wildshape.value ? scores.value : undefined),
  );

  const { hp: memberHp } = useMemberHpMax(member);
  const current = computed(() => wildshape.value?.beast_hp ?? memberHp.value.current);
  const max = computed(() => wildshape.value?.beast_max_hp ?? memberHp.value.max);
  const temp = computed(() => toValue(member).temp_hp);
  const { hpColor: textClass, hpBarColor: barClass } = useHpDisplay(current, max);
  const pct = computed(() => (max.value > 0 ? Math.min(100, Math.max(0, (current.value / max.value) * 100)) : 0));
  const tempPct = computed(() => (max.value > 0 ? Math.min(100 - pct.value, (temp.value / max.value) * 100) : 0));

  return {
    wildshape,
    beastMonster,
    armorClass,
    initiative,
    speed,
    passivePerception,
    hp: computed(() => ({
      current: current.value,
      max: max.value,
      tip: wildshape.value ? "" : memberHp.value.tip,
      temp: temp.value,
      pct: pct.value,
      tempPct: tempPct.value,
      textClass: textClass.value,
      barClass: barClass.value,
    })),
  };
}
