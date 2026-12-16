/**
 * Who the Familiar is for (#1253, #1449). Every entry point follows one of these rules, so they cannot disagree:
 *
 * - **open** (`useCanOpenFamiliar`): the DM lens with a campaign active, whatever its AI setting. The panel, the Ask
 *   button, `mod+j` and the dock tab: the shelf of roll tables is for every DM.
 * - **ask in words** (`useCanAskInWords`): the same, in a campaign set to Everything (`canGenerate` also says no to a
 *   child account). Anything that reaches a model: the composer, Look up's "Ask the Familiar about…", Suggest, the
 *   Chronicler's draft, "Design it with me", Ooru's greeting and voice.
 * - **the player's** (`useCanOpenPlayerFamiliar`): the player lens with a campaign active. Its own panel (rolls only,
 *   never a model), the player top bar's button, `mod+j` in the player layout, that layout's dock tab and the name die
 *   on a character form.
 */
import { computed, type ComputedRef } from "vue";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";

export function useCanOpenFamiliar(): ComputedRef<boolean> {
  const auth = useAuthStore();
  const campaign = useCampaignStore();
  return computed(() => auth.currentRole === "dm" && campaign.activeCampaignId !== null);
}

export function useCanOpenPlayerFamiliar(): ComputedRef<boolean> {
  const auth = useAuthStore();
  const campaign = useCampaignStore();
  return computed(() => auth.isPlayer && campaign.activeCampaignId !== null);
}

export function useCanAskInWords(): ComputedRef<boolean> {
  const canOpen = useCanOpenFamiliar();
  const campaign = useCampaignStore();
  return computed(() => canOpen.value && campaign.canGenerate);
}
