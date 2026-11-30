import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { createSharedComposable } from "@vueuse/core";
import { useCampaignGrants, useMemberGrants, type MemberChoices } from "@/composables/features/useGrantedClassFeatures";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import { jackOfAllTrades, NO_JACK, type JackOfAllTrades } from "@/rules/skillCheck";
import type { PartyMember } from "@/types/party.types";

/**
 * One character's Jack of All Trades, from the features its classes grant and
 * its own edition (`member.ruleset`).
 *
 * `jack` is for display: it reads `NO_JACK` until the grants have loaded, and the
 * number settles the moment they land. A roll must not be scored on that
 * stand-in, because its total goes to chat and is never corrected, so every
 * roll awaits `settledJack()`, which waits for the rows first.
 */
export function useJackOfAllTrades(
  member: MaybeRefOrGetter<(Pick<PartyMember, "ruleset"> & MemberChoices) | null | undefined>,
) {
  const grants = useMemberGrants(member);
  const jack = computed<JackOfAllTrades>(() => {
    const m = toValue(member);
    const granted = grants.granted.value;
    if (!m || granted === undefined) return NO_JACK;
    return jackOfAllTrades(engineFeaturesOf(granted), m.ruleset);
  });
  async function settledJack(): Promise<JackOfAllTrades> {
    await grants.settled();
    return jack.value;
  }
  return { jack, settledJack };
}

/**
 * Jack of All Trades for every character in the active campaign, for a roster
 * (the Party page, the dashboard widget, Awareness Rolls) that reads the
 * campaign's class rows in one query. Shared, so a page of N rows reads the
 * definitions once rather than N times. `jackFor(member)` reads `NO_JACK` until
 * everything has loaded; a roll awaits `settled()` first, as with `settledJack` above.
 */
function useCampaignJackOfAllTradesImpl() {
  const grants = useCampaignGrants();
  function jackFor(member: Pick<PartyMember, "ruleset"> & MemberChoices): JackOfAllTrades {
    if (!grants.ready.value) return NO_JACK;
    return jackOfAllTrades(engineFeaturesOf(grants.grantedFor(member)), member.ruleset);
  }
  /** True once the class rows and what they grant have loaded, for a caller that snapshots `jackFor` and must not do it early. */
  return { jackFor, settled: grants.settled, ready: grants.ready };
}

export const useCampaignJackOfAllTrades = createSharedComposable(useCampaignJackOfAllTradesImpl);
