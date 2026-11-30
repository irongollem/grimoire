import { useUpdateQuestBeat } from "@/composables/quests/useQuestFlow";
import type { AudienceValue } from "@/types/audience.types";
import type { QuestBeat } from "@/types/quest.types";

/**
 * The one write of a beat's audience (#1194, #1292 PR 6a): the party, or the
 * named members. "Nobody" is never written here; it would show the beat to no
 * one, which is what Hidden is for.
 */
export function useSetBeatAudience() {
  const updateBeat = useUpdateQuestBeat();
  return async function setBeatAudience(beat: Pick<QuestBeat, "id" | "quest_id" | "updated_at">, value: AudienceValue) {
    if (value.audience === "nobody") throw new Error("A beat needs at least one person to show it to.");
    await updateBeat.mutateAsync({ id: beat.id, questId: beat.quest_id, expectedUpdatedAt: beat.updated_at, update: { audience: value.audience, audience_members: value.audience_members } });
  };
}
