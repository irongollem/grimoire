/**
 * What a place's own campaign says of it (#1456), for either maker: the calendar's year and the climate where it
 * stands. A place opened by link may belong to a campaign that is not the active one.
 */
import { computed } from "vue";
import { useCampaignById } from "@/composables/campaign/useCampaigns";
import { climateAt } from "@/lib/calendar/weather";
import { useCampaignStore } from "@/stores/campaign";
import type { Location, LocationSummary } from "@/types/location.types";

export function usePlaceCalendar(place: () => Location | null | undefined) {
  const campaign = useCampaignStore();

  const otherId = computed(() => {
    const own = place()?.campaign_id ?? null;
    return own !== null && own !== campaign.activeCampaign?.id ? own : null;
  });
  const { data: otherCampaign } = useCampaignById(() => otherId.value);
  /** Null while unknown: the campaign has no current year, or is not to hand yet. */
  const today = computed(() => (otherId.value ? otherCampaign.value?.current_year : campaign.activeCampaign?.current_year) ?? null);

  function climateOf(of: Location, places: ReadonlyMap<string, LocationSummary>) {
    const active = campaign.activeCampaign;
    const { climate, sourceId } = climateAt(places, of.id, active?.climate ?? "temperate");
    const ours = !!active && (of.campaign_id === null || of.campaign_id === active.id);
    // Another campaign's own climate is not to hand, so only one a place names counts there.
    return sourceId !== null || ours ? climate : null;
  }

  return { today, climateOf };
}
