import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { NPC_MEMORIES_KEY } from "@/lib/campaignLiveSync/registry";
import { recordDmNoteTouch } from "@/composables/notes/useDmNote";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useTableUiStore } from "@/aiTable/public/table";
import type { NpcMemory, NpcMemoryInsert, NpcMemoryUpdate, PlayerNpcMemory } from "@/types/npcMemory.types";

export { NPC_MEMORIES_KEY };

const DM_COLUMNS =
  "id, campaign_id, npc_id, user_id, session_id, kind, body, party_member_ids, audience, audience_members, ai_provenance, secret_entity_type, secret_entity_id, secret_id, created_at, updated_at";

/** Everything an NPC remembers, oldest first. The DM policy lets the DM read every row. */
export function useNpcMemories(npcId: MaybeRefOrGetter<string | null | undefined>) {
  return useQuery({
    queryKey: computed(() => [NPC_MEMORIES_KEY, toValue(npcId)] as const),
    queryFn: async ({ queryKey: [, id] }): Promise<NpcMemory[]> => {
      if (!id) throw new Error("useNpcMemories fetched without an NPC");
      const { data, error } = await supabase
        .from("npc_memories")
        .select(DM_COLUMNS)
        .eq("npc_id", id)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data as NpcMemory[];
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
    mutationFn: async ({ memory }: { memory: NpcMemoryInsert; npcLabel: string }): Promise<NpcMemory> => {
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
    onSuccess: (row, { npcLabel }) => {
      void qc.invalidateQueries({ queryKey: [NPC_MEMORIES_KEY] });
      void recordDmNoteTouch(qc, {
        userId: auth.user?.id,
        campaignId: campaign.activeCampaignId,
        type: "npc",
        id: row.npc_id,
        label: npcLabel,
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
