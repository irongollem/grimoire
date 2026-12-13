import { ref } from "vue";
import { useCreateEncounter } from "@/composables/encounters/useEncounters";
import { useToast } from "@/composables/useToast";
import { DEFAULT_FACTIONS } from "@/types/encounter.types";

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
      const created = await create.mutateAsync({
        name, description: null, party_member_ids: [], companion_ids: [],
        party_member_factions: {}, combatants: [], factions: DEFAULT_FACTIONS, item_ids: [], trap_ids: [],
        reward_currency_pools: [], location_id: placeId, is_finished: false, events: [],
        lair_enabled: false, lair_owner_def_id: null,
      });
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
