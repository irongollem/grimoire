import { computed, onBeforeUnmount } from "vue";
import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { MY_UNREAD_KEY, UNREAD_KINDS, type UnreadRow } from "@/composables/player/useMyUnread";
import { useCampaignStore } from "@/stores/campaign";

const KEY = "player_read_items";
/** The kinds `get_my_unread` judges: marking one read refreshes that set. */

/** The markers of one entity type, keyed by the bare entity id. */
type ReadMap = Map<string, Date>;

async function fetchReadMap(campaignId: string, entityType: string): Promise<ReadMap> {
  const user = getCurrentUser();
  if (!user) return new Map();
  const { data, error } = await supabase
    .from("player_read_items")
    .select("entity_id, read_at")
    .eq("user_id", user.id)
    .eq("campaign_id", campaignId)
    .eq("entity_type", entityType);
  if (error) throw error;
  const map: ReadMap = new Map();
  for (const row of data) map.set(row.entity_id, new Date(row.read_at));
  return map;
}

/**
 * Read markers for one entity type: `readAt` is keyed by the bare entity id, and `isNew(id)` says whether the caller has
 * never opened the thing. An edit does not make it new again (#1292: "new" means newly shown to you). False until the markers have
 * loaded, so a page does not light up and go dark.
 */
export function useReadItems(entityType: string) {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);

  const query = useQuery({
    // The type sits in an array so `useMarkRead` finds every cached entry that covers it.
    queryKey: computed(() => [KEY, campaignId.value, [entityType]] as const),
    queryFn: ({ queryKey: [, cid] }) => {
      if (!cid) throw new Error("useReadItems fetched without a campaign — enabled guarantees it's set");
      return fetchReadMap(cid, entityType);
    },
    enabled: () => !!campaignId.value,
  });

  function isNew(entityId: string): boolean {
    const markers = query.data.value;
    return markers !== undefined && !markers.has(entityId);
  }

  return { ...query, readAt: query.data, isNew };
}

export function useMarkRead() {
  const qc = useQueryClient();
  const campaign = useCampaignStore();

  return useMutation({
    // `read_at` is the server's clock (a trigger stamps it): a phone running behind must not leave a thing unread for good.
    mutationFn: async ({ entityType, entityId }: { entityType: string; entityId: string }) => {
      const user = getCurrentUser();
      if (!user || !campaign.activeCampaignId) return;
      const { error } = await supabase
        .from("player_read_items")
        .upsert(
          {
            user_id: user.id,
            campaign_id: campaign.activeCampaignId,
            entity_type: entityType,
            entity_id: entityId,
          },
          { onConflict: "user_id,entity_type,entity_id" },
        );
      if (error) throw error;
    },
    onMutate: async ({ entityType, entityId }) => {
      // Every cached marker set for this campaign that covers the type.
      const filters = {
        queryKey: [KEY, campaign.activeCampaignId],
        predicate: (q: { queryKey: readonly unknown[] }) => {
          const types = q.queryKey[2];
          return Array.isArray(types) && types.includes(entityType);
        },
      };
      await qc.cancelQueries(filters);
      const prev = qc.getQueriesData<ReadMap>(filters);
      qc.setQueriesData<ReadMap>(filters, (old) => {
        const next: ReadMap = new Map(old ?? []);
        next.set(entityId, new Date());
        return next;
      });
      // A person, place, handout, note, puzzle, quest or board leaves the unread set at once; the server's answer follows on settle.
      const unreadFilters = { queryKey: MY_UNREAD_KEY };
      await qc.cancelQueries(unreadFilters);
      const prevUnread = qc.getQueriesData<UnreadRow[]>(unreadFilters);
      qc.setQueriesData<UnreadRow[]>(unreadFilters, (old) => old?.filter((r) => !(r.kind === entityType && r.entity_id === entityId)));
      return { prev, prevUnread };
    },
    onError: (_err, _vars, ctx) => {
      if (!ctx) return;
      for (const [key, data] of ctx.prev) qc.setQueryData(key, data);
      for (const [key, data] of ctx.prevUnread) qc.setQueryData(key, data);
    },
    onSettled: (_data, _err, { entityType }) => {
      if ((UNREAD_KINDS as readonly string[]).includes(entityType)) void qc.invalidateQueries({ queryKey: MY_UNREAD_KEY });
    },
  });
}

/**
 * Marks read, as the page is left, what it showed that was new: for a page whose things are read in full without a click. On the
 * way out and not on sight, so the dot is still there to be seen. `isNew` is the caller's, from the markers it already reads.
 */
export function useReadOnLeave(entityType: string, shownIds: () => readonly string[], isNew: (id: string) => boolean): void {
  const { mutate } = useMarkRead();
  onBeforeUnmount(() => {
    for (const entityId of shownIds()) if (isNew(entityId)) mutate({ entityType, entityId });
  });
}
