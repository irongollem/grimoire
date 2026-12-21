import { computed, type MaybeRefOrGetter, toValue } from "vue";
import { partyMarkerPin } from "@/lib/locations/partyMarker";
import type { AtlasIndex } from "@/lib/locations/tree";
import { useCampaignStore } from "@/stores/campaign";
import type { MapPin } from "@/types/location.types";

/**
 * The party's flag on the Atlas map (#1460, frames 01 to 03). The party's place is the campaign's
 * `current_location_id`; where the flag stands is `partyMarkerPin`. `show` is false on the stand-in and on a site's
 * plan (a plan has its own party handling, `partyRoomId`). `reveal` is the player screen's filter (A4): a pin the
 * player has not been shown carries no flag.
 */
export function useAtlasParty(options: {
  pins: MaybeRefOrGetter<readonly MapPin[]>;
  index: MaybeRefOrGetter<AtlasIndex>;
  show: MaybeRefOrGetter<boolean>;
  reveal?: (pin: MapPin) => boolean;
}) {
  const campaign = useCampaignStore();
  const partyPlaceId = computed(() => campaign.activeCampaign?.current_location_id ?? null);
  const pin = computed(() => {
    if (!toValue(options.show)) return null;
    const byId = toValue(options.index).byId;
    return partyMarkerPin(partyPlaceId.value, toValue(options.pins), (id) => byId.get(id)?.parent_id ?? null, options.reveal);
  });
  return { partyPlaceId, pin };
}
