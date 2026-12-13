import { useTestRun } from "@/composables/encounters/useTestRun";
import { computed } from "vue";
import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { useCampaignStore } from "@/stores/campaign";
import { useAuthStore } from "@/stores/auth";
import { useTableUiStore } from "@/aiTable/public/table";
import { wholePartyAudience } from "@/lib/reveal";
import type { AudienceValue } from "@/types/audience.types";
import type { DiscoveredMonster, DiscoveredMonsterInsert, Monster } from "@/types/monster.types";

const QUERY_KEY = "discovered-monsters";

// ── DM: all discoveries for the active campaign ────────────────────────────

export function useCampaignDiscoveries() {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, campaignId.value] as const),
    queryFn: async ({ queryKey: [, cid] }) => {
      if (cid === null) throw new Error("useCampaignDiscoveries fetched without a campaign");
      const { data, error } = await supabase
        .from("discovered_monsters")
        .select("*")
        .eq("campaign_id", cid)
        .order("discovered_at", { ascending: false })
    .overrideTypes<DiscoveredMonster[], { merge: false }>();
      if (error) throw error;
      return data;
    },
    enabled: () => !!campaignId.value,
  });
}

/** Returns a Set of monster keys (monster_id or library_monster_id) that are discovered. */
export function useDiscoveredKeys() {
  const { data } = useCampaignDiscoveries();
  return computed<Set<string>>(() => {
    const s = new Set<string>();
    for (const d of data.value ?? []) {
      if (d.monster_id) s.add(d.monster_id);
      if (d.library_monster_id)   s.add(d.library_monster_id);
    }
    return s;
  });
}

// ── Toggle a monster's discovery (share / unshare) ─────────────────────────

export function useToggleMonsterDiscovery() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();

  return useMutation({
    mutationFn: async ({
      monster,
      currentDiscovery,
      audience = wholePartyAudience(),
    }: {
      monster: Pick<Monster, "id" | "is_shared">;
      currentDiscovery: DiscoveredMonster | undefined;
      audience?: AudienceValue;
    }) => {
      const campaignId = campaign.activeCampaignId!;
      if (currentDiscovery) {
        await supabase.from("discovered_monsters").delete().eq("id", currentDiscovery.id);
        return null;
      } else {
        const insert: DiscoveredMonsterInsert = {
          campaign_id: campaignId,
          monster_id:  monster.is_shared ? null : monster.id,
          library_monster_id:    monster.is_shared ? monster.id : null,
          ...audience,
        };
        const { data, error } = await supabase.from("discovered_monsters").insert(insert).select().single()
    .overrideTypes<DiscoveredMonster, { merge: false }>();
        if (error) throw error;
        return data;
      }
    },
    onMutate: async ({ monster, currentDiscovery, audience = wholePartyAudience() }) => {
      const queryKey = [QUERY_KEY, campaign.activeCampaignId];
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData(queryKey);
      if (currentDiscovery) {
        queryClient.setQueryData(queryKey, (old: DiscoveredMonster[] | undefined) =>
          (old ?? []).filter((d) => d.id !== currentDiscovery.id),
        );
      } else {
        const optimistic: DiscoveredMonster = {
          id: "optimistic",
          campaign_id: campaign.activeCampaignId!,
          monster_id: monster.is_shared ? null : monster.id,
          library_monster_id: monster.is_shared ? monster.id : null,
          ...audience,
          reveal_stats: false,
          session_id: null,
          discovered_at: new Date().toISOString(),
        };
        queryClient.setQueryData(queryKey, (old: DiscoveredMonster[] | undefined) =>
          [...(old ?? []), optimistic],
        );
      }
      return { previous };
    },
    onSuccess: (data) => {
      // Replace the optimistic placeholder with the real record (gives it a proper UUID
      // so subsequent visibility/stats mutations target the correct DB row).
      if (data) {
        const queryKey = [QUERY_KEY, campaign.activeCampaignId];
        queryClient.setQueryData(queryKey, (old: DiscoveredMonster[] | undefined) =>
          (old ?? []).map((d) => (d.id === "optimistic" ? data : d)),
        );
      }
    },
    onError: (_err, _vars, ctx: { previous: unknown } | undefined) => {
      if (ctx?.previous !== undefined)
        queryClient.setQueryData([QUERY_KEY, campaign.activeCampaignId], ctx.previous);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, campaign.activeCampaignId] }),
  });
}

/** Update who can see a specific discovery. */
export function useUpdateDiscoveryVisibility() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  return useMutation({
    mutationFn: async ({ id, audience }: { id: string; audience: AudienceValue }) => {
      const { error } = await supabase.from("discovered_monsters").update({ audience: audience.audience, audience_members: audience.audience_members }).eq("id", id);
      if (error) throw error;
    },
    onMutate: async ({ id, audience }) => {
      const queryKey = [QUERY_KEY, campaign.activeCampaignId];
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData(queryKey);
      queryClient.setQueryData(queryKey, (old: DiscoveredMonster[] | undefined) =>
        (old ?? []).map((d) => (d.id === id ? { ...d, ...audience } : d)),
      );
      return { previous };
    },
    onError: (_err, _vars, ctx: { previous: unknown } | undefined) => {
      if (ctx?.previous !== undefined)
        queryClient.setQueryData([QUERY_KEY, campaign.activeCampaignId], ctx.previous);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, campaign.activeCampaignId] }),
  });
}

/** Toggle whether the full stat block is revealed to players. */
export function useUpdateDiscoveryStats() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  return useMutation({
    mutationFn: async ({ id, revealStats }: { id: string; revealStats: boolean }) => {
      const { error } = await supabase
        .from("discovered_monsters")
        .update({ reveal_stats: revealStats })
        .eq("id", id);
      if (error) throw error;
    },
    onMutate: async ({ id, revealStats }) => {
      const queryKey = [QUERY_KEY, campaign.activeCampaignId];
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData(queryKey);
      queryClient.setQueryData(queryKey, (old: DiscoveredMonster[] | undefined) =>
        (old ?? []).map((d) => (d.id === id ? { ...d, reveal_stats: revealStats } : d)),
      );
      return { previous };
    },
    onError: (_err, _vars, ctx: { previous: unknown } | undefined) => {
      if (ctx?.previous !== undefined)
        queryClient.setQueryData([QUERY_KEY, campaign.activeCampaignId], ctx.previous);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, campaign.activeCampaignId] }),
  });
}

// ── Bulk auto-discover revealed monsters at end of combat ───────────────────
// audience: who should see the discovery. The runner passes the party; a player sharing for their own character passes them.

export function useAutoDiscoverMonsters() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  const run = useTestRun();

  return useMutation({
    mutationFn: async ({
      monsters,
      audience,
    }: {
      monsters: Pick<Monster, "id" | "is_shared">[];
      audience: AudienceValue;
    }) => {
      if (run.active()) return;
      const campaignId = campaign.activeCampaignId!;

      // Fetch existing discoveries to deduplicate
      const { data: existing, error: existingError } = await supabase
        .from("discovered_monsters")
        .select("monster_id, library_monster_id")
        .eq("campaign_id", campaignId);
      if (existingError) throw existingError;

      const existingMonsterIds = new Set((existing ?? []).map((d) => d.monster_id).filter(Boolean));
      const existingSlugs = new Set((existing ?? []).map((d) => d.library_monster_id).filter(Boolean));

      const toInsert: DiscoveredMonsterInsert[] = monsters
        .filter((m) => {
          if (m.is_shared) return !existingSlugs.has(m.id);
          return !existingMonsterIds.has(m.id);
        })
        .map((m) => ({
          campaign_id: campaignId,
          monster_id: m.is_shared ? null : m.id,
          library_monster_id: m.is_shared ? m.id : null,
          ...audience,
        }));

      if (toInsert.length === 0) return [];

      const { data, error } = await supabase
        .from("discovered_monsters")
        .insert(toInsert)
        .select()
    .overrideTypes<DiscoveredMonster[], { merge: false }>();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, campaign.activeCampaignId] });
    },
  });
}

// ── Player: monsters visible to this player ────────────────────────────────

/**
 * What this character has discovered: `get_player_discoveries` names the character. A DM reading one character's sheet
 * passes that character as `viewAs`; otherwise a DM at the AI table passes the one they play. A player names nobody: the
 * server refuses a non-DM who names a character (reader_of, 42501) and reads a player as their own seat.
 */
export function usePlayerDiscoveries(viewAs: () => string | null = () => null) {
  const campaign = useCampaignStore();
  const tableUi = useTableUiStore();
  const auth = useAuthStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, "player", campaignId.value, (auth.isDM ? viewAs() : null) ?? tableUi.playingAsMemberId] as const),
    queryFn: async ({ queryKey: [, , cid, playAs] }) => {
      if (cid === null) throw new Error("usePlayerDiscoveries fetched without a campaign");
      const { data, error } = await supabase.rpc("get_player_discoveries", {
        p_campaign_id: cid,
        p_play_as_member_id: playAs ?? undefined,
      })
    .overrideTypes<DiscoveredMonster[], { merge: false }>();
      if (error) throw error;
      return data ?? [];
    },
    enabled: () => !!campaignId.value,
  });
}
