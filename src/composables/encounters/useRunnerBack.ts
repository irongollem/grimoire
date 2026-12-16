import { toValue, type MaybeRefOrGetter } from "vue";
import { useRouter } from "vue-router";
import { useEncounterSite } from "@/composables/locations/useEncounterSite";
import { runnerBackTarget } from "@/lib/encounters/runnerBack";
import { historyBack } from "@/lib/historyBack";
import { computed } from "vue";

/** The runner headers' one back link: where the DM came from, never the builder (#1437). */
export function useRunnerBack(encounterId: MaybeRefOrGetter<string>) {
  const router = useRouter();
  const site = useEncounterSite(() => toValue(encounterId));
  // Read once: the history entry's `back` survives the runner's own `router.replace`, but a later push would change it.
  const cameFrom = historyBack(router);
  return computed(() => runnerBackTarget(cameFrom, site.value));
}
