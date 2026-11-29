import { computed } from "vue";
import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { MY_UNREAD_KEY, type UnreadRow } from "@/composables/player/useMyUnread";
import { useCampaignStore } from "@/stores/campaign";

const KEY = "player_read_items";
/** The kinds `get_my_unread` judges: marking one read refreshes that set. */
const UNREAD_KINDS: readonly string[] = ["npc", "location", "handout", "note", "puzzle", "quest", "notice_board", "discovery", "canon_told", "canon_lore", "canon_backstory"];
// Items not updated after this date are considered pre-read for existing users,
// preventing everything from appearing as "new" on first feature deployment.
// The kinds `get_my_unread` does not judge (journal entries, tomes, downtime outcomes) still use it.
const FEATURE_LAUNCH = new Date("2026-05-03");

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
 * Read markers for one entity type: `readAt` is keyed by the bare entity id, and `isNew(id, updatedAt)` says whether the
 * thing changed after the player last read it (`updatedAt` omitted: "never read" only, as the bestiary asks).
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

  function isNew(entityId: string, updatedAt?: string): boolean {
    const readAt = query.data.value?.get(entityId);
    if (!readAt) {
      if (!updatedAt) return false;
      return new Date(updatedAt) > FEATURE_LAUNCH;
    }
    if (!updatedAt) return false;
    return new Date(updatedAt) > readAt;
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
      if (UNREAD_KINDS.includes(entityType)) void qc.invalidateQueries({ queryKey: MY_UNREAD_KEY });
    },
  });
}
