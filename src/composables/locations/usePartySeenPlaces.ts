import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { LOCATIONS_QUERY_KEY } from "@/composables/locations/useLocations";
import { supabase } from "@/lib/supabase";

/**
 * Which of these places the whole party has been shown, for a screen the table looks at. Empty until read, and when
 * the read fails, so a place is never named on a guess.
 */
export function usePartySeenPlaces(ids: () => readonly string[]) {
  const asked = computed(() => [...new Set(ids())].sort());
  const { data } = useQuery({
    // Under the locations key, so the campaign's doorbell brings a reveal or a withdrawal.
    queryKey: computed(() => [LOCATIONS_QUERY_KEY, "party-seen", ...asked.value]),
    enabled: () => asked.value.length > 0,
    queryFn: async () => {
      const { data: rows, error } = await supabase.from("locations").select("id").in("id", asked.value).eq("audience", "party");
      if (error) throw error;
      return rows.map((row) => row.id);
    },
  });
  return computed<ReadonlySet<string>>(() => new Set(data.value));
}
