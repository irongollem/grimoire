import { effectScope, getCurrentInstance } from "vue";
import { useFightEffectsStore } from "@/stores/fightEffects";
import { characterRolls, type CharacterRolls } from "@/composables/party/characterRolls";
import { useJackOfAllTrades } from "@/composables/party/useJackOfAllTrades";
import { useWornGear } from "@/composables/party/useWornGear";
import { useCarryBurden } from "@/composables/party/useCarryBurden";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { sheetInForm } from "@/rules/wildshapeSheet";
import { usePlayerMonstersByIds } from "@/composables/monsters/usePlayerMonstersByIds";
import { until } from "@vueuse/core";
import { d20GearOf, gearSettled } from "@/composables/party/d20Gear";
import type { PartyMember } from "@/types/party.types";
import type { RunCombatant } from "@/types/encounter.types";

/** The character as the fight holds it: its conditions and what the fight's events put on it. */
export type InFight = Pick<RunCombatant, "conditions" | "fight_effects">;

/**
 * A character's d20 answers for a roll made by a caller that is mounted everywhere (the HP controls, the spell lists, the runner's
 * conditions) and so must not load class rows, definitions and features at boot. Nothing is requested until a roll is made:
 * then one member's grants are read (the same query keys the sheet uses, so a loaded sheet costs nothing), the roll waits for
 * them and the character's worn gear (a Ring of Protection's bonus on a save), and the observers stop when the roll is done.
 * A character in a Wild Shape form wears nothing, so none of its gear counts.
 */
export function useRollsAtTheRoll() {
  const app = getCurrentInstance()?.appContext.app;
  if (!app) throw new Error("useRollsAtTheRoll must be called while a component is being set up");
  const { ruleset } = useTableRuleset();
  const fightEffects = app.runWithContext(() => useFightEffectsStore());

  /**
   * `inFight` is the character's combatant, for a screen that runs the fight (the DM's): its conditions and effects are the ones that
   * count there. A player's own phone passes none and reads what the fight's projection gave it.
   */
  return async function withRolls<T>(sheet: PartyMember, roll: (rolls: CharacterRolls) => Promise<T>, inFight?: InFight): Promise<T> {
    const member = inFight === undefined ? sheet : { ...sheet, conditions: inFight.conditions };
    const scope = effectScope(true);
    try {
      // The queries are made under the app's context, as they would be in a component, and stopped with the scope.
      const grants = app.runWithContext(() => scope.run(() => useJackOfAllTrades(() => member)))!;
      const gear = app.runWithContext(() => scope.run(() => useWornGear()))!;
      const carry = app.runWithContext(() => scope.run(() => useCarryBurden()))!;
      // The Wild Shape form's block, when one is worn: its scores and proficiencies are the character's for this roll.
      const formId = member.wildshape_state?.monster_id;
      const forms = formId === undefined ? null : app.runWithContext(() => scope.run(() => usePlayerMonstersByIds(() => [formId])))!;
      await grants.settled();
      if (forms) await until(forms.isLoading).toBe(false);
      await gearSettled(gear.isReady);
      await carry.settled();
      const shaped = () =>
        sheetInForm(member, forms === null || formId === undefined ? null : forms.data.value.get(formId)?.stat_block, {
          worn: gear.wornGearFor(member.id),
          features: grants.features.value,
        });
      const rolls = characterRolls({
        member: () => shaped().member,
        features: () => (grants.features.value === undefined ? [] : grants.features.value),
        level: () => grants.level.value,
        // The scores in effect: what the worn gear and held features set or raise over the stored ones, a form's over them.
        scores: () => shaped().scores,
        gear: () => d20GearOf(gear.wornGearFor(member.id), { ready: gear.isReady.value, shaped: member.wildshape_state !== null && member.wildshape_state !== undefined, burden: carry.burdenFor(member, grants.features.value === undefined ? [] : grants.features.value) }),
        ruleset: () => ruleset.value,
        fightEffects: () => (inFight === undefined ? fightEffects.forMember(member.id) : (inFight.fight_effects ?? [])),
        settled: grants.settled,
      });
      return await roll(rolls);
    } finally {
      scope.stop();
    }
  };
}
