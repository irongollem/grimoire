import { computed, type MaybeRefOrGetter, type Ref, ref, toValue } from "vue";
import { useAllLocations, useLocation } from "@/composables/locations/useLocations";
import { useLocationRoads } from "@/composables/locations/useLocationRoads";
import { useMapPictureSize } from "@/composables/locations/useMapPictureSize";
import { useTravel } from "@/composables/locations/useTravel";
import { resolveRuleConfig, useIsRuleEnabled, useOptionalRules } from "@/composables/rules/useOptionalRules";
import { journeyBlockedBySpace, journeyByRoad } from "@/lib/travel/journey";
import { journeyByMap } from "@/lib/travel/mapLine";
import { sharedMapOf } from "@/lib/travel/sharedMap";
import { usePlaceMap } from "@/mapwright/public/usePlaceMap";
import { DEFAULT_TRAVEL_PACE, getTravelPace, type TravelPaceId } from "@/rules/travelPace";
import { ON_FOOT_KEY, WAY_PRESETS, wayFlies, type TravelContext, type WayOfTravel } from "@/rules/travelSpeed";

/**
 * The journey from where the party is to one place (#1222, #1460): by road, or where no road joins the two, in a
 * straight line on the map both are pinned on. The Travel tab's sentence and the map's route line both read it, so
 * the distance and the hours are worked out once. `paceId` and `wayKey` are the Travel tab's pickers; the map
 * leaves them alone and so shows a walking party at a normal pace.
 */
export function useLocationJourney(options: {
  destinationId: MaybeRefOrGetter<string | null>;
  partyAtId: MaybeRefOrGetter<string | null>;
  paceId?: Ref<TravelPaceId>;
  wayKey?: Ref<string>;
}) {
  const roads = useLocationRoads();
  const { data: locations } = useAllLocations();

  const paceId = options.paceId ?? ref<TravelPaceId>(DEFAULT_TRAVEL_PACE);
  const paceLabel = computed(() => getTravelPace(paceId.value).label.toLowerCase());

  // How the party travels (decision 9: one formula, the campaign's terrains and ways). A way that has gone from the
  // campaign (its puller dismissed) falls back to walking rather than leaving the picker on nothing.
  const { terrains, ways, companionSpeed, openLand } = useTravel();
  const wayKey = options.wayKey ?? ref(ON_FOOT_KEY);
  const way = computed<WayOfTravel>(() => ways.value.find((w) => w.key === wayKey.value) ?? ways.value.find((w) => w.key === ON_FOOT_KEY) ?? WAY_PRESETS[0]);
  const travel = computed<TravelContext>(() => ({ paceId: paceId.value, way: way.value, terrains: terrains.value, companionSpeed }));

  // The optional rule "Off the Road": a straight line on a map is lengthened by its winding factor.
  const offRoadOn = useIsRuleEnabled("off_road");
  const { data: ruleRows } = useOptionalRules();
  const offRoadFactor = computed(() => resolveRuleConfig(ruleRows.value, "off_road").factor);

  const byId = computed(() => new Map((locations.value ?? []).map((l) => [l.id, l])));
  const parentOf = (id: string): string | null => byId.value.get(id)?.parent_id ?? null;

  const roadInput = computed(() => {
    const all = roads.data.value;
    const fromId = toValue(options.partyAtId);
    const toId = toValue(options.destinationId);
    if (!fromId || !toId || !all || byId.value.size === 0) return null;
    return { fromId, toId, roads: all, parentOf, nameOf: (id: string) => byId.value.get(id)?.name ?? "a place that is gone", travel: travel.value };
  });
  const byRoad = computed(() => (roadInput.value === null ? null : journeyByRoad(roadInput.value)));

  // With no road between them: the straight line on the map both are pinned on. Its place is read (with its pins,
  // scale and picture) only once the roads are known to have no way, so a campaign with roads pays nothing for it.
  // A flyer ignores the ground (decision 10), so it asks for the map's line even where roads join the two places.
  // Anyone else is held to the roads that join them: a way of wildspace it cannot cross is a way blocked, not a
  // way unknown, so it is not measured across the map instead (the narrator answers the same).
  const flies = computed(() => wayFlies(way.value));
  /** Roads join the two places but only through wildspace, which this way of travelling cannot cross. */
  const spaceBetween = computed(() => roadInput.value !== null && byRoad.value === null && journeyBlockedBySpace(roadInput.value));
  const shared = computed(() => {
    const from = toValue(options.partyAtId);
    const to = toValue(options.destinationId);
    if (!from || !to || roads.data.value === undefined || ((byRoad.value !== null || spaceBetween.value) && !flies.value) || byId.value.size === 0) return null;
    return sharedMapOf(from, to, parentOf);
  });
  const { data: sharedPlace } = useLocation(() => (shared.value ? shared.value.mapId : null));
  // The shared map as it is shown: a window's picture, pins and scale are drawn from the map it looks at.
  const { shown: mapPlace } = usePlaceMap(sharedPlace);
  const pictureSize = useMapPictureSize(() => (mapPlace.value ? (mapPlace.value.map_url ?? mapPlace.value.map_layer_url) : null));
  const byMap = computed(() => {
    const place = mapPlace.value;
    if (!shared.value || !place || place.id !== shared.value.mapId) return null;
    return journeyByMap({ shared: shared.value, pins: place.map_pins, scale: place.map_scale, size: pictureSize.value, travel: travel.value, openLand: { terrain: openLand.value, winding: offRoadOn.value ? offRoadFactor.value : 1 } });
  });

  // A flyer takes the map's straight line when the two places share a scaled map, and the roads otherwise.
  const journey = computed(() => (flies.value ? (byMap.value ?? byRoad.value) : (byRoad.value ?? byMap.value)));
  /** No journey, because only wildspace joins the two places. */
  const blockedBySpace = computed(() => journey.value === null && spaceBetween.value);
  /** Where the distance came from: the roads, the straight line on a map, or nothing that can say. */
  const source = computed<"road" | "map" | "none">(() => (journey.value === null ? "none" : journey.value === byMap.value ? "map" : "road"));
  const distance = computed(() => (journey.value ? { value: journey.value.summary.distance, unit: journey.value.summary.unit } : null));
  const time = computed(() => journey.value?.summary.time ?? null);

  return {
    paceId, paceLabel, wayKey, way, ways, terrains, travel, flies, offRoadOn, byId, parentOf, roads,
    byRoad, byMap, journey, blockedBySpace, source, distance, time, mapPlace,
  };
}
