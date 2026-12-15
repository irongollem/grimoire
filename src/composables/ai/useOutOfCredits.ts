import { useAiCredits } from "@/composables/ai/useAiCredits";
import { useToast } from "@/composables/useToast";
import { useAiUseGate } from "@/composables/ai/useAiUseGate";
import { outOfCreditsState as needed } from "@/composables/ai/outOfCreditsState";

// The open state lives in outOfCreditsState.ts, apart from this composable on
// purpose (#999): `useOutOfCredits()` calls `useAiCredits()`, which issues the
// balance, bucket and cost queries, and imports the AI-use notice gate, while
// the dialog shell is mounted for every signed-in user on every page.
export { outOfCreditsNeeded } from "@/composables/ai/outOfCreditsState";

/**
 * The credit gate every AI action goes through before it spends anything.
 *
 * `requireCredits(cost)` resolves true when the action may run. Await it
 * before showing any progress: it first asks the AI-use notice of a DM who
 * has not seen it (`useAiUseGate`, #1437 l5), and resolves false, silently,
 * when they choose Not now. Otherwise, when the balance is short, it opens
 * the "not enough credits" dialog and resolves false. The dialog lets
 * the DM buy a pack on the spot (and, on Free, subscribe) — being blocked
 * mid-prep is exactly when they want to buy, and a disabled button that sends
 * them hunting for Billing loses that moment. A generate button therefore stays
 * clickable when the balance is short; the click is what opens the dialog.
 *
 * A null cost is a price that is not known yet (`useCampaignProviders` before
 * provider_config loads, or with no provider the campaign could use). The
 * action is refused with a toast rather than sent to a server that would only
 * answer "not available". A read that failed recovers by itself: TanStack
 * refetches an errored query with no data when the next component mounts it
 * and on window focus.
 */
export function useOutOfCredits() {
  const { affordable } = useAiCredits();
  const toast = useToast();

  function openOutOfCredits(credits: number) {
    needed.value = credits;
  }

  const { ensureAiNotice } = useAiUseGate();

  async function requireCredits(credits: number | null): Promise<boolean> {
    if (credits === null) {
      toast.error("AI generation isn't available right now. Try again in a moment.");
      return false;
    }
    if (!(await ensureAiNotice())) return false;
    if (affordable(credits)) return true;
    openOutOfCredits(credits);
    return false;
  }

  function closeOutOfCredits() {
    needed.value = null;
  }

  return { needed, requireCredits, openOutOfCredits, closeOutOfCredits };
}
