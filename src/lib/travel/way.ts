import { TRAVEL_HOURS_PER_DAY } from "../../rules/travelPace.ts";
import { otherEnd, roadMiles, type Going, type Road } from "./roads.ts";

/**
 * The way between two places (#1222): the shortest chain of roads, with the places it passes.
 *
 * Travel follows the roads. Between two towns that are not directly joined, the way goes by whichever towns make
 * it shortest, and each of those is somewhere the story can stop. No chain of roads between two places means the
 * way is unknown, which is an answer in its own right: the app says so and offers to add the road.
 */
export interface Leg {
  roadId: string;
  from: string;
  to: string;
  /** How far, in miles. 0 for a portal, which has a time instead (`fixedHours`). */
  miles: number;
  /** A portal's crossing time in real hours (0 = at once): the leg's whole time, whoever crosses it. Null for a leg with a distance. */
  fixedHours: number | null;
  name: string;
  going: Going;
  /** Copied from the road: the terrain key, which with the way of travelling decides the leg's time. */
  terrain: string;
}

export interface Way {
  /** The sum of the legs that have a distance; a portal adds none. */
  miles: number;
  legs: Leg[];
}

/** What a road costs to take, for choosing between ways: null means it cannot be taken at all. */
export type RoadCost = (road: Road) => number | null;

const legOf = (road: Road, from: string, to: string): Leg => ({
  roadId: road.id,
  from,
  to,
  miles: roadMiles(road),
  fixedHours: road.going === "portal" ? road.hours : null,
  name: road.name,
  going: road.going,
  terrain: road.terrain,
});

/**
 * The shortest way from one place to another along the roads, in miles (a portal costs none). Null when no chain
 * of roads joins them; a way of no legs when the two are the same place. Between two ways of the same cost the
 * one with fewer legs wins, so the answer does not depend on the order the roads were entered in.
 *
 * `options.cost` replaces miles as what is minimised: a journey asks for the quickest way by the time each road
 * takes the party's way of travelling, which is how wildspace is crossed only by a ship that can. A road whose
 * cost is null is not taken. `Way.miles` is still the distance of the way found.
 */
export function shortestWay(fromId: string, toId: string, roads: readonly Road[], options?: { cost?: RoadCost }): Way | null {
  const costOf: RoadCost = options?.cost ?? roadMiles;
  if (fromId === toId) return { miles: 0, legs: [] };
  const roadsAt = new Map<string, Road[]>();
  for (const road of roads) {
    for (const end of [road.from_location_id, road.to_location_id]) {
      const list = roadsAt.get(end);
      if (list === undefined) roadsAt.set(end, [road]);
      else list.push(road);
    }
  }
  if (!roadsAt.has(fromId) || !roadsAt.has(toId)) return null;

  // Dijkstra. A campaign has tens of roads, not thousands, so the frontier is scanned rather than heaped.
  const best = new Map<string, { cost: number; legs: number; via: Leg | null }>([[fromId, { cost: 0, legs: 0, via: null }]]);
  const settled = new Set<string>();
  for (;;) {
    let here: string | null = null;
    for (const [place, reach] of best) {
      if (settled.has(place)) continue;
      const lead = here === null ? undefined : best.get(here);
      if (lead === undefined || reach.cost < lead.cost || (reach.cost === lead.cost && reach.legs < lead.legs)) here = place;
    }
    if (here === null) return null;
    if (here === toId) break;
    settled.add(here);
    const reached = best.get(here);
    if (reached === undefined) return null;
    for (const road of roadsAt.get(here) ?? []) {
      const next = otherEnd(road, here);
      if (next === null || settled.has(next)) continue;
      const step = costOf(road);
      if (step === null) continue;
      const cost = reached.cost + step;
      const legs = reached.legs + 1;
      const known = best.get(next);
      if (known === undefined || cost < known.cost || (cost === known.cost && legs < known.legs)) {
        best.set(next, { cost, legs, via: legOf(road, here, next) });
      }
    }
  }

  const legs: Leg[] = [];
  let at = toId;
  while (at !== fromId) {
    const reach = best.get(at);
    if (reach === undefined || reach.via === null) return null;
    legs.unshift(reach.via);
    at = reach.via.from;
  }
  return { miles: legs.reduce((sum, leg) => sum + leg.miles, 0), legs };
}

/** The places a way passes between its two ends, in order: where the story can stop on the road. */
export function placesPassed(way: Way): string[] {
  return way.legs.slice(0, -1).map((leg) => leg.to);
}

/**
 * The place a journey starts or ends at when the party (or the destination) is somewhere inside it: the place
 * itself when a road touches it, else its nearest ancestor that one does. A party in the common room of an inn is,
 * for the road, in the town. Null when neither the place nor anything it lies in has a road.
 */
export function roadPlaceOf(placeId: string, parentOf: (id: string) => string | null, roads: readonly Road[]): string | null {
  const onRoad = new Set(roads.flatMap((road) => [road.from_location_id, road.to_location_id]));
  const seen = new Set<string>();
  for (let at: string | null = placeId; at !== null && !seen.has(at); at = parentOf(at)) {
    if (onRoad.has(at)) return at;
    seen.add(at);
  }
  return null;
}

/** Somewhere a journey can pause and something can happen: a night's camp, or a place the road passes. */
export type Stop = { kind: "night"; night: number } | { kind: "place"; placeId: string };

/**
 * The stops of a way in the order they are reached, at a day's march of `milesPerDay`: the places the road passes
 * and a night after every full day that is not the last stretch in. A place reached at the end of a day's march
 * comes before that night: the party sleeps there, not short of it.
 */
export function stopsOf(way: Way, milesPerDay: number): Stop[] {
  if (!(milesPerDay > 0) || way.legs.length === 0) return [];
  const marks: { at: number; order: number; stop: Stop }[] = [];
  let walked = 0;
  way.legs.forEach((leg, index) => {
    walked += leg.miles;
    if (index < way.legs.length - 1) marks.push({ at: walked, order: 0, stop: { kind: "place", placeId: leg.to } });
  });
  // A thousandth of a mile of slack, so a journey of exactly two days' march has one night, not two.
  for (let night = 1; night * milesPerDay < way.miles - 0.001; night += 1) {
    marks.push({ at: night * milesPerDay, order: 1, stop: { kind: "night", night } });
  }
  return marks.sort((a, b) => a.at - b.at || a.order - b.order).map((mark) => mark.stop);
}

/**
 * The stops of a way when its legs do not all take the same time per mile (terrain, a sled, a ship): a night
 * falls at every full travel day of elapsed hours, `hoursOfLeg` saying how many hours each leg takes. A place
 * comes before the night that falls at the same moment. Same stops as `stopsOf` where every mile takes the same.
 */
export function stopsOfTimed(way: Way, hoursOfLeg: (leg: Leg) => number): Stop[] {
  if (way.legs.length === 0) return [];
  const marks: { at: number; order: number; stop: Stop }[] = [];
  let elapsed = 0;
  way.legs.forEach((leg, index) => {
    elapsed += hoursOfLeg(leg);
    if (index < way.legs.length - 1) marks.push({ at: elapsed, order: 0, stop: { kind: "place", placeId: leg.to } });
  });
  // A thousandth of an hour of slack, so a journey of exactly two travel days has one night, not two.
  for (let night = 1; night * TRAVEL_HOURS_PER_DAY < elapsed - 0.001; night += 1) {
    marks.push({ at: night * TRAVEL_HOURS_PER_DAY, order: 1, stop: { kind: "night", night } });
  }
  return marks.sort((a, b) => a.at - b.at || a.order - b.order).map((mark) => mark.stop);
}
