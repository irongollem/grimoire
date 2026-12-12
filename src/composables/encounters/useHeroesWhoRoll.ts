import { computed } from "vue";
import { standInIdsOf } from "@/components/encounters/runnerResolve";
import { useCampaignMembers } from "@/composables/campaign/useCampaignMembers";
import { useCampaignPresence } from "@/composables/campaign/useCampaignPresence";
import { useActiveParty } from "@/composables/party/useActiveParty";

/**
 * APP CONVENTION (#1437): the heroes whose player can roll their own initiative now, so "Players roll" may leave them
 * blank: a player seated on the character and online, and no AI stand-in. The app rolls for everyone else.
 * Undefined until the members and the party are read.
 */
export function useHeroesWhoRoll() {
  const { data: members } = useCampaignMembers();
  const { data: party } = useActiveParty();
  const { isOnline } = useCampaignPresence();
  return computed<ReadonlySet<string> | undefined>(() => {
    if (!members.value || !party.value) return undefined;
    const standIns = standInIdsOf(party.value);
    return new Set(
      members.value.flatMap((m) =>
        m.role === "player" && m.party_member_id && !standIns.has(m.party_member_id) && isOnline(m.user_id) ? [m.party_member_id] : [],
      ),
    );
  });
}
