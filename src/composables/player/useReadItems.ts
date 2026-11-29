import { computed } from "vue";
import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { MY_UNREAD_KEY, type UnreadRow } from "@/composables/player/useMyUnread";
import { useCampaignStore } from "@/stores/campaign";

const KEY = "player_read_items";
/** The kinds `get_my_unread` judges: marking one read refreshes that set. */
const UNREAD_KINDS: readonly string[] = ["npc", "location", "handout", "note", "puzzle", "quest", "notice_board", "discovery"];
// Items not updated after this date are considered pre-read for existing users,
// preventing everything from appearing as "new" on first feature deployment.
const FEATURE_LAUNCH = new Date("2026-05-03");

/** One cache entry holds the markers of every type its caller asked for, keyed
 *  `${entityType}:${entityId}` (type names contain no colon). */
type ReadMap = Map<string, Date>;

function markerKey(entityType: string, entityId: string): string {
  return `${entityType}:${entityId}`;
}

async function fetchReadMap(campaignId: string, entityTypes: readonly string[]): Promise<ReadMap> {
  const user = getCurrentUser();
  if (!user) return new Map();
  const { data, error } = await supabase
    .from("player_read_items")
    .select("entity_type, entity_id, read_at")
    .eq("user_id", user.id)
    .eq("campaign_id", campaignId)
    .in("entity_type", [...entityTypes]);
  if (error) throw error;
  const map: ReadMap = new Map();
  for (const row of data) map.set(markerKey(row.entity_type, row.entity_id), new Date(row.read_at));
  return map;
}

/**
 * Read markers for several entity types in ONE request (#999). The player
 * portal's unread dots need four types (quest, puzzle, handout, note); they used
 * to be four queries differing only in `entity_type`. The returned `isNew`
 * takes the type as its first argument, so one entry serves them all.
 */
export function useReadMarkers(entityTypes: readonly string[]) {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  // Sorted so the same set of types always lands on the same cache entry.
  const types = [...entityTypes].sort();

  const query = useQuery({
    queryKey: computed(() => [KEY, campaignId.value, types] as const),
    queryFn: ({ queryKey: [, cid, ts] }) => {
      if (!cid) throw new Error("useReadMarkers fetched without a campaign — enabled guarantees it's set");
      return fetchReadMap(cid, ts);
    },
    enabled: () => !!campaignId.value,
  });

  // updatedAt: provide for re-flagging on DM edit; omit for "never-read only" (e.g. bestiary)
  function isNew(entityType: string, entityId: string, updatedAt?: string): boolean {
    const readAt = query.data.value?.get(markerKey(entityType, entityId));
    if (!readAt) {
      if (!updatedAt) return false;
      return new Date(updatedAt) > FEATURE_LAUNCH;
    }
    if (!updatedAt) return false;
    return new Date(updatedAt) > readAt;
  }

  return { ...query, isNew };
}

/**
 * Read markers for one entity type. `readAt` is keyed by the bare entity id;
 * the shared entry's `data` (keyed `${type}:${id}`) is deliberately not passed
 * through. The People page once looked up a bare id in it, found no NPC ever
 * read, and kept every revealed person face down in "New to you" for good.
 */
export function useReadItems(entityType: string) {
  const { isNew, data, ...query } = useReadMarkers([entityType]);
  const prefix = `${entityType}:`;
  const readAt = computed<ReadonlyMap<string, Date> | undefined>(() => {
    const all = data.value;
    if (!all) return undefined;
    const own = new Map<string, Date>();
    for (const [key, at] of all) if (key.startsWith(prefix)) own.set(key.slice(prefix.length), at);
    return own;
  });
  return { ...query, readAt, isNew: (entityId: string, updatedAt?: string) => isNew(entityType, entityId, updatedAt) };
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
        next.set(markerKey(entityType, entityId), new Date());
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
