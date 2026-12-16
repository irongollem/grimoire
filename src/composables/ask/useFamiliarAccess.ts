/**
 * Who the Familiar is for (#1253, #1449). Two rules, and every entry point follows one of them, so they cannot
 * disagree:
 *
 * - **open** (`useCanOpenFamiliar`): the DM lens with a campaign active, whatever its AI setting. The panel, the Ask
 *   button, `mod+j` and the dock tab: the shelf of roll tables is for every DM.
 * - **ask in words** (`useCanAskInWords`): the same, in a campaign set to Everything (`canGenerate` also says no to a
 *   child account). Anything that reaches a model: the composer, Look up's "Ask the Familiar about…", Suggest, the
 *   Chronicler's draft, "Design it with me", Ooru's greeting and voice.
 */
import { computed, type ComputedRef } from "vue";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";

export function useCanOpenFamiliar(): ComputedRef<boolean> {
  const auth = useAuthStore();
  const campaign = useCampaignStore();
  return computed(() => auth.currentRole === "dm" && campaign.activeCampaignId !== null);
}

export function useCanAskInWords(): ComputedRef<boolean> {
  const canOpen = useCanOpenFamiliar();
  const campaign = useCampaignStore();
  return computed(() => canOpen.value && campaign.canGenerate);
}
