<template>
  <AiNoticeDialog
    v-if="mounted"
    v-model="open"
    :kind="kind"
    mode="choose"
    :pro-reoffer="proReoffer"
    :reask="reask"
    @confirm="handleConfirm"
  />
</template>

<script setup lang="ts">
/**
 * The owner's AI choice, asked when a campaign opens, both asks keyed off
 * `ai_level` (context/compliance/ai-act.md §4). The plain AI-use notice for a
 * campaign that already allows everything is asked before the DM's first AI
 * action instead (`useAiUseGate`, `AiUseFirstActionGate.vue`, #1437 l5),
 * because on page load it landed straight after the Terms dialog and came back
 * on every reload.
 *
 *  - `ai_level === null` (never chosen) and the current user is the
 *    campaign's OWNER (`shouldOfferAiChoice`) → the chooser (mode "choose",
 *    kind "ai_use"): the three-stop slider, starting on Everything. "Use this"
 *    stores the stop shown, and closing the dialog counts as "Use this" (AI is
 *    the default, 23 Nov 2026). Choosing Everything also records the `ai_use`
 *    acknowledgement (inside `AiNoticeDialog`). Players and non-owners of an
 *    unchosen campaign see nothing here and have smart search only.
 *  - `ai_level_reask` and the current user is the owner (`shouldReaskAiChoice`)
 *    → the same chooser starting on smart search, once, for a campaign whose
 *    AI was switched off before that stop existed (15 Dec 2026). Answering or
 *    closing it clears the flag.
 *  - `ai_level === "search"` and the owner has since upgraded to Pro → the
 *    one-time free->Pro re-ask (kind "ai_pro_reoffer", owner decision 4 Aug
 *    2026: people pay for Pro expecting AI and may have forgotten an old
 *    choice). It starts on smart search and closing keeps that. Any stop answers it for good: `ai_pro_reoffer` is recorded per
 *    account, not per campaign, so it never asks again on any device. "No AI"
 *    is never re-asked.
 *
 * A dialog closed after its save failed changes nothing and asks again later.
 *
 * Mounted once, in the DM shell (DefaultLayout). Every branch here is a DM's
 * or the owner's, so the player shell has nothing to mount. See
 * context/compliance/provenance-architecture.md §3.
 */
import { ref, watch } from "vue";
import AiNoticeDialog from "@/components/campaign/AiNoticeDialog.vue";
import { useCampaignStore } from "@/stores/campaign";
import type { AiLevel } from "@edge-shared/aiLevels.ts";
import { useAuthStore } from "@/stores/auth";
import { useSubscription } from "@/composables/billing/useSubscription";
import { useAiAcknowledgements, type AiAcknowledgementKind } from "@/composables/ai/useAiAcknowledgements";
import { shouldOfferAiChoice, shouldOfferProReoffer, shouldReaskAiChoice } from "@/composables/ai/aiNoticeRules";
import { useLazyMount } from "@/composables/useLazyMount";
import { useTermsGate } from "@/composables/account/useTermsGate";
import { useChildAccount } from "@/composables/account/useChildAccount";
import { useUpdateCampaign } from "@/composables/campaign/useCampaigns";
import { AI_USE_NOTICE_VERSION, AI_PRO_REOFFER_NOTICE_VERSION } from "@/lib/legal";

const campaign = useCampaignStore();
const auth = useAuthStore();
const { isPro } = useSubscription();
const {
  acknowledgements,
  isLoading: acknowledgementsLoading,
  isError: acknowledgementsError,
  hasAcknowledged,
  acknowledge,
} = useAiAcknowledgements();
const { visible: termsGateVisible, settled: termsSettled } = useTermsGate();
const { isChild } = useChildAccount();
const { mutateAsync: updateCampaign } = useUpdateCampaign();

const open = ref(false);
const kind = ref<AiAcknowledgementKind>("ai_use");
const proReoffer = ref(false);
const reask = ref(false);
const mounted = useLazyMount(open);

watch(
  () => [
    campaign.activeCampaign,
    auth.user?.id,
    isPro.value,
    acknowledgementsLoading.value,
    acknowledgementsError.value,
    acknowledgements.value,
    termsGateVisible.value,
    termsSettled.value,
    isChild.value,
  ] as const,
  ([c, userId, pro, loading, loadFailed, , termsVisible, settled, child]) => {
    // The Terms gate (#919) is answered first: opening now would take the top
    // of the modal stack and bury it. A child account never uses AI at all,
    // so it is never offered the choice or the notice.
    if (!settled || termsVisible || child) {
      open.value = false;
      return;
    }
    // `hasAcknowledged()` reads an async query. Do not interpret its initial
    // empty value as an explicit "not acknowledged" result, and observe the
    // rows themselves so this watcher reruns when the fetch completes.
    if (!c || loading) return;
    // A backend/network failure is not evidence that the account has never
    // acknowledged the notice. Suppress the gate until the read can succeed;
    // otherwise the failure itself creates an undismissable popup loop.
    if (loadFailed) {
      open.value = false;
      return;
    }
    if (c.ai_level === null) {
      if (shouldOfferAiChoice(c, userId)) {
        kind.value = "ai_use";
        proReoffer.value = false;
        reask.value = false;
        open.value = true;
      }
      return;
    }
    if (c.ai_level_reask) {
      // Comes before the Pro re-ask: it is this campaign's own question, and its answer settles that one too.
      if (shouldReaskAiChoice(c, userId)) {
        kind.value = "ai_use";
        proReoffer.value = false;
        reask.value = true;
        open.value = true;
      }
      return;
    }
    if (shouldOfferProReoffer(c, userId, pro, hasAcknowledged("ai_pro_reoffer", AI_PRO_REOFFER_NOTICE_VERSION))) {
      kind.value = "ai_pro_reoffer";
      proReoffer.value = true;
      reask.value = false;
      open.value = true;
    }
  },
  { immediate: true },
);

async function persistChoice(level: AiLevel) {
  if (!campaign.activeCampaignId) return;
  const updated = await updateCampaign({ id: campaign.activeCampaignId, update: { ai_level: level, ai_level_reask: false } });
  campaign.switchToCampaign(updated);
}

async function handleConfirm(level: AiLevel) {
  // The dialog recorded its own `kind`. A re-ask answered with Everything also
  // needs the plain `ai_use` acknowledgement, if this account never gave it.
  if (kind.value === "ai_pro_reoffer" && level === "everything" && !hasAcknowledged("ai_use", AI_USE_NOTICE_VERSION)) {
    await acknowledge("ai_use", AI_USE_NOTICE_VERSION);
  }
  // A Pro owner who has just chosen is not then asked whether Pro changes their mind (#1449). Recorded before the
  // campaign is written, so the watcher never sees a smart-search campaign with the re-ask still open.
  if (kind.value === "ai_use" && isPro.value && !hasAcknowledged("ai_pro_reoffer", AI_PRO_REOFFER_NOTICE_VERSION)) {
    await acknowledge("ai_pro_reoffer", AI_PRO_REOFFER_NOTICE_VERSION);
  }
  await persistChoice(level);
}
</script>
