/**
 * Roads between places (#1222): the rows of `location_roads` as the app reads them.
 *
 * A road joins two places and says how far it is, the way a book says it in a town's entry ("Brightwater, 40 mi
 * by the coast road"). It reads from both ends. Distances are worked with in miles; a road entered in kilometres
 * keeps its unit for showing. The units, their conversion and how a distance is written are the app's one set
 * (`rules/travelPace`, `lib/locations/mapScale`), shared with the map's measuring tool.
 *
 * Two kinds of going are not a plain road. A portal joins two places by a fixed time, not a distance: a gate to
 * Sigil is crossed at once, a crossing of the Astral Sea takes the days the DM says. Wildspace is the void between
 * worlds, a distance like any other but up to hundreds of millions of miles, which only a spelljamming ship crosses.
 */
import { formatDistance } from "../locations/mapScale.ts";
import { toMiles, type DistanceUnit } from "../../rules/travelPace.ts";

export type { DistanceUnit };
export type Going = "road" | "track" | "river" | "sea" | "portal" | "space";

interface RoadFields {
  id: string;
  /** The two places it joins. Stored in one order; which is "from" means nothing. */
  from_location_id: string;
  to_location_id: string;
  unit: DistanceUnit;
  /** "the coast road"; empty when it has no name. */
  name: string;
  /** The going underfoot: a terrain key (`rules/travelSpeed.ts` presets, or the campaign's own). */
  terrain: string;
  /** The road's own encounter table (Dungeon Craft), when the DM gave it one. */
  roll_table_id: string | null;
}

/**
 * A road holds one measure, never both (`location_roads_measure`): a portal a time and no distance, every other
 * going a distance and no time. The type says the same, so nothing has to guess at a missing number.
 */
export type Road = RoadFields &
  (
    | { going: Exclude<Going, "portal">; /** How far, in `unit`. */ distance: number; hours: null }
    | { going: "portal"; distance: null; /** The crossing time in real hours, 0 for one stepped through at once. */ hours: number }
  );

const GOINGS: readonly Going[] = ["road", "track", "river", "sea", "portal", "space"];

/**
 * A row of `location_roads` (or `get_player_roads`) as a road, or null when it does not hold the one measure its
 * going needs: `numeric` arrives as a number or a string, and a row the app cannot travel by is not a road.
 */
export function roadFromRow(row: { id: string; from_location_id: string; to_location_id: string; distance: unknown; hours: unknown; unit: string; name: string; going: string; terrain: string; roll_table_id?: string | null }): Road | null {
  if (!GOINGS.includes(row.going as Going) || (row.unit !== "mi" && row.unit !== "km")) return null;
  const fields: RoadFields = { id: row.id, from_location_id: row.from_location_id, to_location_id: row.to_location_id, unit: row.unit, name: row.name, terrain: row.terrain, roll_table_id: row.roll_table_id ?? null };
  const measure = (raw: unknown): number | null => {
    if (raw === null || raw === undefined) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  };
  if (row.going === "portal") {
    const hours = measure(row.hours);
    return hours === null ? null : { ...fields, going: "portal", distance: null, hours };
  }
  const distance = measure(row.distance);
  return distance === null ? null : { ...fields, going: row.going as Exclude<Going, "portal">, distance, hours: null };
}

/** How far a road is in miles: a portal is crossed in a time, not over a distance, so it adds none. */
export function roadMiles(road: Road): number {
  return road.going === "portal" ? 0 : toMiles(road.distance, road.unit);
}

/** The place at the other end of a road, seen from one of its ends; null when the road does not touch that place. */
export function otherEnd(road: Pick<Road, "from_location_id" | "to_location_id">, placeId: string): string | null {
  if (road.from_location_id === placeId) return road.to_location_id;
  if (road.to_location_id === placeId) return road.from_location_id;
  return null;
}

export interface RoadFromHere {
  road: Road;
  /** The place it leads to from here. */
  otherId: string;
}

/**
 * The roads out of a place, as its entry lists them: nearest first, then the portals (they have no distance to
 * compare), quickest first, and by the road's name within a tie, so the list reads the same every time it is opened.
 */
export function roadsFrom(placeId: string, roads: readonly Road[]): RoadFromHere[] {
  return roads
    .flatMap((road): RoadFromHere[] => {
      const otherId = otherEnd(road, placeId);
      return otherId === null ? [] : [{ road, otherId }];
    })
    .sort((a, b) => Number(isPortal(a.road)) - Number(isPortal(b.road)) || measureOf(a.road) - measureOf(b.road) || a.road.name.localeCompare(b.road.name) || a.road.id.localeCompare(b.road.id));
}

/** A portal: joined by a time, not a distance. */
export function isPortal(road: Pick<Road, "going">): boolean {
  return road.going === "portal";
}

/** What a road is ordered by within its kind: miles for a road, hours for a portal. */
function measureOf(road: Road): number {
  return road.going === "portal" ? road.hours : roadMiles(road);
}

/** "at once", "1 hour", "36 hours", "10 days": a portal's crossing time, in whole days when it is a whole number of them. */
export function portalTimeText(hours: number): string {
  if (hours === 0) return "at once";
  const plural = (n: number, word: string): string => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
  if (hours >= 24 && hours % 24 === 0) return plural(hours / 24, "day");
  return plural(Math.round(hours * 100) / 100, "hour");
}

const GOING_WORDS: Record<Going, string> = { road: "by road", track: "by track", river: "by river", sea: "by sea", portal: "by portal", space: "through wildspace" };

/** Terrains a road is assumed to have: said nothing of. */
const PLAIN_GOING = new Set(["road", "open"]);

/**
 * How a road reads in a place's entry: "40 mi by the coast road", "12 mi by track, snow". A terrain other than a
 * road or open country is named, by the campaign's name for it when `terrainName` knows one.
 */
export function roadText(road: Road, terrainName?: (key: string) => string | null): string {
  const label = road.name.trim();
  if (road.going === "portal") {
    // A portal has a time, not a distance, and no ground: "a portal, crossed at once", "by the Sigil gate, 1 hour".
    const time = road.hours === 0 ? "crossed at once" : portalTimeText(road.hours);
    return `${label !== "" ? `by ${label}` : "a portal"}, ${time}`;
  }
  if (road.going === "space") return `${formatDistance(road.distance, road.unit)} ${label !== "" ? `by ${label}` : "through wildspace"}`;
  const how = road.name.trim() !== "" ? `by ${road.name.trim()}` : GOING_WORDS[road.going];
  const ground = PLAIN_GOING.has(road.terrain) ? null : (terrainName?.(road.terrain) ?? TERRAIN_WORDS[road.terrain] ?? null);
  return `${formatDistance(road.distance, road.unit)} ${how}${ground ? `, ${ground.toLowerCase()}` : ""}`;
}

const TERRAIN_WORDS: Record<string, string> = { difficult: "difficult going", sand: "sand", snow: "snow" };
