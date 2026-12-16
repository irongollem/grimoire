import { computed } from "vue";
import { useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { useCharacterSpells } from "@/composables/party/useCharacterSpells";
import { useMemberHpMax } from "@/composables/party/useHpMax";
import { useIsRuleEnabled } from "@/composables/rules/useOptionalRules";
import { restComesBack } from "@/rules/rest/restComesBack";
import { restSheetUpdate } from "@/rules/rest/restSheetUpdate";
import { wildShapeRulesFor } from "@/rules/wildshape";
import type { PartyMember, SpellSlotEntry } from "@/types/party.types";

/**
 * What a rest would give a character back, read the one way for the rest dialog and the Hearth's rest card (`restComesBack`
 * is the rule; this is what it is fed). `known` is false until everything the list is read from has loaded, so an empty
 * list can say there is nothing. A null `rest` (no call, a closed dialog) reads no spells.
 */
export function useRestComesBack(
  member: () => PartyMember,
  rest: () => "short" | "long" | null,
  spellSlots: () => readonly SpellSlotEntry[],
  options: {
    /** Spent hit dice a long rest gives back, null while not loaded. Left out by a caller that says it elsewhere. */
    hitDiceBack?: () => number | null;
  } = {},
) {
  const { granted } = useMemberGrants(member);
  const { data: spells } = useCharacterSpells(computed(() => (rest() === null ? null : member().id)));
  const { hpWith } = useMemberHpMax(member);
  const slowHealing = useIsRuleEnabled("slow_natural_healing");

  // A long rest first lowers Exhaustion, so it heals to the maximum the character will have then.
  const longRestHp = computed(() =>
    hpWith(restSheetUpdate(member(), "long", wildShapeRulesFor(null, [], member().ruleset)).conditions ?? member().conditions),
  );
  const hitDiceBack = computed(() => (options.hitDiceBack ? options.hitDiceBack() : 0));

  const known = computed(
    () => granted.value !== undefined && spells.value !== undefined && hitDiceBack.value !== null && (rest() !== "long" || longRestHp.value.known),
  );
  const comesBack = computed(() => {
    const taken = rest();
    const dice = hitDiceBack.value;
    if (taken === null || dice === null || granted.value === undefined || spells.value === undefined || !known.value) return [];
    return restComesBack({
      member: member(),
      rest: taken,
      spellSlots: spellSlots(),
      features: granted.value,
      spells: spells.value,
      // A short rest heals by its dice, so only a long one reads the hit points.
      hp: taken === "long" ? longRestHp.value : null,
      slowHealing: slowHealing.value,
      hitDiceBack: dice,
    });
  });

  return { known, comesBack, longRestHp };
}
