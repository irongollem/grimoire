import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { fetchBackstoryOpening, saveBackstoryOpening } from "@/lib/party/backstoryOpening";

/**
 * The hooks over a character's private backstory opening ("Before play", #1290). The reads and writes themselves,
 * and who may make them, are in `lib/party/backstoryOpening.ts`.
 */
const ROOT = "partyMemberBackstory";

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
