import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";

/**
 * A character's private backstory opening ("Before play"), kept in `party_member_backstories` apart from the party
 * member row so the public About (`party_members.player_description`) can be read by the whole campaign while this
 * is read only by the character's owner, the player seated at it and the campaign's DM (#1290).
 */
const ROOT = "partyMemberBackstory";

/** The opening, or null when none is written yet or the caller may not read it (RLS answers with no row, not an error). */
export async function fetchBackstoryOpening(partyMemberId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("party_member_backstories")
    .select("opening")
    .eq("party_member_id", partyMemberId)
    .maybeSingle();
  if (error) throw error;
  return data?.opening ?? null;
}

export async function saveBackstoryOpening(partyMemberId: string, opening: string | null): Promise<void> {
  const { error } = await supabase
    .from("party_member_backstories")
    .upsert({ party_member_id: partyMemberId, opening }, { onConflict: "party_member_id" });
  if (error) throw error;
}

export function useBackstoryOpening(memberId: MaybeRefOrGetter<string | null | undefined>) {
  const id = computed(() => toValue(memberId) ?? null);
  return useQuery({
    queryKey: computed(() => [ROOT, id.value]),
    queryFn: () => fetchBackstoryOpening(id.value as string),
    enabled: computed(() => id.value !== null),
  });
}

export function useSaveBackstoryOpening() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ partyMemberId, opening }: { partyMemberId: string; opening: string | null }) =>
      saveBackstoryOpening(partyMemberId, opening),
    onSuccess: (_void, { partyMemberId, opening }) => {
      queryClient.setQueryData([ROOT, partyMemberId], opening);
    },
  });
}
