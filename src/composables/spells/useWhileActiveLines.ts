import { shallowRef, toValue, watch, type MaybeRefOrGetter } from "vue";
import { reportAsync } from "@/lib/campaignLiveSync/reportAsync";
import { whileActiveOf } from "@/rules/activeEffects";
import type { Spell } from "@/types/spell.types";

/**
 * What a spell does to its target while it lasts (#911 wave 10), one line each, for a sheet: none for a spell that does nothing the rules
 * can act on. The words come from the feature editor's vocabulary, which is loaded only for a spell that has something to word, so a
 * page that shows spells (an NPC's) does not load it for every spell.
 */
export function useWhileActiveLines(spell: MaybeRefOrGetter<Pick<Spell, "while_active">>) {
  const lines = shallowRef<string[]>([]);
  watch(
    () => whileActiveOf(toValue(spell)),
    (effects) => {
      if (effects.length === 0) {
        lines.value = [];
        return;
      }
      reportAsync(
        import("@/components/features/mechanics/passiveKinds").then(({ describePassive }) => {
          lines.value = effects.map(describePassive);
        }),
      );
    },
    { immediate: true },
  );
  return lines;
}
