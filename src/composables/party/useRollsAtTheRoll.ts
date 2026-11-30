import { effectScope, getCurrentInstance } from "vue";
import { characterRolls, type CharacterRolls } from "@/composables/party/characterRolls";
import { useJackOfAllTrades } from "@/composables/party/useJackOfAllTrades";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import type { PartyMember } from "@/types/party.types";

/**
 * A character's d20 answers for a roll made by a caller that is mounted everywhere (the HP controls, the spell lists, the runner's
 * conditions) and so must not load class rows, definitions and features at boot. Nothing is requested until a roll is made:
 * then one member's grants are read (the same query keys the sheet uses, so a loaded sheet costs nothing), the roll waits for
 * them, and the observers stop when the roll is done.
 */
export function useRollsAtTheRoll() {
  const app = getCurrentInstance()?.appContext.app;
  if (!app) throw new Error("useRollsAtTheRoll must be called while a component is being set up");
  const { ruleset } = useTableRuleset();

  return async function withRolls<T>(member: PartyMember, roll: (rolls: CharacterRolls) => Promise<T>): Promise<T> {
    const scope = effectScope(true);
    try {
      // The queries are made under the app's context, as they would be in a component, and stopped with the scope.
      const grants = app.runWithContext(() => scope.run(() => useJackOfAllTrades(() => member)))!;
      await grants.settled();
      const rolls = characterRolls({
        member: () => member,
        features: () => (grants.features.value === undefined ? [] : grants.features.value),
        level: () => grants.level.value,
        scores: () => member,
        ruleset: () => ruleset.value,
        settled: grants.settled,
      });
      return await roll(rolls);
    } finally {
      scope.stop();
    }
  };
}
