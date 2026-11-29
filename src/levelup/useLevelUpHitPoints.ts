import { computed, ref, type ComputedRef } from "vue";
import type { DieSize } from "@/lib/dice/dice";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import type { PartyMember } from "@/types/party.types";
import { firstClassMaxHp } from "./firstClass";

export type HpMode = "average" | "roll" | "max";

/**
 * Hit points and hit dice for the level being taken. The die comes from the
 * definition the class is pinned to and nowhere else; it is null while that
 * definition loads, and the step waits (Confirm stays disabled) rather than
 * compute hit points with a guessed die.
 */
export function useLevelUpHitPoints(input: {
  member: () => PartyMember;
  hitDie: ComputedRef<number | null>;
  subclassHpBonus: ComputedRef<number>;
  /** The spent ordinal after this pass (levels spent on classes, plus one). */
  nextLevel: ComputedRef<number>;
  /** The level opens the character's first class: its hit points are the creation rule, not a roll or an average. */
  firstClass: ComputedRef<boolean>;
}) {
  const { hitDie } = input;
  const conMod = computed(() => Math.floor((input.member().con - 10) / 2));
  const hpAverageValue = computed(() => (hitDie.value === null ? null : Math.ceil(hitDie.value / 2) + 1));

  const hpMode = ref<HpMode>("average");
  const rolledHp = ref<number | null>(null);

  function setHpMode(mode: HpMode) {
    if (hpMode.value === mode) return;
    hpMode.value = mode;
    // Clear any locked roll so switching to "roll" re-exposes the button.
    rolledHp.value = null;
  }

  const { promptRoll } = usePromptedRoll();

  async function rollHp() {
    if (rolledHp.value !== null || hitDie.value === null) return;
    const r = await promptRoll({
      counts: { [hitDie.value as DieSize]: 1 },
      modifier: 0,
      label: `Hit Die (1d${hitDie.value})`,
      silent: true,
    });
    if (r) rolledHp.value = r.total;
  }

  /** HP gained at this level-up. Minimum 1 per 5e guidance (no negative levels), except a first class, which sets max HP. */
  const hpGain = computed(() => {
    // No die yet: nothing to gain. canConfirm refuses to apply until it resolves.
    if (hitDie.value === null || hpAverageValue.value === null) return 0;
    // A first class sets max HP to the hit die's maximum + CON, as creation does. The gain is the change from the
    // current max (a classless character has 8), so taking the level back lands exactly on it.
    if (input.firstClass.value) return firstClassMaxHp(hitDie.value, conMod.value) - input.member().max_hp;
    const bonus = input.subclassHpBonus.value;
    if (hpMode.value === "roll") {
      if (rolledHp.value === null) return 0;
      return Math.max(1, rolledHp.value + conMod.value + bonus);
    }
    if (hpMode.value === "max") return Math.max(1, hitDie.value + conMod.value + bonus);
    return Math.max(1, hpAverageValue.value + conMod.value + bonus);
  });

  const currentHitDice = computed(() => {
    // A die per level spent on a class; the level this pass spends is not yet one.
    const spent = input.nextLevel.value - 1;
    return Math.min(spent, input.member().hit_dice_remaining ?? spent);
  });
  const newHitDiceCount = computed(() => Math.min(input.nextLevel.value, currentHitDice.value + 1));

  return { conMod, hpAverageValue, hpMode, rolledHp, setHpMode, rollHp, hpGain, currentHitDice, newHitDiceCount };
}
