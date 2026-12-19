import { describe, expect, it } from "vitest";
import { gradeRoads } from "@/mapwright/lib/town/grading";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { townOnGround } from "@/mapwright/lib/town/generate";
import { bornForPopulation, MAX_BORN, tune, WALL_RINGS } from "@/mapwright/lib/town/params";
import { makeFrame } from "@/mapwright/lib/town/site";
import { testGround } from "@/mapwright/lib/town/testGround";
import type { Frame, RawRoad } from "@/mapwright/lib/town/stageTypes";
import { NEVER, ROAD_CLASSES, type Road, type TownRecipe } from "@/mapwright/public/town";

/** sBase is x / 1000, so a vertex beyond x = 800 is on the outskirts. */
const frame: Frame = {
  centre: [0, 0],
  crossing: null,
  tan: [1, 0],
  nrm: [0, -1],
  side: 1,
  sBase: (x) => x / 1000,
  sAt: (x) => x / 1000,
};

/** Raw time is the born time here; raw 9 is never. */
const toBorn = (raw: number) => (raw > MAX_BORN ? NEVER : raw);

function grade(kind: Road["kind"], reached: number, x = 0): Road {
  const road: RawRoad = { id: "r", way: "w", kind, points: [[x, 0]], raw: [reached], stem: null };
  return gradeRoads({ roads: [road], toBorn, frame })[0];
}

function classAt(road: Road, t: number): string {
  let best = "none";
  road.since.forEach((dates, c) => {
    if (dates[0] <= t) best = ROAD_CLASSES[c];
  });
  return best;
}

const REACHED = [0, 0.1, 0.14, 0.3, 0.38, 0.6, 0.78, 0.88, 0.9, 1, 1.2, 1.3, 9];

describe("gradeRoads", () => {
  it("never gives a higher class an earlier date than a lower one, on any kind of road", () => {
    for (const kind of ["arterial", "bridge", "street", "spur"] as const) {
      for (const reached of REACHED) {
        for (const x of [0, 900]) {
          const dates = grade(kind, reached, x).since.map((d) => d[0]);
          expect(dates, `${kind} ${reached} ${x}`).toEqual([...dates].sort((a, b) => a - b));
          for (const date of dates) expect(date <= MAX_BORN || date === NEVER).toBe(true);
        }
      }
    }
  });

  it("makes an old centre great road a trail, lane, street and avenue as the town grows", () => {
    const road = grade("arterial", 0);
    const classes = [90, 600, 2600, 20000].map((souls) => classAt(road, bornForPopulation(souls)));
    expect(classes).toEqual(["trail", "lane", "street", "avenue"]);
  });

  it("grades a great road by where it lies, never by its stored raw time", () => {
    // Raw 0 everywhere, as arterials.ts stores it: only the position can tell the vertices apart.
    const road: RawRoad = {
      id: "r",
      way: "w",
      kind: "arterial",
      points: [[0, 0], [500, 0], [1000, 0], [1500, 0]],
      raw: [0, 0, 0, 0],
      stem: null,
    };
    const dates = gradeRoads({ roads: [road], toBorn, frame })[0].since;
    // Gate to market (to 1.3, x = 1300): an avenue. Outside it the town is not reached (sBase 1.5 is never): a track.
    expect(dates[3].map((d) => d <= MAX_BORN)).toEqual([true, true, true, false]);
    expect(dates[1][3]).toBe(NEVER);
    expect(dates[0]).toEqual([0, 0, 0, 0]);
  });

  it("dates a great road reached after 20,000 souls, and drops one the clock never reaches", () => {
    // Bug: "reached > 1" for never, so a road to the outer ring of a city of 50,000 stays a track for ever.
    // The road is graded where it lies (sBase is x / 1000), so x = 1200 is the town's edge at 1.2.
    const dates = grade("arterial", 0, 1200).since.map((d) => d[0]);
    expect(dates[0]).toBe(0);
    for (const date of dates.slice(1)) expect(date).toBeCloseTo(1.16, 9);
    expect(grade("arterial", 0, 1000 * (MAX_BORN + 0.01)).since.map((d) => d[0])).toEqual([0, NEVER, NEVER, NEVER]);
  });

  it("makes the suburbs outside the outer wall edge a lane that becomes a street only once the town arrives", () => {
    // sBase 1.31 is just past the outer ring (1.3), and this born clock still reaches it, at 0.5.
    const wide: Frame = { ...frame, sBase: (x) => 1.31 + x / 100000 };
    const born = (raw: number) => (raw > 1.4 ? NEVER : 0.5);
    const road: RawRoad = { id: "r", way: "w", kind: "arterial", points: [[0, 0]], raw: [0], stem: null };
    const since = gradeRoads({ roads: [road], toBorn: born, frame: wide })[0].since;
    expect(since.map((d) => d[0])).toEqual([0, 0.46, 0.5, NEVER]);
  });

  it.each([
    // reached, dates of trail, lane, street, avenue
    // A side road is made up into a lane PROMOTE_AFTER (0.12) after it is laid, and never before the village era
    // (150 souls, born 0.14).
    [0.01, [0.01, 0.14, NEVER, NEVER]],
    [0.05, [0.05, 0.17, NEVER, NEVER]],
    [0.2, [0.2, 0.32, NEVER, NEVER]],
    [0.5, [0.5, 0.5, 0.62, NEVER]],
    [0.8, [0.8, 0.8, 0.8, NEVER]],
    [0.92, [0.92, 0.92, 0.92, NEVER]],
  ])("lays a street born at %s one class under its era and promotes it once, never past street", (reached, want) => {
    const dates = grade("street", reached).since.map((d) => d[0]);
    dates.forEach((date, c) => expect(date).toBeCloseTo(want[c], 9));
  });

  it("never promotes after the town is full grown, and never draws a street nothing reaches", () => {
    expect(grade("street", 0.7).since[2][0]).toBeCloseTo(0.82, 9);
    // The clock runs on to MAX_BORN: 0.95 still has time to be promoted, 1.25 has not.
    expect(grade("spur", 0.95, 900).since.map((d) => d[0])).toEqual([0.95, 0.95 + 0.12, NEVER, NEVER]);
    expect(grade("spur", 1.25, 900).since.map((d) => d[0])).toEqual([1.25, NEVER, NEVER, NEVER]);
    expect(grade("street", 9).since.map((d) => d[0])).toEqual([NEVER, NEVER, NEVER, NEVER]);
  });

  it("makes every great road of a village a lane, not only the one nearest the centre", () => {
    // Bug: the village's one lane. A second great road, 300 m out, stayed a track until the town era, so a
    // village read as a ribbon along one road with the rest left to the fields.
    const roads: RawRoad[] = [
      { id: "a", way: "a", kind: "arterial", points: [[0, 0]], raw: [0], stem: null },
      { id: "b", way: "b", kind: "arterial", points: [[300, 0]], raw: [0], stem: null },
    ];
    const village = bornForPopulation(600);
    for (const road of gradeRoads({ roads, toBorn, frame })) expect(classAt(road, village), road.id).toBe("lane");
  });

  it("holds an outskirts side street a track until the town era, a village street not", () => {
    // Bug: the village floor applied on the outskirts, so a far street was a lane at 150 souls.
    expect(grade("street", 0.01, 900).since[1][0]).toBeCloseTo(bornForPopulation(1000), 9);
    expect(grade("street", 0.01).since[1][0]).toBeCloseTo(bornForPopulation(150), 9);
  });

  it("keeps an outskirts street a track that becomes a lane, whatever the era", () => {
    const dates = grade("street", 0.8, 900).since.map((d) => d[0]);
    expect(dates[0]).toBe(0.8);
    expect(dates[1]).toBeCloseTo(0.92, 9);
    expect(dates.slice(2)).toEqual([NEVER, NEVER]);
  });
});

/** The generator's own roads: the input the grading above is only ever given by townOnGround. */
describe("the dates the generator gives its roads", () => {
  const recipe = (seed: number, sprawl: number): TownRecipe => ({
    seed,
    strokes: [],
    pins: [],
    population: 2600,
    order: null,
    sprawl,
    fortification: 0.5,
    greenery: 0.5,
    locks: [],
  });
  const ground = testGround();
  // A compact village-like spread, the default and a wide city-like one, over several seeds.
  const recipes = [1, 7, 23].flatMap((seed) => [0, 0.5, 1].map((sprawl) => recipe(seed, sprawl)));
  const towns = recipes.map((of) => {
    const model = townOnGround(of, ground);
    const there = makeFrame({ recipe: of, ground, tuning: tune(of) });
    return { model, sBase: there.sBase };
  });
  const great = (model: (typeof towns)[number]["model"]) =>
    model.roads.filter((r) => r.kind === "arterial" || r.kind === "bridge");
  const outer = WALL_RINGS[WALL_RINGS.length - 1].raw;

  it("never makes an avenue beyond the edge the outermost wall would follow, whatever the fortification", () => {
    let avenues = 0;
    for (const { model, sBase } of towns) {
      for (const road of great(model)) {
        road.points.forEach(([x, y], i) => {
          if (road.since[3][i] <= 1) avenues++;
          if (sBase(x, y) > outer) expect(road.since[3][i], `${road.id} ${i}`).toBe(NEVER);
        });
      }
    }
    // Control: the rule is not satisfied by there being no avenues at all.
    expect(avenues).toBeGreaterThan(0);
  });

  it("leaves a road beyond where the town ever builds a track for ever", () => {
    let beyond = 0;
    for (const { model, sBase } of towns) {
      // The town reaches as far as its last house; a margin covers the noise in the spatial clock.
      const reach = Math.max(
        ...model.lots.map((lot) => {
          const [x, y] = ringCentroid(lot.ring);
          return sBase(x, y);
        }),
      );
      for (const road of great(model)) {
        road.points.forEach(([x, y], i) => {
          if (sBase(x, y) <= reach + 0.1) return;
          beyond++;
          expect([1, 2, 3].map((c) => road.since[c][i]), `${road.id} ${i}`).toEqual([NEVER, NEVER, NEVER]);
        });
      }
    }
    // Control: there are great-road vertices out in the country to hold to it.
    expect(beyond).toBeGreaterThan(0);
  });

  it("dates every vertex of every road in step with its class, and an avenue exists inside the town", () => {
    let inside = 0;
    for (const { model, sBase } of towns) {
      for (const road of model.roads) {
        road.points.forEach(([x, y], i) => {
          const dates = [0, 1, 2, 3].map((c) => road.since[c][i]);
          expect(dates, `${road.id} ${i}`).toEqual([...dates].sort((a, b) => a - b));
          const great = road.kind === "arterial" || road.kind === "bridge";
          if (great && sBase(x, y) < 0.5 && dates[3] <= 1) inside++;
        });
      }
    }
    expect(inside).toBeGreaterThan(0);
  });
});
