import { computed, onBeforeUnmount, ref, toValue, type MaybeRefOrGetter } from "vue";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { liveState } from "@/composables/encounters/useEncounterLive";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { useToast } from "@/composables/useToast";
import { setNextRollMode } from "@/composables/dice/useNextRollMode";
import { useJackOfAllTrades } from "@/composables/party/useJackOfAllTrades";
import type { D20Answer } from "@/systems/dnd5e/engine/resolve";
import { useWildshapeForm } from "@/composables/party/useWildshapeForm";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import type { RollToastResult } from "@/components/common/feedback/RollToast.vue";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";
import type { AbilityKey } from "@/systems/dnd5e/engine/effects.types";
import { effectiveAbilityScores, savingThrowEntries } from "@/rules/characterChecks";
import { savingThrowItemBonus } from "@/rules/armorClass";
import { useArmorClass } from "@/composables/party/useArmorClass";
import { characterRolls, type CharacterRolls } from "@/composables/party/characterRolls";
import { jackOfAllTradesBonus } from "@/rules/skillCheck";
import type { SaveAbility } from "@/types/statBlock.types";
import type { PartyMember } from "@/types/party.types";

/**
 * A character's d20 rolls, answered by the rule engine (#911 wave 4): the character as the engine sees it (the table
 * ruleset's conditions, the features everything it holds grants, its level, proficiency bonus and effective scores,
 * Wild Shape included), and the answers for a check, a save, an attack and initiative. Every surface that rolls a d20
 * for a character reads this one `rolls` object, so a poisoned character is judged the same on the sheet, in Hearth, at
 * the encounter panel and on a feature card.
 */
export function useCharacterD20(member: MaybeRefOrGetter<PartyMember | null | undefined>) {
  // Conditions are the table's rules (Exhaustion differs by edition), not the character's build.
  const { ruleset } = useTableRuleset();
  const { activeWildshape, beastMonster } = useWildshapeForm(member);
  const { jack, features, level, settled } = useJackOfAllTrades(member);

  // Beast's ability scores override STR/DEX/CON; player keeps INT/WIS/CHA.
  const effectiveScores = computed(() =>
    effectiveAbilityScores(toValue(member), {
      active: activeWildshape.value !== null,
      statBlock: beastMonster.value?.stat_block,
    }),
  );
  /** What a skill list takes as `override-scores`: only a Wild Shape form overrides. */
  const overrideScores = computed(() => (activeWildshape.value ? effectiveScores.value : undefined));

  const rolls: CharacterRolls = characterRolls({
    member: () => toValue(member),
    // Until the grants land the answers see no features: display only, a roll awaits `settled()` first.
    features: () => (features.value === undefined ? [] : features.value),
    level: () => level.value,
    scores: () => effectiveScores.value,
    ruleset: () => ruleset.value,
    settled,
  });
  return { rolls, jack, effectiveScores, overrideScores, activeWildshape, beastMonster };
}

/**
 * Everything that rolls a d20 for a character, in one place: Wild Shape scores,
 * the engine's answers (`useCharacterD20`), the roll toast and the sheet's own
 * rolls (ability checks, saves, initiative). The character sheet and Hearth both
 * read it, so an ability check or a save cannot behave differently on the two.
 * Skills roll through `SkillRollList`, which takes `rolls` and `overrideScores`
 * from here and reports its result to `onChildRoll`.
 */
export function useCharacterRolls(member: MaybeRefOrGetter<PartyMember | null | undefined>) {
  const { promptRoll } = usePromptedRoll();
  const { rolls, jack, effectiveScores, overrideScores, activeWildshape, beastMonster } = useCharacterD20(member);

  // What worn, attuned items add to every save (a Ring or Cloak of Protection, DMG 2014 ch. 7), by the one rule the
  // server rolls a save with (`playerSaveBonus`), so the sheet shows the number a fight uses. Not while Wild Shaped:
  // the form wears nothing, as for armour class.
  const { wornGearFor } = useArmorClass();
  const itemSaveBonus = computed(() => {
    const m = toValue(member);
    return !m || activeWildshape.value !== null ? 0 : savingThrowItemBonus(wornGearFor(m.id));
  });
  const saves = computed(() => savingThrowEntries(toValue(member), effectiveScores.value, itemSaveBonus.value));

  // Roll toast (shared across all rolling children).
  const lastRoll = ref<RollToastResult | null>(null);
  function onChildRoll(result: RollToastResult) {
    lastRoll.value = { ...result };
  }

  /** Rolls a d20 for an answer and shows the toast. `modifier` is what the roll added, as the prompt scored it. */
  async function doRoll(label: string, answer: D20Answer, base: number, override: RollMode | null) {
    const args = rolls.args(answer, base, override);
    const result = await promptRoll({ counts: { 20: 1 }, label, ...args });
    if (!result) return null;
    const kept = result.breakdown.find((d) => !d.dropped)!;
    lastRoll.value = { label: result.label, dice: kept.val, modifier: result.modifier, total: result.total };
    return result;
  }

  /**
   * What a plain ability check adds to the ability modifier by Jack of All Trades,
   * for a 2014 Bard (no proficiency is in the roll). The ability table shows it
   * on the check button, so the number shown is the number rolled.
   */
  const abilityCheckBonus = computed(() => {
    const m = toValue(member);
    if (!m) return null;
    const amount = jackOfAllTradesBonus(jack.value, m.proficiency_bonus, "ability", effectiveScores.value);
    return amount === 0 ? null : { amount, source: "Jack of All Trades" };
  });

  /**
   * A plain ability check, answered by the engine: the ability modifier and everything the character's features and
   * conditions add (Jack of All Trades, the 2024 Exhaustion penalty), with the mode they give. The roll waits for the
   * features rather than score short while they load.
   */
  async function rollAbility(key: string, label: string, _mod: number, override: RollMode | null = null) {
    await rolls.settled();
    const answer = rolls.check(key as AbilityKey);
    return doRoll(`${label} Check`, answer, answer.base, override);
  }
  /** A saving throw: `bonus` is the sheet's own number (proficiency, worn gear); the engine adds the rest. What it resists is unstated, so it is offered. */
  async function rollSave(key: string, label: string, bonus: number, override: RollMode | null = null) {
    await rolls.settled();
    return doRoll(`${label} Save`, rolls.save(key as SaveAbility), bonus, override);
  }

  const { mutateAsync: updateMember } = useUpdatePartyMember();
  const toast = useToast();

  /**
   * Initiative is the one rule in `@/rules/initiative` (#1149): the same number
   * the DM's runner rolls for this character, with the check's conditions, the
   * 2024 Exhaustion penalty and the Wild Shape form's DEX. The roll goes to chat like
   * any other; when the character is in the running encounter and has no
   * initiative there yet, the total is also written to `current_initiative`,
   * which the DM's runner takes in live (#504, as the encounter panel's Roll
   * initiative does). A character who already has one keeps it: a second roll
   * from the sheet must not reorder a fight in progress.
   */
  async function rollInitiative(override: RollMode | null = null) {
    const m = toValue(member);
    if (!m) return;
    await rolls.settled();
    const answer = rolls.initiative();
    // `modifier` is the whole number the engine adds; `args` adds the answer's bonus, so the base is what is left.
    const result = await doRoll("Initiative", answer, answer.modifier - answer.bonus, override);
    if (!result) return;
    const combatant = liveState.value?.combatants_live.find((c) => c.party_member_id === m.id);
    if (!combatant || combatant.initiative !== null) return;
    try {
      await updateMember({ id: m.id, update: { current_initiative: result.total } });
    } catch (error) {
      toast.error(toast.fromError(error, "Couldn't send your initiative to the encounter."));
    }
  }

  // A pick made on this surface is for its next roll, not a stranger's.
  onBeforeUnmount(() => setNextRollMode("normal"));

  return {
    rolls,
    activeWildshape,
    beastMonster,
    effectiveScores,
    overrideScores,
    saves,
    abilityCheckBonus,
    lastRoll,
    onChildRoll,
    rollAbility,
    rollSave,
    rollInitiative,
  };
}
