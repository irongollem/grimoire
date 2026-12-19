/*
 * A town seen while it is still being grown (#1456, "watch it grow"): the generator hands out what it has made so
 * far, in the order it makes it, for the screen to sketch while it waits. A side channel: nothing here is read
 * back, so a town grown with a watcher is the town grown without one.
 */
import type { RawBuilding, RawRoad } from "@/mapwright/lib/town/stageTypes";
import { NEVER, type Building } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** In the order they are made. */
export const GROWTH_STAGES = ["land", "roads", "lanes", "village", "town"] as const;
export type GrowthStage = (typeof GROWTH_STAGES)[number];

/** Many lines or rings in two flat arrays: x, y pairs, and where each one ends (in points). */
export interface Packed {
  xy: Float32Array;
  ends: Uint32Array;
}

/** Everything made so far, so each snapshot can be drawn on its own. */
export interface TownSnapshot {
  stage: GrowthStage;
  centre: Point;
  crossing: Point | null;
  /** A ring a shore or island; drawn even-odd. */
  water: Packed;
  /** The great roads, bridges among them. */
  roads: Packed;
  /** The streets; which of them the town has yet is not known before its houses are dated. */
  lanes: Packed;
  houses: Packed;
  /** When each house is built, on the born clock. */
  born: Float32Array;
  walls: Packed;
  /** When each stretch of `walls` is raised. */
  wallBorn: Float32Array;
}

export type GrowthWatcher = (snapshot: TownSnapshot) => void;

function pack(lines: readonly (readonly Point[])[]): Packed {
  const xy = new Float32Array(lines.reduce((sum, line) => sum + line.length * 2, 0));
  const ends = new Uint32Array(lines.length);
  let at = 0;
  lines.forEach((line, i) => {
    for (const [x, y] of line) {
      xy[at++] = x;
      xy[at++] = y;
    }
    ends[i] = at / 2;
  });
  return { xy, ends };
}

export function unpack({ xy, ends }: Packed): Point[][] {
  return Array.from(ends, (end, i) => {
    const line: Point[] = [];
    for (let at = i === 0 ? 0 : ends[i - 1]; at < end; at++) line.push([xy[2 * at], xy[2 * at + 1]]);
    return line;
  });
}

/** Whose memory to hand over with a snapshot rather than copy. */
export function snapshotBuffers(s: TownSnapshot): ArrayBuffer[] {
  return [s.born, s.wallBorn, ...[s.water, s.roads, s.lanes, s.houses, s.walls].flatMap((p) => [p.xy, p.ends])].map((a) => a.buffer as ArrayBuffer);
}

/**
 * What the generator tells as it goes. One generation can grow a town more than once (the baseline under a painted
 * run, a lock sited again), so each stage is told once and never after a later one.
 */
export function growthTeller(watch: GrowthWatcher) {
  let told = -1;
  const made: { centre: Point; crossing: Point | null; water: Point[][]; roads: Point[][]; lanes: Point[][]; houses: Point[][]; born: number[]; walls: Point[][]; wallBorn: number[] } = {
    centre: [0, 0], crossing: null, water: [], roads: [], lanes: [], houses: [], born: [], walls: [], wallBorn: [],
  };
  function tell(stage: GrowthStage, add: () => void) {
    const rank = GROWTH_STAGES.indexOf(stage);
    if (rank <= told) return;
    told = rank;
    add();
    watch({
      stage,
      centre: made.centre,
      crossing: made.crossing,
      water: pack(made.water),
      roads: pack(made.roads),
      lanes: pack(made.lanes),
      houses: pack(made.houses),
      born: Float32Array.from(made.born),
      walls: pack(made.walls),
      wallBorn: Float32Array.from(made.wallBorn),
    });
  }
  const points = (roads: readonly { points: Point[] }[]) => roads.map((road) => road.points);
  return {
    land(centre: Point, crossing: Point | null, water: readonly { area: Point[][] }[]) {
      tell("land", () => Object.assign(made, { centre, crossing, water: water.flatMap((body) => body.area) }));
    },
    roads(great: readonly RawRoad[]) {
      tell("roads", () => (made.roads = points(great)));
    },
    lanes(streets: readonly RawRoad[]) {
      tell("lanes", () => (made.lanes = points(streets.filter((road) => road.kind === "street" || road.kind === "spur"))));
    },
    village(houses: readonly RawBuilding[], bornOf: ReadonlyMap<string, number>) {
      tell("village", () => {
        const dated = houses.filter((house) => (bornOf.get(house.id) ?? NEVER) < NEVER);
        made.houses = dated.map((house) => house.parts[0].ring);
        made.born = dated.map((house) => bornOf.get(house.id) as number);
      });
    },
    town(buildings: readonly Building[], walls: readonly { born: number; runs: Point[][] }[]) {
      tell("town", () => {
        made.houses = buildings.map((house) => house.parts[0].ring);
        made.born = buildings.map((house) => house.born);
        made.walls = walls.flatMap((wall) => wall.runs);
        made.wallBorn = walls.flatMap((wall) => wall.runs.map(() => wall.born));
      });
    },
  };
}

export type GrowthTeller = ReturnType<typeof growthTeller>;
