import type { Campaign } from "@/types/campaign.types";

/*
 * The rules for the AI notices, as pure predicates tested without mounting anything. Which notice
 * is shown when: `AiUseNoticeGate.vue` (the owner's choices on campaign open) and `useAiUseGate.ts`
 * (the AI-use notice, before a DM's first AI action).
 */

/**
 * Whether `AiUseNoticeGate` should offer the AI chooser for `campaign` right
 * now (the AI-use notice itself waits for the first AI action, #1437 l5):
 * `ai_level` has never been explicitly chosen (`null`) and
 * `currentUserId` is the campaign's owner (`campaigns.user_id`) — the only
 * one allowed to make this campaign-wide call. Players and non-owner co-DMs
 * of a null campaign get `false` here; the campaign behaves as smart search
 * only (`effectiveAiLevel`) until the owner decides. Pure predicate, exported for testing without mounting
 * `AiUseNoticeGate` or mocking Pinia — see
 * context/compliance/ai-act.md §4.
 */
export function shouldOfferAiChoice(
  campaign: Pick<Campaign, "ai_level" | "user_id">,
  currentUserId: string | null | undefined,
): boolean {
  return campaign.ai_level === null && !!currentUserId && campaign.user_id === currentUserId;
}

/**
 * Whether `AiUseNoticeGate` should put the chooser in front of the owner a second time (#1449,
 * maintainer 15 Dec 2026): they switched AI off while there was no "no generative AI" to pick
 * (`ai_level_reask`, set by the migration on exactly those campaigns). Per campaign, not per
 * account, and gone once answered or closed.
 */
export function shouldReaskAiChoice(
  campaign: Pick<Campaign, "ai_level_reask" | "user_id">,
  currentUserId: string | null | undefined,
): boolean {
  return campaign.ai_level_reask && !!currentUserId && campaign.user_id === currentUserId;
}

/**
 * Whether the plain AI-use notice must be answered before this AI action (#1437 l5): the campaign
 * allows everything, this account is a DM of it, and it has not acknowledged the current notice version.
 * Asked at the first AI action, never on page load: on load it came straight after the Terms
 * dialog, and back on every reload until answered. Players never see it (maintainer decision,
 * 9 Sep 2026): the notice is the Art 50(1) *deployer-side* transparency step, explaining what the
 * DM is about to send to a provider, while what a player is owed is the marker on the content
 * itself, which the portal already carries.
 */
export function shouldShowAiUseNotice(
  campaign: Pick<Campaign, "ai_level">,
  isDm: boolean,
  hasAcknowledged: boolean,
): boolean {
  return campaign.ai_level === "everything" && isDm && !hasAcknowledged;
}

/**
 * Whether `AiUseNoticeGate` should offer the one-time free->Pro AI re-ask
 * (context/compliance/ai-act.md §4, owner decision 4 Aug 2026) for
 * `campaign` right now: the owner previously chose smart search only
 * (`ai_level === "search"` — not `null`, which is `shouldOfferAiChoice`'s
 * case, and never "none": a DM who wants no AI is not asked again),
 * `currentUserId` is the campaign's owner, the account is Pro, and
 * the re-offer hasn't already been answered (`hasAcknowledgedReoffer`,
 * whichever stop was picked, see
 * `AiUseNoticeGate.vue`). Never true for a `null` campaign — that's the
 * plain chooser's case and takes precedence regardless of plan. Pure
 * predicate, exported for testing without mounting `AiUseNoticeGate` or
 * mocking Pinia/TanStack Query.
 */
export function shouldOfferProReoffer(
  campaign: Pick<Campaign, "ai_level" | "user_id">,
  currentUserId: string | null | undefined,
  isPro: boolean,
  hasAcknowledgedReoffer: boolean,
): boolean {
  return (
    campaign.ai_level === "search" &&
    !!currentUserId &&
    campaign.user_id === currentUserId &&
    isPro &&
    !hasAcknowledgedReoffer
  );
}
