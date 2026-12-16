import { describe, expect, it } from "vitest";
import { gradeRoads } from "@/mapwright/lib/town/grading";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import type { Frame, RawRoad } from "@/mapwright/lib/town/stageTypes";
import { NEVER, ROAD_CLASSES, type Road } from "@/mapwright/public/town";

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
const toBorn = (raw: number) => (raw > 1 ? NEVER : raw);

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

const REACHED = [0, 0.1, 0.14, 0.3, 0.38, 0.6, 0.78, 0.88, 0.9, 1, 9];

describe("gradeRoads", () => {
  it("never gives a higher class an earlier date than a lower one, on any kind of road", () => {
    for (const kind of ["arterial", "bridge", "street", "spur"] as const) {
      for (const reached of REACHED) {
        for (const x of [0, 900]) {
          const dates = grade(kind, reached, x).since.map((d) => d[0]);
          expect(dates, `${kind} ${reached} ${x}`).toEqual([...dates].sort((a, b) => a - b));
          for (const date of dates) expect(date <= 1 || date === NEVER).toBe(true);
        }
      }
    }
  });

  it("makes an old centre great road a trail, lane, street and avenue as the town grows", () => {
    const road = grade("arterial", 0);
    const classes = [90, 600, 2600, 20000].map((souls) => classAt(road, bornForPopulation(souls)));
    expect(classes).toEqual(["trail", "lane", "street", "avenue"]);
  });

  it("has a great road far out already a lane long before the town arrives, and the bridge with it", () => {
    for (const kind of ["arterial", "bridge"] as const) {
      // Never reached: the trail is there from the founding and nothing else comes.
      expect(grade(kind, 9).since.map((d) => d[0])).toEqual([0, NEVER, NEVER, NEVER]);
      // Reached at 1: the country lane (0.55) comes before the town's own (0.96).
      expect(grade(kind, 1).since[1][0]).toBeCloseTo(0.55, 9);
    }
  });

  it.each([
    // reached, dates of trail, lane, street, avenue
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
    expect(grade("spur", 0.95, 900).since.map((d) => d[0])).toEqual([0.95, NEVER, NEVER, NEVER]);
    expect(grade("street", 9).since.map((d) => d[0])).toEqual([NEVER, NEVER, NEVER, NEVER]);
  });

  it("keeps an outskirts street a track that becomes a lane, whatever the era", () => {
    const dates = grade("street", 0.8, 900).since.map((d) => d[0]);
    expect(dates[0]).toBe(0.8);
    expect(dates[1]).toBeCloseTo(0.92, 9);
    expect(dates.slice(2)).toEqual([NEVER, NEVER]);
  });

  it("keeps the dates of a locked road", () => {
    const since: Road["since"] = [[0.3], [0.4], [0.5], [NEVER]];
    const road: RawRoad = { id: "r", way: "w", kind: "arterial", points: [[0, 0]], raw: [0], stem: null, since };
    expect(gradeRoads({ roads: [road], toBorn, frame })[0].since).toEqual(since);
  });
});
