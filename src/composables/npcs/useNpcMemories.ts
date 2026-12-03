import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { NPC_MEMORIES_KEY } from "@/lib/campaignLiveSync/registry";
import { recordDmNoteTouch } from "@/composables/notes/useDmNote";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useTableUiStore } from "@/aiTable/public/table";
import { SUMMARY_KIND } from "@edge-shared/memoryLayers";
import type { MemorySummary } from "@/lib/npcs/npcMemories";
import type { NpcMemory, NpcMemoryInsert, NpcMemoryUpdate, PlayerNpcMemory } from "@/types/npcMemory.types";

export { NPC_MEMORIES_KEY };

const DM_COLUMNS =
  "id, campaign_id, npc_id, user_id, session_id, kind, body, party_member_ids, audience, audience_members, ai_provenance, secret_entity_type, secret_entity_id, secret_id, keystone, created_at, updated_at";

/**
 * Everything an NPC remembers, oldest first. The DM policy lets the DM read every row. The summary row (kind
 * `summary`, #1021) is left out: it is not a memory of any of the six kinds and has its own card
 * (`useNpcMemorySummary`).
 */
export function useNpcMemories(npcId: MaybeRefOrGetter<string | null | undefined>) {
  return useQuery({
    queryKey: computed(() => [NPC_MEMORIES_KEY, toValue(npcId)] as const),
    queryFn: async ({ queryKey: [, id] }): Promise<NpcMemory[]> => {
      if (!id) throw new Error("useNpcMemories fetched without an NPC");
      const { data, error } = await supabase
        .from("npc_memories")
        .select(DM_COLUMNS)
        .eq("npc_id", id)
        .neq("kind", SUMMARY_KIND)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data as NpcMemory[];
    },
    enabled: () => !!toValue(npcId),
  });
}

/**
 * What this NPC remembers of the story so far, in its own words (#1021): the one `summary` row, written by a model when
 * older memories are folded in. Null until the first fold. The DM reads and edits it; players never do (its audience is
 * always nobody).
 */
export function useNpcMemorySummary(npcId: MaybeRefOrGetter<string | null | undefined>) {
  return useQuery({
    queryKey: computed(() => [NPC_MEMORIES_KEY, "summary", toValue(npcId)] as const),
    queryFn: async ({ queryKey: [, , id] }): Promise<MemorySummary | null> => {
      if (!id) throw new Error("useNpcMemorySummary fetched without an NPC");
      const { data, error } = await supabase
        .from("npc_memories")
        .select("id, body, covers_until")
        .eq("npc_id", id)
        .eq("kind", SUMMARY_KIND)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: () => !!toValue(npcId),
  });
}

/**
 * Files a memory. The campaign comes from the NPC (the trigger overwrites the
 * active one sent here, which the insert type asks for) and the author from the
 * session (column default), so no user is sent. Writing a memory counts as
 * touching the NPC, so it joins the scratchpad's "This session" list.
 */
export function useCreateNpcMemory() {
  const qc = useQueryClient();
  const auth = useAuthStore();
  const campaign = useCampaignStore();
  return useMutation({
    mutationFn: async ({ memory }: { memory: NpcMemoryInsert }): Promise<NpcMemory> => {
      // The normalize trigger overwrites it with the NPC's own campaign; the insert type still asks for one.
      const campaignId = campaign.activeCampaignId;
      if (campaignId === null) throw new Error("useCreateNpcMemory wrote without a campaign");
      const { data, error } = await supabase
        .from("npc_memories")
        .insert({ ...memory, campaign_id: campaignId })
        .select(DM_COLUMNS)
        .single();
      if (error) throw error;
      return data as NpcMemory;
    },
    onSuccess: (row) => {
      void qc.invalidateQueries({ queryKey: [NPC_MEMORIES_KEY] });
      void recordDmNoteTouch(qc, {
        userId: auth.user?.id,
        campaignId: campaign.activeCampaignId,
        type: "npc",
        id: row.npc_id,
      });
    },
  });
}

export function useUpdateNpcMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: NpcMemoryUpdate }) => {
      const { error } = await supabase.from("npc_memories").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [NPC_MEMORIES_KEY] }),
  });
}

export function useDeleteNpcMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("npc_memories").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [NPC_MEMORIES_KEY] }),
  });
}

/**
 * The memories shared with my character: the played character when playing a character,
 * the linked one otherwise (the call names only the played one). Through `get_player_npc_memories` (#1056), never
 * the table: the table is the DM's, since its columns name the entity a
 * disclosed [secret] lives in, and the function returns only what a player may
 * see of a line.
 */
export function useMyNpcMemories(npcId: MaybeRefOrGetter<string | null | undefined>) {
  const auth = useAuthStore();
  const tableUi = useTableUiStore();
  const partyMemberId = computed(() =>
    tableUi.playingAsMemberId ?? auth.linkedPartyMemberId,
  );
  // Only a DM names a character (the one they play); a player reads as their seat and names none.
  const playAsMemberId = computed(() => tableUi.playingAsMemberId);
  return useQuery({
    queryKey: computed(() => [NPC_MEMORIES_KEY, "mine", toValue(npcId), partyMemberId.value, playAsMemberId.value] as const),
    queryFn: async ({ queryKey: [, , id, memberId, playAs] }): Promise<PlayerNpcMemory[]> => {
      if (!id || !memberId) throw new Error("useMyNpcMemories fetched without an NPC and a party member");
      const { data, error } = await supabase.rpc("get_player_npc_memories", {
        p_npc_id: id,
        p_play_as_member_id: playAs ?? undefined,
      });
      if (error) throw error;
      return data as PlayerNpcMemory[];
    },
    enabled: () => !!toValue(npcId) && !!partyMemberId.value,
  });
}
