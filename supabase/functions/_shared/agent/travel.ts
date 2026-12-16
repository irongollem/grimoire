// The party's journeys at the AI table (#1222, story 8).
//
// The narrator asks how far it is before it tells a journey, the way a Dungeon Master looks at the map: the roads
// of the campaign answer with the distance, the days at a pace by the book, and the places the road passes. What
// happens on the way is the narrator's own call, as it is a human Dungeon Master's (the maintainer, 18 Nov 2026):
// not a flat chance per day but a matter of pacing, and a stop may be a quest's beat as well as a chance meeting.
// So this tool only says what the road is; it moves nobody, and `go_to` still does the arriving.
//
// Pure: the rules are the app's own (`src/lib/travel/way.ts`, `src/rules/travelPace.ts`), shared with the place's
// entry, so the table and the Atlas can never disagree about how far two towns are apart.

import { placesPassed, roadPlaceOf, shortestWay, type Way } from "../../../../src/lib/travel/way.ts";
import { blockedBySpace, hoursCost, travelHoursOf } from "../../../../src/lib/travel/wayCost.ts";
import { sharedMapOf, straightLineOnMap } from "../../../../src/lib/travel/sharedMap.ts";
import type { ImageSize } from "../../../../src/lib/locations/mapScale.ts";
import type { MapPin, MapScale } from "../../../../src/types/location.types.ts";
import { portalTimeText, type Road } from "../../../../src/lib/travel/roads.ts";
import { rationsNeeded } from "../../../../src/rules/rations.ts";
import { DEFAULT_TRAVEL_PACE, formatTravelTime, fromMiles, getTravelPace, timeOfTravelHours, toMiles, TRAVEL_PACES, type TravelPaceId } from "../../../../src/rules/travelPace.ts";
import { type CompanionSpeed, baseMph, ON_FOOT_KEY, wayFlies, wildspaceMph, WAY_PRESETS, type Terrain, type TravelContext, type WayOfTravel } from "../../../../src/rules/travelSpeed.ts";
import { tablesAlong, tablesLine, type NamedTable, type PlacedTable, type TableOnTheWay } from "./roadTables.ts";
import type { AgentTool } from "./types.ts";
import { UUID_RE } from "./parse.ts";
import { MAX_DAYS_PASSED } from "./days.ts";

export const TRAVEL_TOOL_NAME = "travel";

export const TRAVEL_TOOL: AgentTool = {
  name: TRAVEL_TOOL_NAME,
  description:
    "Says how far it is from where the party is to another place of this campaign, by the campaign's own roads: the " +
    "distance, how long it takes at a pace, and the places the road passes. Call it before you tell any journey " +
    "between two settlements or across country, and never invent a distance or a number of days yourself. It moves " +
    "nobody and passes no time: tell the journey, then call pass_days with the days it took and go_to when the " +
    "party arrives. What happens on the way is yours to decide, " +
    "as a Dungeon Master does, at each place the road passes and at each night's camp: a chance meeting or a fight " +
    "(start_fight), a scene at the camp fire, a beat of a quest in play that has no fixed place (a glimpse of the " +
    "one they hunt, a messenger who finds them), or nothing at all. Go by pacing, not by a quota: a journey meant to " +
    "feel long and hard has more on it, and one that follows an eventful stretch is quiet and told in a sentence or " +
    "two. Whatever follows the party catches up with it on the road. When something at a stop needs the player's " +
    "answer (someone bars the way, a stranger asks something, a fight), the journey halts there: call pass_days " +
    "with only the days so far, do not call go_to, end your reply at that stop, and let the party arrive in a " +
    "later reply once it is settled.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["to_place_id"],
    properties: {
      to_place_id: { type: "string", description: "The id of the place the party is going to." },
      way: { type: "string", description: "How the party travels, a way's key, when the story has said (a sled, a ship, a mount). Leave it out for on foot; the answer lists the ways there are." },
      pace: { type: "string", enum: TRAVEL_PACES.map((p) => p.id), description: "How the party travels. Normal unless the story says they hurry or go carefully." },
    },
  },
};


function tablesOfTheWay(way: Way, map: TravelMap, parentOf: (id: string) => string | null, nameOf: (id: string) => string): TableOnTheWay[] {
  const onRoads = way.legs.flatMap((leg): TableOnTheWay[] => {
    const own = map.roadTables.find((r) => r.roadId === leg.roadId);
    return own === undefined ? [] : [{ table: { ...own.table, placeId: "" }, forPlace: `the road from ${nameOf(leg.from)} to ${nameOf(leg.to)}` }];
  });
  const [first] = way.legs;
  const places = first === undefined ? [] : [first.from, ...way.legs.map((leg) => leg.to)];
  const seen = new Set<string>();
  return [...onRoads, ...tablesAlong(places, parentOf, nameOf, map.tables)].filter((found) => {
    if (seen.has(found.table.id)) return false;
    seen.add(found.table.id);
    return true;
  });
}

/** One line per ground other than a road or open country: how much of the way it is, and that it slows travel. */
function groundsOf(legs: readonly { miles: number; terrain: string; going?: string }[], terrains: readonly Terrain[], unit: "mi" | "km"): string[] {
  const miles = new Map<string, number>();
  for (const leg of legs) {
    // A portal has no ground and wildspace no terrain: neither adds a line.
    if (leg.going === "portal" || leg.going === "space") continue;
    if (leg.terrain === "road" || leg.terrain === "open") continue;
    miles.set(leg.terrain, (miles.get(leg.terrain) ?? 0) + leg.miles);
  }
  return [...miles].map(([key, sum]) => {
    const terrain = terrains.find((t) => t.key === key);
    // "Difficult going (marsh, mountains)" reads as "difficult going" in a sentence.
    const name = terrain === undefined ? key : terrain.name.replace(/\s*\(.*\)\s*$/, "").toLowerCase();
    return `${Math.round(fromMiles(sum, unit) * 10) / 10} ${unit} of ${name}${terrain !== undefined && terrain.factor < 1 ? ", which slows travel" : ""}.`;
  });
}

/** The ways the party could travel (those with a speed), so the narrator can ask again with one. */
function waysLine(map: TravelMap): string {
  const ways = map.ways.filter((w) => baseMph(w, map.companionSpeed) !== null || wildspaceMph(w) !== null);
  // A spelljamming ship has a speed in wildspace and none on land: it is listed all the same, being how wildspace is crossed.
  return `Ways the party could travel: ${ways.map((w) => (w.key === ON_FOOT_KEY ? w.name : `${w.name} (way: ${w.key})`)).join(", ")}. Ask again with way if the story says how they travel.`;
}

/** The portals and the stretches of wildspace a way goes through, each with what it takes. */
function crossingLines(way: Way, travelling: WayOfTravel): string[] {
  return way.legs.flatMap((leg): string[] => {
    if (leg.going === "portal" && leg.fixedHours !== null) return [`The way goes through ${leg.name.trim() === "" ? "a portal" : leg.name.trim()}, ${portalTimeText(leg.fixedHours)}.`];
    if (leg.going === "space") return [`The way crosses wildspace${leg.name.trim() === "" ? "" : ` (${leg.name.trim()})`} by ${travelling.name.toLowerCase()}.`];
    return [];
  });
}

/** What the narrator is told when roads join two places only through wildspace and the party's way cannot cross it. */
function spaceBlocked(map: TravelMap, from: string, to: string): string {
  const ships = map.ways.filter((w) => w.kind === "space");
  const ask = ships.length === 0
    ? "The campaign has no way of travelling by spelljamming ship yet, so tell the journey without a distance or a number of days of your own."
    : `ask again with way: ${ships.map((w) => `${w.key} (${w.name})`).join(", ")}.`;
  return `Only a spelljamming ship crosses wildspace between ${from} and ${to}; ${ask}`;
}

/** What a campaign that counts food is told about a journey: the need, and the book's price for going without. */
function foodLine(days: number, ruleset: "2014" | "2024"): string {
  const need = rationsNeeded(days, 1);
  const without = ruleset === "2014"
    ? "by the 2014 rules a character can go 3 + their Constitution modifier days without food (at least 1) and then takes one level of exhaustion at the end of each further day"
    : "by the 2024 rules eating nothing for five days gives one Exhaustion level at the end of the fifth day and one more each day after";
  return `This campaign counts food: the journey takes ${need} ${need === 1 ? "ration" : "rations"} for each traveller. When you call pass_days for these days, set on_the_road to true: the table then takes the character's rations from their pack (then the party stash) by itself and tells the player what was eaten, so do not take them with your own tools. If the food runs short the character goes hungry, and you tell what that means in the story; ${without}.`;
}

export type ParsedTravel = { ok: true; value: { toPlaceId: string; paceId: TravelPaceId; wayKey: string | null } } | { ok: false; error: string };

export function parseTravel(input: Record<string, unknown>): ParsedTravel {
  const to = input.to_place_id;
  if (typeof to !== "string" || !UUID_RE.test(to)) return { ok: false, error: "to_place_id must be the id of a place of this campaign." };
  const pace = input.pace;
  if (pace !== undefined && !TRAVEL_PACES.some((p) => p.id === pace)) return { ok: false, error: `pace must be one of ${TRAVEL_PACES.map((p) => p.id).join(", ")}.` };
  // A way is checked against the campaign's own (`travelAnswer`): there is no fixed list to check it against here.
  const way = input.way;
  if (way !== undefined && (typeof way !== "string" || way === "")) return { ok: false, error: "way must be the key of a way of travelling, as the travel answer lists them." };
  return { ok: true, value: { toPlaceId: to, paceId: pace === undefined ? DEFAULT_TRAVEL_PACE : (pace as TravelPaceId), wayKey: way === undefined ? null : way } };
}

/** A place as the journey needs it: its name and what it lies inside. */
export interface TravelPlace {
  id: string;
  name: string;
  parentId: string | null;
}

export interface TravelMap {
  places: readonly TravelPlace[];
  roads: readonly Road[];
  /** The roll tables the DM placed on places of the campaign (`roadTables.ts`). */
  tables: readonly PlacedTable[];
  /**
   * The edition whose food rules this campaign plays by, when it has the optional rule "Rations on the Road" on;
   * null when it does not count food (most tables), or plays no edition the rule is written for.
   */
  food: "2014" | "2024" | null;
  /** The tables roads name as their own (`location_roads.roll_table_id`), by road. */
  /** The terrains a road may go over: the presets with the campaign's own laid over them. */
  terrains: readonly Terrain[];
  /** The ways the party may travel: the presets with the campaign's own laid over them. */
  ways: readonly WayOfTravel[];
  /** A companion's speed in feet for a way it carries or pulls (its fly speed for a flying way); null when unknown. */
  companionSpeed: CompanionSpeed;
  roadTables: readonly { roadId: string; table: Omit<PlacedTable, "placeId"> }[];
  /** The tables that entries of those name, and theirs in turn (#1449): rolled along, never listed. */
  nestedTables: readonly NamedTable[];
  /** The terrain between places with no road, and how much the straight line on a map is lengthened (1 with "Off the Road" off). */
  openLand: { terrain: string; winding: number };
  /**
   * A place's map as a journey measures it: scale, pins and the picture's size. Null when the place has no scaled
   * map or its picture cannot be measured. Read lazily, only for the shared map of a journey no road answers, so
   * the picture is never fetched when roads say how far it is.
   */
  mapOf: (placeId: string) => Promise<TravelMapOf | null>;
}

export interface TravelMapOf {
  name: string;
  scale: MapScale;
  pins: readonly MapPin[];
  size: ImageSize;
}

/** Every table of the campaign the narrator may roll on: those on places and those roads name. */
export function rollableTables(map: TravelMap): PlacedTable[] {
  return [...map.tables, ...map.roadTables.map((r) => ({ ...r.table, placeId: "" }))];
}

/** The table an entry names, among those loaded for this campaign's journeys. */
export function tableResolver(map: TravelMap): (id: string) => NamedTable | null {
  const byId = new Map([...map.nestedTables, ...rollableTables(map)].map((t) => [t.id, t]));
  return (id) => byId.get(id) ?? null;
}

/** What a journey is told as, once its distance and ground are known: time, nights, tables, food and the way on. */
function toldJourney(input: {
  head: string;
  unitLines: string[];
  passedLine: string;
  hours: number;
  by: TravelContext;
  tables: TableOnTheWay[];
  toId: string;
  paceId: TravelPaceId;
  map: TravelMap;
}): { content: string; isError: boolean } {
  const time = timeOfTravelHours(input.hours);
  // A way of portals crossed at once takes no time: no day passes, so there is nothing for pass_days to move.
  const atOnce = time.calendarDays === 0;
  const pace = getTravelPace(input.paceId);
  // A night is spent on the road after each full day of travel that is not the last stretch into the destination.
  const nights = Math.max(0, time.calendarDays - 1);
  const chosen = input.by.way;
  const lines = [
    atOnce
      ? `${input.head}, at once: no time passes.`
      : `${input.head}, ${formatTravelTime(time)} of travel at a ${pace.label.toLowerCase()} pace (${time.calendarDays} ${time.calendarDays === 1 ? "day" : "days"} on the calendar).`,
    ...(chosen.key !== ON_FOOT_KEY ? [`They travel by ${chosen.name.toLowerCase()}.`] : []),
    ...input.unitLines,
    input.passedLine,
    atOnce ? "They arrive the same moment: no night on the road." : nights === 0 ? "They arrive the same day: no night on the road." : `${nights} ${nights === 1 ? "night" : "nights"} on the road.`,
    // The tables for this journey: each road's own first (the road is where the party is between two places),
    // then those that hold for where it starts, what it passes and where it ends. A table is listed once.
    ...[tablesLine(input.tables)].filter((line): line is string => line !== null),
    ...(input.map.food === null || atOnce ? [] : [foodLine(time.calendarDays, input.map.food)]),
    waysLine(input.map),
    arrival(time.calendarDays, input.toId),
  ];
  return { content: lines.join("\n"), isError: false };
}

/**
 * How the narrator carries the journey out. One reply passes at most `MAX_DAYS_PASSED` days (`pass_days` and the
 * date's own function both hold to it), so a longer journey is told in stages, the party arriving in the reply
 * that passes its last days. The total is never clamped: every day of it passes.
 */
function arrival(days: number, toId: string): string {
  if (days === 0) return `When they arrive, call go_to with ${toId}; no days pass, so do not call pass_days.`;
  if (days <= MAX_DAYS_PASSED) return `When they arrive, call pass_days with ${days} and on_the_road true, and go_to with ${toId}.`;
  return `One reply passes at most ${MAX_DAYS_PASSED} days, so tell this journey in stages: in each reply call pass_days with on_the_road true for the days that stretch took, at most ${MAX_DAYS_PASSED}, until ${days} have passed in all, and call go_to with ${toId} only in the reply that passes the last of them.`;
}

/**
 * The straight line across the map two places share, for a journey no road answers; null when there is none to
 * measure (no shared map, no scale, no picture size, an end without a pin). The Atlas gives the same answer
 * (`journeyByMap`): the same sum, the same winding, the same open land.
 */
async function answerByMap(fromId: string, toId: string, paceId: TravelPaceId, map: TravelMap, by: TravelContext, parentOf: (id: string) => string | null, nameOf: (id: string) => string) {
  const shared = sharedMapOf(fromId, toId, parentOf);
  if (shared === null) return null;
  const place = await map.mapOf(shared.mapId);
  if (place === null) return null;
  const line = straightLineOnMap({ shared, pins: place.pins, scale: place.scale, size: place.size });
  if (line === null) return null;
  // A flyer takes the line as it is and crosses no ground; anyone else winds over the campaign's open land.
  const flies = wayFlies(by.way);
  const winding = flies ? 1 : Math.max(1, map.openLand.winding);
  const distance = line.distance * winding;
  const leg = { miles: toMiles(distance, line.unit), terrain: map.openLand.terrain, going: "track" as const };
  const hours = travelHoursOf(leg, by);
  const shown = Math.round(distance * 10) / 10;
  const bare = Math.round(line.distance * 10) / 10;
  const lengthened = winding > 1 ? ` (no road: the way goes over open country, lengthened by the Off the Road rule from the ${bare} ${line.unit} of the line)` : "";
  return toldJourney({
    head: `In a straight line on the map of ${place.name}: ${shown} ${line.unit}${lengthened}`,
    unitLines: flies ? [] : groundsOf([leg], map.terrains, line.unit),
    passedLine: "No road joins them, so the way passes no other place of the campaign.",
    hours,
    by,
    // Without roads, only the tables the DM placed on the two places themselves hold.
    tables: tablesAlong([fromId, toId], parentOf, nameOf, map.tables),
    toId,
    paceId,
    map,
  });
}

/**
 * What the narrator is told about the way from where the party is to a place. Always an answer it can tell from:
 * when the roads do not say, it is told so and to keep the journey vague rather than make up a number.
 */
export async function travelAnswer(fromId: string | null, toId: string, paceId: TravelPaceId, map: TravelMap, wayKey: string | null = null): Promise<{ content: string; isError: boolean }> {
  const chosen = wayKey === null ? undefined : map.ways.find((w) => w.key === wayKey);
  if (wayKey !== null && chosen === undefined) return { content: `No way of travelling has the key ${wayKey}. The ways are: ${map.ways.map((w) => w.key).join(", ")}.`, isError: true };
  const byId = new Map(map.places.map((p) => [p.id, p]));
  const to = byId.get(toId);
  if (to === undefined) return { content: "No place of this campaign has that id. Find the place with search first.", isError: true };
  if (fromId === null || !byId.has(fromId)) return { content: "Where the party is has not been set. Call go_to for the place they are in first.", isError: true };
  const parentOf = (id: string): string | null => byId.get(id)?.parentId ?? null;
  const nameOf = (id: string): string => byId.get(id)?.name ?? "a place";
  const start = roadPlaceOf(fromId, parentOf, map.roads);
  const end = roadPlaceOf(toId, parentOf, map.roads);
  const unknown = { content: `The campaign's roads do not say how far it is from ${nameOf(fromId)} to ${to.name}. Tell the journey without a distance or a number of days of your own; "some days" is as exact as you may be.`, isError: false };
  if (start !== null && start === end) return { content: `${to.name} is in or at ${nameOf(start)}, where the party already is: there is no journey to tell. Call go_to when they get there.`, isError: false };

  // Time is worked leg by leg: the ground and the way of travelling decide each (`rules/travelSpeed.ts`). A leg the
  // way cannot travel (no speed) is walked.
  const foot = map.ways.find((w) => w.key === ON_FOOT_KEY);
  const walked: TravelContext = { paceId, way: foot ?? WAY_PRESETS[0], terrains: map.terrains, companionSpeed: map.companionSpeed };
  const by: TravelContext = { ...walked, way: chosen ?? walked.way };
  // The quickest way by the time it takes this way of travelling, as the Atlas finds it (`journeyByRoad`): a portal
  // costs its own time and wildspace is crossed only by a ship.
  // A flyer takes the straight line on the map both places share, roads or not, as the Atlas has it (decision 10).
  if (wayFlies(by.way)) {
    const flown = await answerByMap(fromId, toId, paceId, map, by, parentOf, nameOf);
    if (flown !== null) return flown;
  }
  const way = start === null || end === null ? null : shortestWay(start, end, map.roads, { cost: hoursCost(by) });
  if (start !== null && end !== null && way === null && blockedBySpace(start, end, map.roads, by)) return { content: spaceBlocked(map, nameOf(start), to.name), isError: false };
  // Roads come first: a distance someone wrote down is truer than a ruler laid across a picture. Only with no
  // chain of roads does the map both places are pinned on say how far apart they are.
  if (way === null || start === null || end === null) return (await answerByMap(fromId, toId, paceId, map, by, parentOf, nameOf)) ?? unknown;

  // Written in kilometres only when every road with a distance is, as the place's entry writes it.
  const roadById = new Map(map.roads.map((road) => [road.id, road]));
  const measured = way.legs.filter((leg) => leg.going !== "portal");
  const unit = measured.every((leg) => roadById.get(leg.roadId)?.unit === "km") ? "km" : "mi";
  const distance = Math.round(fromMiles(way.miles, unit) * 10) / 10;
  const hours = way.legs.reduce((sum, leg) => sum + travelHoursOf(leg, by), 0);
  const passed = placesPassed(way).map(nameOf);
  return toldJourney({
    // A way that is all portals has no distance to speak of, only the times of its crossings.
    head: measured.length === 0 ? `By portal from ${nameOf(start)} to ${nameOf(end)}` : `By road from ${nameOf(start)} to ${nameOf(end)}: ${distance} ${unit}`,
    unitLines: [...crossingLines(way, by.way), ...groundsOf(way.legs, map.terrains, unit)],
    passedLine: passed.length === 0 ? "The road passes no other place of the campaign." : `The road passes ${passed.join(", then ")}.`,
    hours,
    by,
    tables: tablesOfTheWay(way, map, parentOf, nameOf),
    toId,
    paceId,
    map,
  });
}
