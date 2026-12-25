import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { useTableUiStore } from "@/aiTable/public/table";
import { decodeFogMask, type FogCellKey } from "@/lib/battlemap/fogMask";
import { supabase } from "@/lib/supabase";

/**
 * The difficult squares of one map that the party has seen (#1480), in the picture's cells like the fog. The server
 * leaves out slow ground still under fog, so a player's feet never give it away. Empty until read.
 */
export function usePlayerSlowGround(placeId: MaybeRefOrGetter<string | null>): ComputedRef<ReadonlySet<FogCellKey>> {
  const tableUi = useTableUiStore();
  const query = useQuery({
    queryKey: computed(() => ["player-slow-ground", toValue(placeId), tableUi.playingAsMemberId] as const),
    queryFn: async ({ queryKey: [, place, playAs] }) => {
      if (!place) throw new Error("usePlayerSlowGround read without a place; enabled guarantees one");
      const { data, error } = await supabase.rpc("get_player_slow_ground", {
        p_map_location_id: place,
        p_play_as_member_id: playAs ?? undefined,
      });
      if (error) throw error;
      return data;
    },
    enabled: () => !!toValue(placeId),
  });
  return computed(() => decodeFogMask(query.data.value));
}
