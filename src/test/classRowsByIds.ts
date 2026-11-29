import { computed } from "vue";
import type { CharacterClass } from "@/types/multiclass.types";

/**
 * Stands in for `useRowsByIds` in a roster component's test, so the real
 * `useMemberClassLabels` runs without a QueryClient: it answers with the given
 * `character_classes` rows, grouped by character the way the real reader does.
 * Use as `vi.mock("@/composables/useRowsByIds", async (orig) => ({ ...(await orig()), useRowsByIds: (await import("@/test/classRowsByIds")).classRowsByIds(() => mocks.classes) }))`.
 */
export function classRowsByIds(rows: () => readonly Partial<CharacterClass>[]) {
  return () => ({
    data: computed(() => {
      const byMember = new Map<string, Partial<CharacterClass>[]>();
      for (const row of rows()) {
        const list = byMember.get(row.party_member_id ?? "") ?? [];
        list.push(row);
        byMember.set(row.party_member_id ?? "", list);
      }
      return byMember;
    }),
    isLoading: computed(() => false),
  });
}
