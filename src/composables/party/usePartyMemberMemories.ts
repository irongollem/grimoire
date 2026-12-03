import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { SUMMARY_KIND } from "@edge-shared/memoryLayers";
import { supabase } from "@/lib/supabase";
import { PARTY_MEMBER_MEMORIES_KEY } from "@/lib/campaignLiveSync/registry";
import type { MemorySummary } from "@/lib/npcs/npcMemories";

/** One thing a party member lived through while someone else played them. */
export interface PartyMemberMemory {
  id: string;
  kind: string;
  body: string;
  /** Always sent to the character's call, however old (#1021). */
  keystone: boolean;
  created_at: string;
}

const LIMIT = 50;

/**
 * What a party member lived through while the AI played them (#1021 row 26), newest first. Their own player reads
 * it, and the campaign's DM. Both filters are in the query: the policy is a ceiling (a DM may read every party
 * member's), and this reads one character's in one campaign. Refreshed by the `party_member_memories` ring.
 * The summary row (kind `summary`) is not a memory: it is read by `usePartyMemberMemorySummary`.
 */
export function usePartyMemberMemories(memberId: MaybeRefOrGetter<string | null>, campaignId: MaybeRefOrGetter<string | null>) {
  return useQuery({
    queryKey: computed(() => [PARTY_MEMBER_MEMORIES_KEY, toValue(campaignId), toValue(memberId)] as const),
    queryFn: async ({ queryKey: [, campaign, member] }): Promise<PartyMemberMemory[]> => {
      if (!campaign || !member) throw new Error("usePartyMemberMemories read without a campaign and a character");
      const { data, error } = await supabase
        .from("party_member_memories")
        .select("id, kind, body, keystone, created_at")
        .eq("campaign_id", campaign)
        .eq("party_member_id", member)
        .neq("kind", SUMMARY_KIND)
        .order("created_at", { ascending: false })
        .limit(LIMIT);
      if (error) throw error;
      return data;
    },
    enabled: () => !!toValue(memberId) && !!toValue(campaignId),
  });
}

/** The character's own account of the story so far (#1021), or null before the first fold. */
export function usePartyMemberMemorySummary(memberId: MaybeRefOrGetter<string | null>, campaignId: MaybeRefOrGetter<string | null>) {
  return useQuery({
    queryKey: computed(() => [PARTY_MEMBER_MEMORIES_KEY, "summary", toValue(campaignId), toValue(memberId)] as const),
    queryFn: async ({ queryKey: [, , campaign, member] }): Promise<MemorySummary | null> => {
      if (!campaign || !member) throw new Error("usePartyMemberMemorySummary read without a campaign and a character");
      const { data, error } = await supabase
        .from("party_member_memories")
        .select("id, body, covers_until")
        .eq("campaign_id", campaign)
        .eq("party_member_id", member)
        .eq("kind", SUMMARY_KIND)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: () => !!toValue(memberId) && !!toValue(campaignId),
  });
}

/**
 * The DM's two edits of a party member's ledger (#1021): pin or unpin a memory, or reword the summary's `body`.
 * Never `covers_until`: that is the fold's mark and is not in the patch type.
 */
export function useUpdatePartyMemberMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: { keystone: boolean } | { body: string } }) => {
      const { error } = await supabase.from("party_member_memories").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [PARTY_MEMBER_MEMORIES_KEY] }),
  });
}
