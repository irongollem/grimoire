import { computed } from "vue";
import { defaultStartFightPref, planStart, rememberedPref, type StartPlan } from "@/lib/encounters/startFight";
import { useCampaignStore } from "@/stores/campaign";
import { useEncountersUiStore } from "@/stores/ui/encounters";

/** The campaign's remembered answer to the Start fight sheet, and what a new answer means (#1437). */
export function useStartFightPref() {
  const campaign = useCampaignStore();
  const ui = useEncountersUiStore();

  const remembered = computed(() =>
    campaign.activeCampaignId ? ui.startFightPrefFor(campaign.activeCampaignId).value : defaultStartFightPref(),
  );

  /** Remembers what the sheet was answered and returns the plan it means. */
  function planFromChoice(choice: StartPlan): StartPlan {
    const campaignId = campaign.activeCampaignId;
    if (campaignId) ui.startFightPrefFor(campaignId).value = rememberedPref(remembered.value, choice);
    return planStart(choice, !!campaignId);
  }

  return { remembered, planFromChoice };
}
