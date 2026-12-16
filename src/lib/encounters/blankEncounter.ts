import { DEFAULT_FACTIONS, type EncounterInsert } from "@/types/encounter.types";

/** A new fight with nobody in it yet, anchored at a place or nowhere. */
export function blankEncounter(name: string, placeId: string | null): Omit<EncounterInsert, "campaign_id"> {
  return {
    name, description: null, party_member_ids: [], companion_ids: [],
    party_member_factions: {}, combatants: [], factions: DEFAULT_FACTIONS, item_ids: [], trap_ids: [],
    reward_currency_pools: [], location_id: placeId, is_finished: false, events: [],
    lair_enabled: false, lair_owner_def_id: null,
  };
}
