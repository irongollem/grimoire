import { computed, ref, toValue, type MaybeRefOrGetter } from "vue";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { HP_MAX_UNKNOWN, useHpMax } from "@/composables/party/useHpMax";
import { useToast } from "@/composables/useToast";
import { sameConditions } from "@/rules/conditions";
import { damageOutcome, describeDamageOutcome, healingOutcome } from "@/rules/dying";
import { betterTempHp, formHpPools } from "@/rules/hitPoints";
import { ownPools } from "@/rules/hpMax";
import type { PartyMember, PartyMemberUpdate } from "@/types/party.types";

/**
 * One hero's hit points as the DM's party screens show and change them: the numbers on screen (the beast's while
 * wild-shaped), and damage, healing and temporary HP through the dying rules. `amount` and `criticalHit` belong to the
 * caller's own input, so key the component by member.
 */
export function useHeroHp(member: MaybeRefOrGetter<PartyMember>) {
  // The maximum is the rules' answer (the stored hit dice number plus what its features and gear add, halved by 2014 Exhaustion 4).
  const { hpFor, readyToWrite } = useHpMax();
  const memberHp = computed(() => hpFor(toValue(member)));
  // While wildshaped the screens read (and damage) the beast's pool, or the DM would hit Damage and watch nothing move.
  const displayHp = computed(() => toValue(member).wildshape_state?.beast_hp ?? memberHp.value.current);
  const displayMaxHp = computed(() => toValue(member).wildshape_state?.beast_max_hp ?? memberHp.value.max);
  const maxTip = computed(() => (toValue(member).wildshape_state ? "" : memberHp.value.tip));

  const { mutateAsync: updateMember } = useUpdatePartyMember();
  const toast = useToast();
  const amount = ref(0);
  const criticalHit = ref(false);

  /** The critical-hit choice shows only for a dying character (0 HP, not yet dead) not in a beast form. */
  const hitsDyingBody = computed(() => {
    const m = toValue(member);
    return m.current_hp <= 0 && m.death_save_failures < 3 && !m.wildshape_state;
  });

  function typedAmount(): number {
    return Math.max(0, amount.value ?? 0);
  }

  function dyingInput() {
    const m = toValue(member);
    return {
      // The pools as the shared arithmetic sees them, beast form included.
      pools: formHpPools(ownPools(m, memberHp.value.max), m.wildshape_state),
      saves: { successes: m.death_save_successes, failures: m.death_save_failures },
      conditions: m.conditions,
    };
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
  async function damage() {
    const hit = typedAmount();
    if (!hit || !(await canWriteHp())) return;
    const m = toValue(member);
    const out = damageOutcome(dyingInput(), { amount: hit, critical: hitsDyingBody.value && criticalHit.value });
    const update: PartyMemberUpdate = { current_hp: out.current_hp, temp_hp: out.temp_hp };
    if (m.wildshape_state) {
      // A 2024 form has no beast pool: it stays until the character drops to 0.
      if (out.reverted) update.wildshape_state = null;
      else if (out.beast_hp !== null) update.wildshape_state = { ...m.wildshape_state, beast_hp: out.beast_hp };
    }
    if (out.saves.successes !== m.death_save_successes) update.death_save_successes = out.saves.successes;
    if (out.saves.failures !== m.death_save_failures) update.death_save_failures = out.saves.failures;
    if (!sameConditions(out.conditions, m.conditions)) update.conditions = out.conditions;
    await updateMember({ id: m.id, update });
    amount.value = 0;
    criticalHit.value = false;
    const message = describeDamageOutcome(m.name, hit, out.outcome);
    if (message) toast.info(message);
  }

  async function heal() {
    const healed = typedAmount();
    if (!healed || !(await canWriteHp())) return;
    const m = toValue(member);
    const out = healingOutcome(dyingInput(), healed);
    if (out.outcome === "healing-refused-dead") {
      toast.info(`${m.name} is dead. Healing cannot bring them back. Use Revive.`);
      amount.value = 0;
      return;
    }
    if (m.wildshape_state && out.beast_hp !== null) {
      await updateMember({ id: m.id, update: { wildshape_state: { ...m.wildshape_state, beast_hp: out.beast_hp } } });
      amount.value = 0;
      return;
    }
    const update: PartyMemberUpdate = { current_hp: out.current_hp };
    // Only healing from 0 ends the dying state; healing a standing character leaves the saves alone.
    if (out.outcome === "revived-by-healing") {
      update.death_save_successes = 0;
      update.death_save_failures = 0;
      update.conditions = out.conditions;
    }
    await updateMember({ id: m.id, update });
    amount.value = 0;
  }

  async function addTemp() {
    const temp = typedAmount();
    if (!temp) return;
    const m = toValue(member);
    await updateMember({ id: m.id, update: { temp_hp: betterTempHp(m.temp_hp, temp) } });
    amount.value = 0;
  }

  return { displayHp, displayMaxHp, maxTip, amount, criticalHit, hitsDyingBody, damage, heal, addTemp };
}
