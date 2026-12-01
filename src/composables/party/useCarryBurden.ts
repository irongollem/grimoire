import { computed, shallowRef, watch } from "vue";
import { createSharedComposable } from "@vueuse/core";
import { reportAsync } from "@/lib/campaignLiveSync/reportAsync";
import { useIsRuleEnabled } from "@/composables/rules/useOptionalRules";
import { useParty } from "@/composables/party/useParty";
import { useWornGear } from "@/composables/party/useWornGear";
import { useSpeciesByIds } from "@/composables/rules/useSpecies";
import { effectiveSize } from "@/rules/speciesStats";
import type { BurdenLevel } from "@/lib/inventory/pack";
import { ENCUMBRANCE_RULE } from "@/systems/dnd5e/optionalRules/encumbranceEffects";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { PartyMember } from "@/types/party.types";

/**
 * How burdened a character is under the Encumbrance variant (#911 wave 10b), for every browser surface that hands a character to the
 * d20 rules: the sheet, the runner, the AI table. `burdenFor` is undefined, and so claims nothing, when the table plays without the
 * rule, or when the pack cannot be weighed yet (the inventory and its items have not all loaded, or the character's species has not):
 * a weight is never guessed. `features` are the features the character holds (the ones that may count it as larger for carrying, Powerful
 * Build); a caller that has none loaded yet passes none and the answer is the one for the species' own size until they arrive.
 *
 * The weight is what `CharacterInventory` shows: the pack's own sum over the campaign's inventory rows. With the rule off nothing here
 * reads the species or weighs a row, so a table without it pays nothing.
 */
function useCarryBurdenImpl() {
  const on = useIsRuleEnabled(ENCUMBRANCE_RULE);
  // The weighing is loaded when the table plays with the rule: the sheet's dice are in every start, and most tables do not.
  const weighing = shallowRef<typeof import("@/systems/dnd5e/optionalRules/memberBurden") | null>(null);
  watch(on, (now) => {
    if (now && weighing.value === null) reportAsync(import("@/systems/dnd5e/optionalRules/memberBurden").then((module) => { weighing.value = module; }));
  }, { immediate: true });
  const worn = useWornGear();
  const { data: party } = useParty();
  const { data: speciesById } = useSpeciesByIds(() => (on.value ? (party.value ?? []).map((m) => m.species_id) : []));

  function burdenFor(member: Pick<PartyMember, "id" | "str" | "ruleset" | "carry_capacity_override" | "species_id" | "subrace">, features: readonly EngineFeature[]): BurdenLevel | undefined {
    const weigh = weighing.value;
    if (!on.value || weigh === null || !worn.isReady.value || worn.inventory.value === undefined) return undefined;
    const species = member.species_id === null ? null : speciesById.value.get(member.species_id);
    // A species that has not loaded is not a Medium one: the capacity would be a guess.
    if (member.species_id !== null && species === undefined) return undefined;
    const weight = weigh.carriedWeight(worn.inventory.value, worn.items.value, member.id);
    return weigh.burdenOfWeight(weight, { member, baseSize: species === null || species === undefined ? null : effectiveSize(species, member.subrace), features });
  }

  /** `burdenFor` for a caller that holds the character's granted features (`grantedFor`), which are none until they load. */
  function burdenOfGranted(member: Parameters<typeof burdenFor>[0], granted: readonly GrantedFeature[] | undefined): BurdenLevel | undefined {
    return burdenFor(member, granted === undefined ? [] : engineFeaturesOf(granted));
  }

  return { enabled: computed(() => on.value), burdenFor, burdenOfGranted };
}

export const useCarryBurden = createSharedComposable(useCarryBurdenImpl);
