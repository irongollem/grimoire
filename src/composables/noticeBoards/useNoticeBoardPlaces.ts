/**
 * Where each notice board hangs (#1460, design 13 frame 26: "The market post / Redbrook · 6 notices"). A board hangs
 * at a place through a `location_placements` row, so this reads those rows once for every board and gives the
 * place ids per board, earliest first. The names come from the places list the Atlas already holds.
 */
import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { getCurrentUser, supabase } from "@/lib/supabase";

interface BoardPlacementRow {
  notice_board_id: string | null;
  location_id: string;
}

export function useNoticeBoardPlaces() {
  const { data } = useQuery({
    // Under the placements key, so a board hung or taken down redraws the caption.
    queryKey: ["location-placements", "notice-board-places"] as const,
    queryFn: async () => {
      const user = getCurrentUser();
      if (!user) throw new Error("Notice board places read without a signed-in user");
      const { data: rows, error } = await supabase
        .from("location_placements")
        .select("notice_board_id, location_id")
        .not("notice_board_id", "is", null)
        .order("created_at", { ascending: true })
        .overrideTypes<BoardPlacementRow[], { merge: false }>();
      if (error) throw error;
      return rows;
    },
  });
  return computed(() => {
    const byBoard = new Map<string, string[]>();
    for (const row of data.value ?? []) {
      if (row.notice_board_id === null) continue;
      const ids = byBoard.get(row.notice_board_id);
      if (ids) ids.push(row.location_id);
      else byBoard.set(row.notice_board_id, [row.location_id]);
    }
    return byBoard;
  });
}
