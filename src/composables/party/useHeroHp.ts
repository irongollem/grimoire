import { computed, ref, toValue, type MaybeRefOrGetter } from "vue";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { useConcentration } from "@/composables/party/useConcentration";
import { HP_MAX_UNKNOWN, useHpMax } from "@/composables/party/useHpMax";
import { useToast } from "@/composables/useToast";
import { describeDamageOutcome } from "@/rules/dying";
import { heroDamage, heroHealing } from "@/rules/heroHp";
import { betterTempHp } from "@/rules/hitPoints";
import type { PartyMember } from "@/types/party.types";

/** One hero's hit points as the DM's party screens print them: the beast's while wild-shaped. */
export function useHeroHpShown(member: MaybeRefOrGetter<PartyMember>) {
  // The maximum is the rules' answer (the stored hit dice number plus what its features and gear add, halved by 2014 Exhaustion 4).
  const { hpFor, readyToWrite } = useHpMax();
  const memberHp = computed(() => hpFor(toValue(member)));
  // While wildshaped the screens read (and damage) the beast's pool, or the DM would hit Damage and watch nothing move.
  const displayHp = computed(() => toValue(member).wildshape_state?.beast_hp ?? memberHp.value.current);
  const displayMaxHp = computed(() => toValue(member).wildshape_state?.beast_max_hp ?? memberHp.value.max);
  const maxTip = computed(() => (toValue(member).wildshape_state ? "" : memberHp.value.tip));
  return { displayHp, displayMaxHp, maxTip, memberHp, readyToWrite };
}

/**
 * The same numbers, and damage, healing and temporary HP through the dying rules. `amount` and `criticalHit` belong to
 * the caller's own input, so key the component by member.
 */
export function useHeroHp(member: MaybeRefOrGetter<PartyMember>) {
  const { displayHp, displayMaxHp, maxTip, memberHp, readyToWrite } = useHeroHpShown(member);
  const { mutateAsync: updateMember } = useUpdatePartyMember();
  const toast = useToast();
  const { concentrationAfterDamage } = useConcentration();
  // Empty until typed (an input cleared by hand holds "").
  const amount = ref<number | "" | null>(null);
  const criticalHit = ref(false);

  /** The critical-hit choice shows only for a dying character (0 HP, not yet dead) not in a beast form. */
  const hitsDyingBody = computed(() => {
    const m = toValue(member);
    return m.current_hp <= 0 && m.death_save_failures < 3 && !m.wildshape_state;
  });

  /** The typed amount in whole hit points; with nothing typed, the step the button stands for. */
  function typedAmount(step = 0): number {
    const typed = amount.value;
    return typed === null || typed === "" ? step : Math.max(0, Math.trunc(typed));
  }

  /** Whether the maximum is known, saying so when it is not: the typed amount stays in the box for another try. */
  async function canWriteHp(): Promise<boolean> {
    if (await readyToWrite()) return true;
    toast.error(HP_MAX_UNKNOWN);
    return false;
  }

  /**
   * Applies the typed damage through the dying rules: temp HP first, a beast form's pool, and at
   * 0 HP a failed death save (two on a critical hit) instead of further loss.
   */
  async function damage(step?: number) {
    const hit = typedAmount(step);
    if (!hit || !(await canWriteHp())) return;
    const m = toValue(member);
    const { update, outcome, hpLeft } = heroDamage(m, memberHp.value.max, { amount: hit, critical: hitsDyingBody.value && criticalHit.value });
    await updateMember({ id: m.id, update });
    amount.value = null;
    criticalHit.value = false;
    const message = describeDamageOutcome(m.name, hit, outcome);
    if (message) toast.info(message);
    await concentrationAfterDamage(m, hit, hpLeft);
  }

  async function heal(step?: number) {
    const healed = typedAmount(step);
    if (!healed || !(await canWriteHp())) return;
    const m = toValue(member);
    const { update, outcome } = heroHealing(m, memberHp.value.max, healed);
    if (outcome === "healing-refused-dead") toast.info(`${m.name} is dead. Healing cannot bring them back. Use Revive.`);
    if (update) await updateMember({ id: m.id, update });
    amount.value = null;
  }

  async function addTemp() {
    const temp = typedAmount();
    if (!temp) return;
    const m = toValue(member);
    await updateMember({ id: m.id, update: { temp_hp: betterTempHp(m.temp_hp, temp) } });
    amount.value = null;
  }

  return { displayHp, displayMaxHp, maxTip, amount, criticalHit, hitsDyingBody, damage, heal, addTemp };
}
