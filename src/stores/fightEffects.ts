// What the fight's applied events do to the characters this player plays (#911 wave 7), kept apart from the sheet: the player's
// own d20 rolls read it (`useCharacterD20`), and it is empty whenever no fight runs. Filled from the players' projection of the fight
// (`usePlayerEncounterLive`), which gives the rules of an effect only for the characters the caller plays. Never written anywhere.
import { defineStore } from "pinia";
import { ref } from "vue";
import type { FightEffectOnCombatant } from "@/types/encounter.types";

export const useFightEffectsStore = defineStore("fightEffects", () => {
  const byMember = ref<Record<string, FightEffectOnCombatant[]>>({});

  /** Replaces what is held, by party member id: what the fight does to each character now. */
  function set(next: Record<string, FightEffectOnCombatant[]>) {
    byMember.value = next;
  }

  /** No fight runs: nothing applies. */
  function clear() {
    if (Object.keys(byMember.value).length > 0) byMember.value = {};
  }

  /** The effects on one of the player's characters; none for anyone else's. */
  function forMember(memberId: string): FightEffectOnCombatant[] {
    return byMember.value[memberId] ?? [];
  }

  return { byMember, set, clear, forMember };
});
