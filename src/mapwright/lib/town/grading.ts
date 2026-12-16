/*
 * What each road is drawn as, and since when (#1456): a track is laid, and later made up into something better.
 * The dates are on the born clock, so a population only chooses which of them have happened.
 *
 * A road travelled a lot is upgraded because there is an economic reason not to leave it dirt: the great roads,
 * gate to market, climb to avenue, and every other road gets one step at most. A city grown from a hamlet keeps
 * its crooked middle, having no room for straight roads, so an upgrade changes the class (surface, width,
 * drawing) and never the route.
 */
import type { Frame, RawRoad, ToBorn } from "@/mapwright/lib/town/stageTypes";
import { NEVER, type Road } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const [TRAIL, LANE, STREET] = [0, 1, 2];

/** When the village, town and city eras begin. */
const VILLAGE = 0.14;
const TOWN = 0.38;
const CITY = 0.78;
/** A great road is made up a little before its surroundings are built. */
const AHEAD = 0.04;
/** Long before the town gets there, a great road outside it is already a lane. */
const COUNTRY_LANE = 0.55;
const COUNTRY_LEAD = 0.9;
/** How long after it is laid a street gets its one step up. */
const PROMOTE_AFTER = 0.12;
/** Raw time beyond which a street is on the outskirts and stays a track or a lane. */
const OUTSKIRTS_RAW = 0.8;

type Dates = [trail: number, lane: number, street: number, avenue: number];

const happens = (born: number): number => (born > 1 ? NEVER : born);

function arterial(reached: number): Dates {
  return [
    0,
    happens(Math.min(Math.max(VILLAGE, reached - AHEAD), Math.max(COUNTRY_LANE, reached - COUNTRY_LEAD))),
    happens(Math.max(TOWN, reached - AHEAD)),
    happens(Math.max(CITY, reached - AHEAD)),
  ];
}

function street(reached: number, outskirts: boolean): Dates {
  const dates: Dates = [NEVER, NEVER, NEVER, NEVER];
  // One class under the era it is born into.
  const laid = outskirts || reached < TOWN ? TRAIL : reached < CITY ? LANE : STREET;
  for (let c = TRAIL; c <= laid; c++) dates[c] = reached;
  if (laid < STREET) dates[laid + 1] = happens(reached + PROMOTE_AFTER);
  return dates;
}

export function gradeRoads(input: { roads: readonly RawRoad[]; toBorn: ToBorn; frame: Frame }): Road[] {
  const { roads, toBorn, frame } = input;
  return roads.map(({ id, way, kind, points, raw, since }): Road => {
    const copy = points.map(([x, y]): Point => [x, y]);
    // A locked road keeps the dates it was frozen with.
    if (since) return { id, way, kind, points: copy, since };
    const great = kind === "arterial" || kind === "bridge";
    const dates = points.map(([x, y], i) => {
      const reached = toBorn(raw[i]);
      return great ? arterial(reached) : street(reached, frame.sBase(x, y) > OUTSKIRTS_RAW);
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
