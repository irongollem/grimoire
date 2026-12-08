import type { ImageSize } from "@/lib/locations/mapScale";
import { timeOfTravelHours, toMiles, travelTime } from "@/rules/travelPace";
import { wayFlies, type TravelContext } from "@/rules/travelSpeed";
import type { MapPin, MapScale } from "@/types/location.types";
import { groundsOf, type Journey } from "./journey";
import { travelHoursOf } from "./wayCost";
import { straightLineOnMap, type SharedMap } from "./sharedMap";


/**
 * The straight line on a map, for two places no road joins (#1222, story 2).
 *
 * Roads come first: a distance someone wrote down is truer than a ruler laid across a picture. Where there is no
 * chain of roads, the map both places are pinned on still says how far apart they are as the crow flies, provided
 * it has a scale. It is the same sum the map's measuring tool makes between two pins (#932), found without
 * opening the map.
 */

/**
 * The journey across the shared map at a pace, or null when it cannot be measured: the map has no scale, its
 * picture's size is not known yet, either end has no pin on it, or both ends are under one pin.
 *
 * With no road, the way goes over the campaign's open land (`campaigns.open_land_terrain`), and the "Off the
 * Road" rule lengthens the straight line by its `winding` factor, since nobody walks it. A flyer takes the
 * straight line as it is: no winding and no ground (decision 10).
 */
export function journeyByMap(input: {
  shared: SharedMap;
  pins: readonly MapPin[];
  scale: MapScale | null;
  size: ImageSize | null;
  travel: TravelContext;
  /** The open land's terrain key, and the straight line's lengthening (1 with "Off the Road" off). */
  openLand: { terrain: string; winding: number };
}): Journey | null {
  const line = straightLineOnMap(input);
  if (line === null) return null;
  const { from, to } = line;
  const measured = {
    distance: line.distance,
    unit: line.unit,
    paceId: input.travel.paceId,
    time: travelTime(line.distance, line.unit, input.travel.paceId),
    from: { id: from.child_location_id, name: from.child_name },
    to: { id: to.child_location_id, name: to.child_name },
  };
  const flies = wayFlies(input.travel.way);
  const winding = flies ? 1 : Math.max(1, input.openLand.winding);
  const distance = measured.distance * winding;
  const leg = { miles: toMiles(distance, measured.unit), terrain: input.openLand.terrain, going: "track" as const };
  const time = timeOfTravelHours(travelHoursOf(leg, input.travel));
  return {
    summary: { ...measured, distance, time },
    passing: [],
    placeIds: [from.child_location_id, to.child_location_id],
    roadIds: [],
    stops: [],
    grounds: flies ? [] : groundsOf([leg], measured.unit).map((g) => ({ ...g, distance })),
    waterLegs: false,
    offRoad: winding > 1,
  };
}
