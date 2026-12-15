import { useAiAcknowledgements } from "@/composables/ai/useAiAcknowledgements";
import { createAckGate } from "@/composables/ai/ackGate";
import { shouldShowAiUseNotice } from "@/composables/ai/aiNoticeRules";
import { useCampaignStore } from "@/stores/campaign";
import { useAuthStore } from "@/stores/auth";
import { AI_USE_NOTICE_VERSION } from "@/lib/legal";

/** One question for the whole app, answered by `AiUseFirstActionGate`, mounted in both shells. */
const gate = createAckGate();

/**
 * The AI-use notice, asked before a DM's first AI action in a campaign that already uses AI
 * (#1437 l5; context/compliance/ai-act.md §4). It used to open on page load, straight after the
 * Terms dialog and again on every reload until answered.
 *
 * `ensureAiNotice()` is the first thing every user-started AI action awaits, before it shows any
 * progress or sends anything: the credit gate (`useOutOfCredits().requireCredits`, and
 * `useGenerationGate().canSpend` through it) and the AI paths that pass neither (the Familiar's
 * chat and launch, the AI table's turns). `src/ai/aiCallSites.test.ts` holds every client call to
 * an AI function to one of them, or to a written reason it needs none. Resolves `false` when the DM
 * chooses Not now; the action is then dropped without a word, and the next one asks again.
 *
 * Nobody else is asked: players never see the notice, and a campaign with AI off sends nothing.
 * When the acknowledgements cannot be read the DM is asked: unknown counts as not seen, and an AI
 * action never goes ahead silently on a read that failed (the maintainer, 12 Dec 2026). The server
 * does not check this acknowledgement; the likeness one it does.
 *
 * Only generative AI is gated. Functional AI, the embedding search behind ⌘K and the manual's
 * suggestions, sends its query text to an embedding provider without the notice, which exists for
 * people who object to generated content (ai-act.md §4).
 */
export function useAiUseGate() {
  const campaign = useCampaignStore();
  const auth = useAuthStore();
  const { hasAcknowledged, loaded } = useAiAcknowledgements();

  async function ensureAiNotice(): Promise<boolean> {
    const active = campaign.activeCampaign;
    if (!active || !shouldShowAiUseNotice(active, auth.isDM, false)) return true;
    if ((await loaded()) && hasAcknowledged("ai_use", AI_USE_NOTICE_VERSION)) return true;
    return gate.ask();
  }

  return { open: gate.open, ensureAiNotice, confirm: gate.confirm, cancel: gate.cancel };
}
