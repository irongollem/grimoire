/**
 * Ask Grimoire (#1253): why a quote's gilt button cannot run, said once for every generator.
 *
 * The same four gates the generator's own page applies before it spends anything, in the order the page meets them:
 * a campaign whose AI is short of Everything, a generator the campaign's game system does not offer, the plan's quota for what
 * it makes (`useGenerationGate`), and a balance that is short. The page opens a paywall or a dialog for the last two;
 * Ask states them on the quote instead, and `run` checks again in case the state moved while the DM read it.
 */
import { AI_OFF_MESSAGE } from "@/composables/ask/askItems";
import { useCampaignStore } from "@/stores/campaign";
import { useAiCredits } from "@/composables/ai/useAiCredits";
import { useQuota } from "@/composables/billing/useQuota";
import { useGameSystem } from "@/composables/rules/useGameSystem";
import type { AskQuoteBlock } from "@/lib/ask/askAdapter";
import type { QuotaResource } from "@/types/subscription.types";

export interface AskGateInput {
  total: number | null;
  /** A 5e-only generator: needs a game system that offers stat blocks. */
  fiveE?: boolean;
}

/** `plural` for a noun that does not take an "s" ("deities"). */
export function useAskGate(resource: QuotaResource | null, noun: string, plural = `${noun}s`) {
  const campaign = useCampaignStore();
  const { affordable } = useAiCredits();
  const { offers } = useGameSystem();
  const quota = resource ? useQuota(resource) : null;

  function blockFor({ total, fiveE }: AskGateInput): AskQuoteBlock | null {
    if (!campaign.canGenerate) {
      return { reason: "system", message: AI_OFF_MESSAGE };
    }
    if (fiveE && !offers("stat-blocks")) {
      return { reason: "system", message: `This campaign's game system has no stat blocks, so a ${noun} cannot be made here.` };
    }
    if (quota && !quota.canCreate.value) {
      return { reason: "quota", message: `You have reached your limit of ${plural} on this plan.` };
    }
    // A price not known yet is no block: the quote waits for it instead of guessing.
    if (total !== null && !affordable(total)) {
      return { reason: "credits", message: `This costs ${total} credits and your balance is short.` };
    }
    return null;
  }

  return { blockFor };
}
