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
function arterial(reached: number, market: boolean): Dates {
  if (reached > MAX_BORN) return [0, NEVER, NEVER, NEVER];
  // In a village every great road is a lane round the green.
  const lane = happens(Math.max(VILLAGE, reached - AHEAD));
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
  // A side road is made up into a lane once it has been walked for a while, in a village already; out on the
  // outskirts not before the town era.
  const floor = outskirts ? TOWN : VILLAGE;
  if (laid < STREET) dates[laid + 1] = happens(Math.max(laid === TRAIL ? floor : 0, reached + PROMOTE_AFTER));
  return dates;
}

/**
 * A road the DM drew is its class from the founding on, at every vertex, and never a better one: the town's own
 * reckoning of upgrades is not applied to it, so a lane drawn is a lane at a hamlet's size and a city's.
 */
const drawnDates = (drawn: 0 | 1 | 2 | 3): Dates => [0, 1, 2, 3].map((c) => (c <= drawn ? 0 : NEVER)) as Dates;

export function gradeRoads(input: { roads: readonly RawRoad[]; toBorn: ToBorn; frame: Frame }): Road[] {
  const { roads, toBorn, frame } = input;
  return roads.map(({ id, way, kind, points, raw, drawnClass }): Road => {
    const copy = points.map(([x, y]): Point => [x, y]);
    const great = kind === "arterial" || kind === "bridge";
    const dates = points.map(([x, y], i) => {
      if (drawnClass !== undefined) return drawnDates(drawnClass);
      const place = frame.sBase(x, y);
      // A great road is older than the town, so its stored raw time says nothing: the ground decides.
      if (great) return arterial(toBorn(place), place <= MARKET_RAW);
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
