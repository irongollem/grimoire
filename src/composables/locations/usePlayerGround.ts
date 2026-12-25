import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { useTableUiStore } from "@/aiTable/public/table";
import { decodeFogMask } from "@/lib/battlemap/fogMask";
import type { ZoneGround } from "@/lib/battlemap/terrainZones";
import { supabase } from "@/lib/supabase";

/**
 * The difficult (#1480) and impassable (#1482) squares of one map that the party has seen, in the picture's cells like
 * the fog. The server leaves out ground still under fog, so a player's path never gives it away. Empty until read.
 */
export function usePlayerGround(placeId: MaybeRefOrGetter<string | null>): ComputedRef<ZoneGround> {
  const tableUi = useTableUiStore();
  const query = useQuery({
    queryKey: computed(() => ["player-ground", toValue(placeId), tableUi.playingAsMemberId] as const),
    queryFn: async ({ queryKey: [, place, playAs] }) => {
      if (!place) throw new Error("usePlayerGround read without a place; enabled guarantees one");
      const { data, error } = await supabase
        .rpc("get_player_ground", { p_map_location_id: place, p_play_as_member_id: playAs ?? undefined })
        .single();
      if (error) throw error;
      return data;
    },
    enabled: () => !!toValue(placeId),
  });
  return computed(() => ({
    difficult: decodeFogMask(query.data.value?.difficult),
    impassable: decodeFogMask(query.data.value?.impassable),
  }));
}
