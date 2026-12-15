import { computed } from "vue";
import { isAnyAiGenerating } from "@/ai/aiGeneratorRegistry";
import { useCampaignSession } from "@/composables/campaign/useCampaignSession";
import { useRunningEncounters } from "@/composables/encounters/useEncounterLive";
import { useCampaignLiveQuests } from "@/composables/quests/useQuestFlow";
import { useCampaignStore } from "@/stores/campaign";
import { useSoundboardStore } from "@/stores/soundboard";
import { useSpotifyStore } from "@/stores/spotify";

/**
 * What the rail's session button says without being opened. `busy` is whether `SessionRail` would be drawing a row
 * under the session: keep the two in step.
 */
export function useRailSignals() {
  const { isRunning } = useCampaignSession();
  const { anyRunning } = useRunningEncounters();
  const { data: liveQuests } = useCampaignLiveQuests();
  const campaign = useCampaignStore();
  const soundboard = useSoundboardStore();
  const spotify = useSpotifyStore();

  const busy = computed(() => {
    if (anyRunning.value || campaign.isPresenting) return true;
    if (!isRunning.value) return false;
    return (
      (liveQuests.value ?? []).some((q) => q.runtime_status === "running") ||
      soundboard.activeAudioCount > 0 ||
      (spotify.isConnected && spotify.isPlaying) ||
      isAnyAiGenerating.value
    );
  });

  return { isRunning, anyRunning, busy };
}
