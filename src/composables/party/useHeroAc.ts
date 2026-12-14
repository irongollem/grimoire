import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useArmorClass } from "@/composables/party/useArmorClass";
import { describeAc } from "@/rules/armorClass";
import type { PartyMember } from "@/types/party.types";

/** One hero's Armor Class as the party screens print it: the beast's while wild-shaped, and a title saying how it is made. */
export function useHeroAc(member: MaybeRefOrGetter<PartyMember>) {
  const { acFor, acBreakdownFor } = useArmorClass();
  const ac = computed(() => toValue(member).wildshape_state?.beast_ac ?? acFor(toValue(member)));
  // Hover shows how the number is made, so a DM can see why it is what it is.
  const acTitle = computed(() => {
    const m = toValue(member);
    return m.wildshape_state ? `Wild Shape: ${m.wildshape_state.beast_name}` : describeAc(acBreakdownFor(m));
  });
  return { ac, acTitle };
}
