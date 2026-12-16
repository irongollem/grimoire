/**
 * Pins a rolled rumour to a notice board (#1449 round 4a): a draft pin (`status: "draft"`, off the board and unseen
 * until the DM puts it up), a note with the rumour as its text. `loadBoards` is the campaign's list, for the card's board
 * picker; `pinRumour(boardId, text)` is the write.
 */
import { useQueryClient } from "@tanstack/vue-query";
import { useCampaignStore } from "@/stores/campaign";
import { NOTICE_BOARDS_KEY } from "@/lib/campaignLiveSync/registry";
import { fetchNoticeBoards, useCreateNoticeBoardPin } from "@/composables/noticeBoards/useNoticeBoards";
import type { NoticeBoard } from "@/types/noticeBoard.types";
import type { AskRunPart } from "@/lib/ask/askAdapter";

export function useRumourPin() {
  const campaign = useCampaignStore();
  const queryClient = useQueryClient();
  const { mutateAsync: createPin } = useCreateNoticeBoardPin();

  /**
   * The campaign's boards, read when asked (the Familiar's panel is mounted on every page, so no query of its own), under
   * the same key as `useNoticeBoards` so the board pages and this share one read. Empty when the boards cannot be read.
   */
  async function loadBoards(): Promise<NoticeBoard[]> {
    const campaignId = campaign.activeCampaignId;
    if (!campaignId) return [];
    try {
      return await queryClient.fetchQuery({ queryKey: [NOTICE_BOARDS_KEY, campaignId] as const, queryFn: () => fetchNoticeBoards(campaignId), staleTime: 30_000 });
    } catch {
      return [];
    }
  }

  async function pinRumour(boardId: string, text: string): Promise<AskRunPart> {
    const campaignId = campaign.activeCampaignId;
    if (!campaignId) return { label: "Pin", ok: false, credits: 0, error: "No active campaign selected." };
    try {
      await createPin({ campaign_id: campaignId, board_id: boardId, style: "note", body: text, status: "draft" });
      return { label: "Pin", ok: true, credits: 0 };
    } catch (e) {
      return { label: "Pin", ok: false, credits: 0, error: e instanceof Error ? e.message : "The rumour could not be pinned." };
    }
  }

  return { loadBoards, pinRumour };
}
