import { onUnmounted, provide, toValue, type MaybeRefOrGetter } from "vue";
import { useQueryClient } from "@tanstack/vue-query";
import { liveState } from "@/composables/encounters/useEncounterLive";
import { TEST_RUN, type TestRun } from "@/composables/encounters/useTestRun";
import { isTestRun, sheetAsFought } from "@/rules/fight/testRun";
import { useEncounterRunStore } from "@/stores/encounterRun";

/** Marks the component tree below as this encounter's runner, for `useTestRun`. Read from the live row, so it follows the fight. */
export function provideTestRun(encounterId: MaybeRefOrGetter<string>): void {
  const store = useEncounterRunStore();
  const active = () => {
    const row = liveState.value;
    return row !== null && row.encounter_id === toValue(encounterId) && isTestRun(row);
  };
  const run: TestRun = {
    active,
    sheets: (members) => (active() ? members.map((m) => sheetAsFought(m, store.combatants)) : members),
  };
  provide(TEST_RUN, run);

  // A rehearsal opens doors and lifts fog in this tab's cache alone; leaving drops them, so a later fight reads the map as it is.
  const queryClient = useQueryClient();
  onUnmounted(() => {
    if (!active()) return;
    void queryClient.invalidateQueries({ queryKey: ["map-memory"] });
    void queryClient.invalidateQueries({ queryKey: ["map-doors"] });
  });
}
