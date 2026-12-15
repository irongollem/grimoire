import { ref } from "vue";
import { blankEncounter } from "@/lib/encounters/blankEncounter";
import { useCreateEncounter } from "@/composables/encounters/useEncounters";
import { useToast } from "@/composables/useToast";
import { count } from "@/lib/usage/usageBuffer";

/**
 * A fight where the party stands (#1125 decision 9): a new, empty encounter anchored at a place (the site, or the
 * room the party is in), whose id the caller hands to `FightSetupDialog` (#1437). The fight reads the party's
 * explored squares from there.
 */
export function useStartFight() {
  const toast = useToast();
  const create = useCreateEncounter();
  const starting = ref(false);

  /** The new encounter's id, or null when it could not be made (the DM has been told). */
  async function startFightAt(placeId: string, name: string): Promise<string | null> {
    starting.value = true;
    try {
      const created = await create.mutateAsync(blankEncounter(name, placeId));
      count("action", "fight_setup");
      return created.id;
    } catch (e) {
      toast.error(toast.fromError(e));
      return null;
    } finally {
      starting.value = false;
    }
  }

  return { startFightAt, starting };
}
