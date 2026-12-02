import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/stores/auth";
import { useParty } from "@/composables/party/useParty";
import { isPresence, type Presence } from "@/aiTable/public/seats";
import type { PartyMember } from "@/types/party.types";

export const TABLE_SEATS_KEY = "table-seats";

/** The party at the table: everyone of the party but the character played, minus the ones the player left away. */
export function partyAtTable(
  party: readonly PartyMember[] | undefined,
  playedId: string | null,
  seats: ReadonlyMap<string, Presence>,
): PartyMember[] {
  // A member with no seat row (a sitting from before seats, or one whose rows are not written yet) counts as present.
  return (party ?? []).filter((m) => m.id !== playedId && seats.get(m.id) !== "absent");
}

/**
 * Who of the party sits at this sitting (`agent_session_seats`). Read once per sitting: the rows are written when the
 * sitting begins and the table is exempt from live sync, so the read is repeated only when the sitting id changes
 * (from "new" to the real id once the first turn creates it). The read is scoped to the caller in the query.
 */
export function useTableSeats(sessionId: MaybeRefOrGetter<string | null>, playedId: MaybeRefOrGetter<string | null>) {
  const auth = useAuthStore();
  const userId = computed(() => auth.user?.id ?? null);
  const realId = computed(() => {
    const id = toValue(sessionId);
    return id === null || id === "new" ? null : id;
  });
  const query = useQuery({
    queryKey: computed(() => [TABLE_SEATS_KEY, realId.value, userId.value] as const),
    queryFn: async ({ queryKey: [, session, user] }): Promise<Map<string, Presence>> => {
      if (!session || !user) throw new Error("useTableSeats read without a sitting and a signed-in account");
      const { data, error } = await supabase.from("agent_session_seats").select("party_member_id, presence").eq("session_id", session).eq("user_id", user);
      if (error) throw error;
      const seats = new Map<string, Presence>();
      for (const row of data) if (isPresence(row.presence)) seats.set(row.party_member_id, row.presence);
      return seats;
    },
    enabled: () => realId.value !== null && userId.value !== null,
  });
  const party = useParty();
  const present = computed(() => partyAtTable(party.data.value, toValue(playedId), query.data.value ?? new Map()));
  return { present, seats: query };
}
