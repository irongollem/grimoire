import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useIsRuleEnabled } from "@/composables/rules/useOptionalRules";
import { levelEarned, levelGrantAction, levelUpAction, readyToLevelUp } from "@/rules/levelReadiness";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import type { PartyMember } from "@/types/party.types";

/**
 * Whether a character may level up now (it holds a level to spend, #1298), whether it has earned one the DM has not
 * yet given (`earned`: by XP with the Experience Points rule, otherwise by the party level), and which Level Up its
 * viewer is offered. One wiring for every surface that shows a
 * character (the sheet's header, the AI table's sheet), so they cannot disagree.
 */
export function useLevelUp(member: MaybeRefOrGetter<PartyMember>, hidePlayerActions: MaybeRefOrGetter<boolean> = false) {
  const campaignStore = useCampaignStore();
  const auth = useAuthStore();
  const xpLevelling = useIsRuleEnabled("xp_levelling");

  /**
   * Whether the character is of the active campaign: its rule (XP or milestone) and its party level are the only ones
   * read here, so a character of another campaign (the pool, a detached sheet) is never judged by them.
   */
  const ownCampaign = computed(() => {
    const campaign = campaignStore.activeCampaign;
    return campaign !== null && toValue(member).campaign_id === campaign.id;
  });
  const partyLevel = computed(() => (ownCampaign.value ? (campaignStore.activeCampaign?.party_level ?? null) : null));
  // Ready only because the character holds a level to spend; what it has earned is the DM's cue to grant one.
  const ready = computed(() => readyToLevelUp(toValue(member).unspent_levels));
  const earned = computed(() => {
    const m = toValue(member);
    if (!ownCampaign.value) return null;
    return levelEarned({
      mode: xpLevelling.value ? "experience" : "milestone",
      level: m.level,
      experiencePoints: m.experience_points,
      partyLevel: partyLevel.value,
    });
  });
  const action = computed(() =>
    levelUpAction({
      ready: ready.value,
      viewerIsDm: auth.isDM,
      viewerId: auth.user?.id ?? null,
      member: toValue(member),
      hidePlayerActions: toValue(hidePlayerActions),
    }),
  );
  /** What a sheet offers for a level earned but not held: the DM's "give", a player's "wait", or nothing. */
  const grantAction = computed(() =>
    levelGrantAction({
      ready: ready.value,
      earned: earned.value,
      viewerIsDm: auth.isDM,
      viewerId: auth.user?.id ?? null,
      member: toValue(member),
      hidePlayerActions: toValue(hidePlayerActions),
    }),
  );
  return { xpLevelling, ready, earned, action, grantAction };
}
