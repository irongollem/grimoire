import { computed } from "vue";
import { useLocation } from "@/composables/locations/useLocations";
import { useNpc } from "@/composables/npcs/useNpcs";
import { useNoticeBoard } from "@/composables/noticeBoards/useNoticeBoards";
import { usePresented } from "@/composables/campaign/usePresentation";
import { tableCardFor, type TableCard } from "@/lib/moments/presentedTable";
import { useScriptoriumDocument } from "@/scriptorium/public/composables/useScriptorium";
import { useCampaignStore } from "@/stores/campaign";

/**
 * What the Table screen shows of the DM's presentation (#1299), or null: when the campaign sends presentations to the
 * Table screen, what is presented is read as the DM (the screen is the DM's own window) and drawn only if the whole
 * party may see it, so the room never reads what only some of the players hold.
 */
export function useTablePresentation() {
  const campaign = useCampaignStore();
  const presented = usePresented();
  const sends = computed(() => campaign.activeCampaign?.presents_on_table_screen === true);
  const idOf = (kind: "npc" | "location" | "handout" | "noticeBoard") =>
    computed(() => (sends.value && presented.value?.kind === kind ? presented.value.id : ""));
  const npcId = idOf("npc");
  const locationId = idOf("location");
  const handoutId = idOf("handout");
  const boardId = idOf("noticeBoard");

  const { data: npc } = useNpc(npcId);
  const { data: location } = useLocation(computed(() => locationId.value || null));
  const { data: handout } = useScriptoriumDocument(handoutId);
  const { data: board } = useNoticeBoard(boardId);

  return computed<TableCard | null>(() => {
    const kind = sends.value ? presented.value?.kind : null;
    if (kind === "npc" && npc.value) return tableCardFor({ kind, row: npc.value });
    if (kind === "location" && location.value) return tableCardFor({ kind, row: location.value });
    if (kind === "handout" && handout.value) return tableCardFor({ kind, row: handout.value });
    if (kind === "noticeBoard" && board.value) return tableCardFor({ kind, row: board.value });
    return null;
  });
}
