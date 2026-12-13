import { computed } from "vue";
import { useCampaignMembers } from "@/composables/campaign/useCampaignMembers";
import { useCampaignPresence } from "@/composables/campaign/useCampaignPresence";
import { useHeroPresence } from "@/composables/party/useHeroPresence";

/**
 * APP CONVENTION (#1437): the heroes whose player can roll their own initiative now, so "Players roll" may leave them
 * blank: a player seated on the character and online, and no AI stand-in. The app rolls for everyone else.
 * Undefined until the members and the party are read and presence has synced.
 */
export function useHeroesWhoRoll() {
  const { data: members } = useCampaignMembers();
  const { synced } = useCampaignPresence();
  const presence = useHeroPresence();
  return computed<ReadonlySet<string> | undefined>(() => {
    const presenceOf = presence.value;
    if (!members.value || !presenceOf || !synced.value) return undefined;
    return new Set(
      members.value.flatMap((m) => {
        if (!m.party_member_id) return [];
        const hero = presenceOf(m.party_member_id);
        return hero.status === "here" && hero.playerSeat ? [m.party_member_id] : [];
      }),
    );
  });
}
