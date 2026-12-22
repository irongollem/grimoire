import { computed, type MaybeRefOrGetter, toValue } from "vue";
import { useAtlasSource } from "@/composables/locations/atlasSource";
import { partyMarkerPin } from "@/lib/locations/partyMarker";
import type { AtlasIndex } from "@/lib/locations/tree";
import type { MapPin } from "@/types/location.types";

/**
 * The party's flag on the Atlas map (#1460, frames 01 to 03). The party's place is the source's (the campaign's
 * `current_location_id`, and for a player only when that place is revealed); where the flag stands is `partyMarkerPin`. `show` is false on the stand-in and on a site's
 * plan (a plan has its own party handling, `partyRoomId`). A player's pins and party place are
 * already only what is revealed to them.
 */
export function useAtlasParty(options: {
  pins: MaybeRefOrGetter<readonly MapPin[]>;
  index: MaybeRefOrGetter<AtlasIndex>;
  show: MaybeRefOrGetter<boolean>;
}) {
  const partyPlaceId = useAtlasSource().usePartyPlaceId();
  const pin = computed(() => {
    if (!toValue(options.show)) return null;
    const byId = toValue(options.index).byId;
    return partyMarkerPin(partyPlaceId.value, toValue(options.pins), (id) => byId.get(id)?.parent_id ?? null);
  });
  return { partyPlaceId, pin };
}
