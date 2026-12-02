import { useEncounterRunStore } from "@/stores/encounterRun";
import { useIsRuleEnabled } from "@/composables/rules/useOptionalRules";
import { flankingOffer } from "@/rules/fight/terrain/flanking";
import type { ResolutionContext } from "@/rules/fight/resolution/context";

/**
 * The Flanking rule (DMG 2014 ch. 8, #911 wave 10b) for a browser that resolves a melee attack itself, the DM's runner and the AI table's
 * solo attack: what a `ResolutionContext` is given as `flankingFor`. With the rule off it is absent, so a roll is as it always was.
 * With it on, the fight's map answers where creatures have places (the ally is named in the roll's reasons), and where they have none the
 * roll offers the advantage to tick. Reads the fight the run store holds now, and the walls the map screen on show has read: with no map
 * screen showing the walls are not known, so a wall between the two could not be ruled out, and the roll offers the tick then too.
 */
export function useFlanking(): { flanking: Pick<ResolutionContext, "flankingFor"> } {
  const store = useEncounterRunStore();
  const on = useIsRuleEnabled("flanking");
  return {
    // Looked up when the roll is made, so a rule switched on in Settings counts at once.
    flanking: {
      flankingFor: (attacker, target) => {
        if (!on.value) return undefined;
        if (store.occluders === null) return "unknown";
        return flankingOffer({ attacker, target, combatants: store.combatants, factions: store.factions, occluders: store.occluders });
      },
    },
  };
}
