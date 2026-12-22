/**
 * The fight staged in a room (#1125, frames 06 and 28): the newest encounter placed there that has not been fought,
 * and the id the fight setup dialog opens on. The room card on the desk and the phone sheet's head both read it, so
 * "Fight here" does the same in both.
 */
import { computed, ref, toValue, type MaybeRefOrGetter } from "vue";
import { useEncountersByLocation } from "@/composables/encounters/useEncounters";

export function useRoomFight(roomId: MaybeRefOrGetter<string | null | undefined>) {
  const { data: encounters } = useEncountersByLocation(computed(() => toValue(roomId) ?? ""));
  const stagedFight = computed(() => encounters.value?.find((e) => !e.is_finished) ?? null);
  /** Set to the encounter's id to open its setup; the dialog sets it back to null on close. */
  const setupFightId = ref<string | null>(null);
  return { stagedFight, setupFightId };
}
