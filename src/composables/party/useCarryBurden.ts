import { computed, shallowRef, watch } from "vue";
import { createSharedComposable } from "@vueuse/core";
import { reportAsync } from "@/lib/campaignLiveSync/reportAsync";
import { isRuleEffectivelyEnabled, useOptionalRules } from "@/composables/rules/useOptionalRules";
import { useParty } from "@/composables/party/useParty";
import { useWornGear } from "@/composables/party/useWornGear";
import { useSpeciesByIds } from "@/composables/rules/useSpecies";
import { effectiveSize } from "@/rules/speciesStats";
import { characterScores } from "@/rules/armorClass";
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
  const rules = useOptionalRules();
  const on = computed(() => isRuleEffectivelyEnabled(rules.data.value, ENCUMBRANCE_RULE));
  // The weighing is loaded when the table plays with the rule: the sheet's dice are in every start, and most tables do not.
  const weighing = shallowRef<typeof import("@/systems/dnd5e/optionalRules/memberBurden") | null>(null);
  let loading: Promise<void> | null = null;
  const load = (): Promise<void> => (loading ??= import("@/systems/dnd5e/optionalRules/memberBurden").then((module) => { weighing.value = module; }));
  watch(on, (now) => {
    if (now) reportAsync(load());
  }, { immediate: true });
  const worn = useWornGear();
  const party = useParty();
  const species = useSpeciesByIds(() => (on.value ? (party.data.value ?? []).map((m) => m.species_id) : []));

  function burdenFor(member: Pick<PartyMember, "id" | "str" | "dex" | "con" | "int" | "wis" | "cha" | "ruleset" | "carry_capacity_override" | "species_id" | "subrace">, features: readonly EngineFeature[]): BurdenLevel | undefined {
    const weigh = weighing.value;
    if (!on.value || weigh === null || !worn.isReady.value || worn.inventory.value === undefined) return undefined;
    const found = member.species_id === null ? null : species.data.value.get(member.species_id);
    // A species that has not loaded is not a Medium one: the capacity would be a guess.
    if (member.species_id !== null && found === undefined) return undefined;
    const weight = weigh.carriedWeight(worn.inventory.value, worn.items.value, member.id);
    return weigh.burdenOfWeight(weight, { member, strength: characterScores(member, { worn: worn.wornGearFor(member.id), features }).str, baseSize: found === null || found === undefined ? null : effectiveSize(found, member.subrace), features });
  }

  /** `burdenFor` for a caller that holds the character's granted features (`grantedFor`), which are none until they load. */
  function burdenOfGranted(member: Parameters<typeof burdenFor>[0], granted: readonly GrantedFeature[] | undefined): BurdenLevel | undefined {
    return burdenFor(member, granted === undefined ? [] : engineFeaturesOf(granted));
  }

  /**
   * Resolves once `burdenFor` can answer for a roll: the table's rules are read and, when it plays with Encumbrance, the weighing,
   * the party and its species have loaded. A roll awaits it, as it awaits the character's gear, so a heavy character never rolls light.
   * A read that fails resolves too: the roll is then made without the burden rather than never.
   */
  async function settled(): Promise<void> {
    const quietly = (p: Promise<unknown>) => p.then(() => undefined, () => undefined);
    if (rules.data.value === undefined) await quietly(rules.suspense());
    if (!on.value) return;
    await quietly(load());
    if (party.data.value === undefined) await quietly(party.suspense());
    await quietly(species.settled());
  }

  return { enabled: computed(() => on.value), burdenFor, burdenOfGranted, settled };
}

export const useCarryBurden = createSharedComposable(useCarryBurdenImpl);
