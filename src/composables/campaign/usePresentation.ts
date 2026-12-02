import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { isSameThing, presentationColumns, presentationOf, type PresentedKind, type PresentedTarget } from "@/lib/moments/presented";
import { useToast } from "@/composables/useToast";
import { useCampaignStore } from "@/stores/campaign";
import type { Campaign } from "@/types/campaign.types";

const PRESENTED_SELECT = "presented_npc_id, presented_location_id, presented_document_id, presented_notice_board_id, presented_at";
type PresentedRow = Pick<
  Campaign,
  "presented_npc_id" | "presented_location_id" | "presented_document_id" | "presented_notice_board_id" | "presented_at"
>;

/**
 * Writes the campaign's one presentation (#1299). Presenting always writes a fresh `presented_at` too: the server
 * stamps the moment whenever the entry changes, and presenting the same thing again is a change, so it reopens on
 * the players' screens that closed it. Stopping clears the entry; the server clears the moment with it.
 */
export async function writePresentation(campaignId: string, target: PresentedTarget | null): Promise<PresentedRow> {
  const { data, error } = await supabase
    .from("campaigns")
    .update({ ...presentationColumns(target), ...(target ? { presented_at: new Date().toISOString() } : {}) })
    .eq("id", campaignId)
    .select(PRESENTED_SELECT)
    .single();
  if (error) throw error;
  return data;
}

/** What the campaign is presenting now, read from the active campaign row (live through the campaigns ring). */
export function usePresented() {
  const store = useCampaignStore();
  return computed(() => presentationOf(store.activeCampaign));
}

/** Whether this very thing is what the table is being shown. */
export function useIsPresented(kind: PresentedKind, id: MaybeRefOrGetter<string | null | undefined>) {
  const presented = usePresented();
  return computed(() => {
    const thing = toValue(id);
    return !!thing && isSameThing(presented.value, { kind, id: thing });
  });
}

function usePresentationWrite() {
  const store = useCampaignStore();
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (target: PresentedTarget | null) => {
      const id = store.activeCampaignId;
      if (!id) throw new Error("A presentation was written without an active campaign");
      return writePresentation(id, target);
    },
    onSuccess: (row) => {
      // The store holds the row every screen reads, so it moves with the write rather than waiting for the ring.
      if (store.activeCampaign) store.activeCampaign = { ...store.activeCampaign, ...row };
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    },
    onError: (e) => toast.error(toast.fromError(e)),
  });
}

/** Presents one thing, replacing whatever was on the table. */
export function usePresent() {
  const write = usePresentationWrite();
  return { present: (target: PresentedTarget) => write.mutate(target), isPending: write.isPending };
}

/** Takes it off the table. A card a player has not closed stays on their screen, saying the DM has moved on. */
export function useStopPresenting() {
  const write = usePresentationWrite();
  return { stop: () => write.mutate(null), isPending: write.isPending };
}
