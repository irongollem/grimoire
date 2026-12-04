// What a road costs the party in time, and when only wildspace stands between two places (#1222, stories 14 and 15).
//
// One copy serves the app (`journey.ts`) and the narrator's `travel` tool (`supabase/functions/_shared/agent/travel.ts`),
// so the table and the Atlas cannot disagree about how long a way takes or whether a ship is needed. Imported by the
// edge functions too, so its imports are relative and carry the extension.

import { legTravelHours, WAY_PRESETS, type TimedLeg, type TravelContext } from "../../rules/travelSpeed.ts";
import { roadMiles, type Road } from "./roads.ts";
import { shortestWay } from "./way.ts";

/**
 * A leg's travel hours by the way of travelling. A way that cannot move (a sled whose puller was dismissed) is not
 * offered by the journey line; should one reach here, the leg is walked rather than taking forever.
 */
export function travelHoursOf(leg: TimedLeg, travel: TravelContext): number {
  return legTravelHours(leg, travel) ?? legTravelHours(leg, { ...travel, way: WAY_PRESETS[0] }) ?? 0;
}

/** The road as a stretch of a journey, as far as its time goes. */
export function timedLegOf(road: Road): TimedLeg {
  return { miles: roadMiles(road), terrain: road.terrain, going: road.going, fixedHours: road.going === "portal" ? road.hours : null };
}

/**
 * What a road costs the party: the travel hours it takes by the chosen way, so the quickest way wins. A leg of
 * wildspace is crossed only by a way that can (a spelljamming ship); for every other way it costs null and is not
 * taken, where any other leg falls back to walking as `travelHoursOf` does.
 */
export function hoursCost(travel: TravelContext): (road: Road) => number | null {
  return (road) => {
    const leg = timedLegOf(road);
    return road.going === "space" ? legTravelHours(leg, travel) : travelHoursOf(leg, travel);
  };
}

/**
 * True when roads do join the two places, but only through wildspace and the way of travelling cannot cross it:
 * the answer says "only a spelljamming ship crosses wildspace" rather than "no road".
 */
export function blockedBySpace(from: string, to: string, roads: readonly Road[], travel: TravelContext): boolean {
  if (shortestWay(from, to, roads, { cost: hoursCost(travel) }) !== null) return false;
  // Only a leg of wildspace costs null, so a way that exists once every road may be taken is one the void blocked.
  return shortestWay(from, to, roads) !== null;
}
