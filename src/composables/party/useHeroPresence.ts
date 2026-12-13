import { computed } from "vue";
import { standInIdsOf } from "@/components/encounters/runnerResolve";
import { useCampaignMembers } from "@/composables/campaign/useCampaignMembers";
import { useCampaignPresence } from "@/composables/campaign/useCampaignPresence";
import { useActiveParty } from "@/composables/party/useActiveParty";
import type { HeroStatus } from "@/lib/encounters/whoIsHere";

export interface HeroPresence {
  status: HeroStatus;
  /** An account seated on the hero is connected, whoever plays the hero now. */
  online: boolean;
  /** A player, not a DM or co-DM, holds the seat that was judged. */
  playerSeat: boolean;
  /** The seated account's name; null when nobody is seated or it has none. */
  accountName: string | null;
}

/**
 * Who is behind each hero and whether they are connected. A player's seat is
 * judged before a co-DM's on the same character (which sits out while its owner
 * runs the game). An AI stand-in wins over any seat. Undefined until the members
 * and the party are read.
 */
export function useHeroPresence() {
  const { data: members } = useCampaignMembers();
  const { data: party } = useActiveParty();
  const { isOnline, synced } = useCampaignPresence();
  return computed<((partyMemberId: string) => HeroPresence) | undefined>(() => {
    const rows = members.value;
    if (!rows || !party.value) return undefined;
    const standIns = standInIdsOf(party.value);
    const known = synced.value;
    return (partyMemberId) => {
      const seats = rows.filter((m) => m.party_member_id === partyMemberId);
      const players = seats.filter((m) => m.role === "player");
      const judged = players.length > 0 ? players : seats;
      const connected = judged.find((m) => isOnline(m.user_id));
      const seat = connected ?? judged[0];
      const online = connected !== undefined;
      const status: HeroStatus = standIns.has(partyMemberId)
        ? "stand_in"
        : !seat
          ? "no_player"
          : !known
            ? "unknown"
            : online
              ? "here"
              : "away";
      return { status, online, playerSeat: players.length > 0, accountName: seat?.display_name ?? null };
    };
  });
}
