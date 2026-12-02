import { computed, type MaybeRefOrGetter, toValue } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { seatMap } from "@/aiTable/lib/seatChoices";
import { useAuthStore } from "@/stores/auth";

export const TABLE_SEATS_KEY = "table-seats";

/**
 * The seats of one earlier sitting of this account (`agent_session_seats`), by party member: what the door page starts
 * the next sitting from. The account filter is in the query, as for the sittings: RLS is a ceiling, not a filter.
 */
export function usePreviousSeats(sessionId: MaybeRefOrGetter<string | null>) {
  const auth = useAuthStore();
  const userId = computed(() => auth.user?.id ?? null);
  return useQuery({
    queryKey: computed(() => [TABLE_SEATS_KEY, toValue(sessionId), userId.value] as const),
    queryFn: async ({ queryKey: [, session, user] }) => {
      if (!session || !user) throw new Error("usePreviousSeats read without a sitting and a signed-in account");
      const { data, error } = await supabase
        .from("agent_session_seats")
        .select("party_member_id, presence")
        .eq("session_id", session)
        .eq("user_id", user);
      if (error) throw error;
      return seatMap(data);
    },
    enabled: () => !!toValue(sessionId) && !!userId.value,
  });
}
