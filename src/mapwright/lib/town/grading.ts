/*
 * What each road is drawn as, and since when (#1456): a track is laid, and later made up into something better.
 * The dates are on the born clock, so a population only chooses which of them have happened.
 *
 * A road travelled a lot is upgraded because there is an economic reason not to leave it dirt: the great roads,
 * gate to market, climb to avenue, and every other road gets one step at most. A city grown from a hamlet keeps
 * its crooked middle, having no room for straight roads, so an upgrade changes the class (surface, width,
 * drawing) and never the route.
 */
import { MAX_BORN, WALL_RINGS, bornForPopulation } from "@/mapwright/lib/town/params";
import type { Frame, RawRoad, ToBorn } from "@/mapwright/lib/town/stageTypes";
import { NEVER, type Road } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const [TRAIL, LANE, STREET] = [0, 1, 2];

/** When the village, town and city eras begin. */
const VILLAGE = bornForPopulation(150);
const TOWN = bornForPopulation(1000);
const CITY = bornForPopulation(5000);
/** A great road is made up a little before its surroundings are built. */
const AHEAD = 0.04;
/** How long after it is laid a street gets its one step up. */
const PROMOTE_AFTER = 0.12;
/** Raw time beyond which a street is on the outskirts and stays a track or a lane. */
const OUTSKIRTS_RAW = 0.8;

type Dates = [trail: number, lane: number, street: number, avenue: number];

const happens = (born: number): number => (born > MAX_BORN ? NEVER : born);

/** The raw time out to which a great road is gate to market: the edge the outermost wall ring would follow. */
const MARKET_RAW = WALL_RINGS[WALL_RINGS.length - 1].raw;

/**
 * A great road. Gate to market it climbs to an avenue; in the suburbs outside the outer ring's edge it is what a
 * village's road would be, a lane that becomes a street only once the town has reached it; where the town never
 * reaches it stays a track for ever. `reached` is the born time the town gets to the vertex.
 */
function arterial(reached: number, market: boolean, main: boolean): Dates {
  if (reached > MAX_BORN) return [0, NEVER, NEVER, NEVER];
  // A village has one lane, its great road; every other great road is a track until the town era.
  const lane = happens(Math.max(main ? VILLAGE : TOWN, reached - AHEAD));
  if (market) {
    return [0, lane, happens(Math.max(TOWN, reached - AHEAD)), happens(Math.max(CITY, reached - AHEAD))];
  }
  return [0, lane, happens(Math.max(TOWN, reached)), NEVER];
}

function street(reached: number, outskirts: boolean): Dates {
  const dates: Dates = [NEVER, NEVER, NEVER, NEVER];
  // One class under the era it is born into.
  const laid = outskirts || reached < TOWN ? TRAIL : reached < CITY ? LANE : STREET;
  for (let c = TRAIL; c <= laid; c++) dates[c] = reached;
  // A side road is made up into a lane no earlier than the town era: before it a village has the one lane.
  if (laid < STREET) dates[laid + 1] = happens(Math.max(laid === TRAIL ? TOWN : 0, reached + PROMOTE_AFTER));
  return dates;
}

function squared(a: Point, b: Point): number {
  return (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]);
}

/** The village's one lane: the great road that passes nearest the centre, the lowest id if two do. */
export function mainRoad(roads: readonly RawRoad[], centre: Point): string | null {
  let best: { id: string; near: number } | null = null;
  for (const road of roads) {
    if (road.kind !== "arterial") continue;
    const near = Math.min(...road.points.map((p) => squared(p, centre)));
    if (best === null || near < best.near || (near === best.near && road.id < best.id)) best = { id: road.id, near };
  }
  return best === null ? null : best.id;
}

export function gradeRoads(input: { roads: readonly RawRoad[]; toBorn: ToBorn; frame: Frame }): Road[] {
  const { roads, toBorn, frame } = input;
  const main = mainRoad(roads, frame.centre);
  return roads.map(({ id, way, kind, points, raw }): Road => {
    const copy = points.map(([x, y]): Point => [x, y]);
    const great = kind === "arterial" || kind === "bridge";
    const dates = points.map(([x, y], i) => {
      const place = frame.sBase(x, y);
      // A great road is older than the town, so its stored raw time says nothing: the ground decides.
      if (great) return arterial(toBorn(place), place <= MARKET_RAW, id === main);
      return street(toBorn(raw[i]), place > OUTSKIRTS_RAW);
    });
    return {
      id,
      way,
      kind,
      points: copy,
      since: [dates.map((d) => d[0]), dates.map((d) => d[1]), dates.map((d) => d[2]), dates.map((d) => d[3])],
    };
  });
}
