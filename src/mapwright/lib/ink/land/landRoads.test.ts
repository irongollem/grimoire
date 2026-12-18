import { describe, expect, it } from "vitest";
import { countOf, idsOf, laid, spied } from "@/mapwright/lib/ink/land/landDrawKit";
import { bridgesOf, drawRoads, drawRuns, roadRuns, type RoadRun } from "@/mapwright/lib/ink/land/landRoads";
import { testLand } from "@/mapwright/lib/ink/land/landSceneKit";
import { landAt } from "@/mapwright/lib/land/eras";
import { RIVER_FLOW } from "@/mapwright/lib/land/rivers";
import type { LandModel, LandRoad, LandRiver } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

const model = testLand();
const ROAD_IDS = ["track", "road", "highway"];
const roadCalls = (ids: string[]) => ids.filter((id) => ROAD_IDS.includes(id));

const road = (cls: 0 | 1 | 2, since: number[], points: Point[]): LandRoad => ({ id: "r", points, cls, born: 0.1, since, from: "a", to: "b" });

/** A model with only `roads`, so a drawing says what those roads draw. */
const only = (roads: LandRoad[]): LandModel => ({ ...model, roads });

const stream = (brook: boolean): LandRiver => ({ id: "w", points: [[0, -5000], [0, 5000]], flow: [RIVER_FLOW * 4, RIVER_FLOW * 4], brook, sea: true });

describe("a road cut into the runs of one class", () => {
  it("is a track until its vertex has reached the class, and meets itself at the junction", () => {
    // Bug: a run boundary one vertex off, which leaves a gap in the road or draws a class over the wrong stretch.
    const points: Point[] = [[0, 0], [1000, 0], [2000, 0], [3000, 0], [4000, 0], [5000, 0]];
    const r = road(2, [0.9, 0.8, 0.7, 0.6, 0.5, 0.4], points);
    const runs = roadRuns({ road: r, classes: r.points.map((_, v) => (0.65 >= r.since[v] ? 2 : 0)) });
    expect(runs.map((run) => run.cls)).toEqual([0, 2]);
    expect(runs[0].points).toEqual(points.slice(0, 3));
    expect(runs[1].points).toEqual(points.slice(2));
  });

  it("is one run when the whole road has one class", () => {
    // Bug: a run per vertex, so every segment of a road is its own stroke.
    const points: Point[] = [[0, 0], [1000, 0], [2000, 0], [3000, 0]];
    const runs = roadRuns({ road: road(1, [0, 0, 0, 0], points), classes: [1, 1, 1, 1] });
    expect(runs).toHaveLength(1);
    expect(runs[0].points).toHaveLength(4);
  });
});

describe("the roads of a land at a year", () => {
  it("are not drawn before they are born, and are drawn from the year they are", () => {
    // Bug: roads drawn from the fullest land at every year, so a young land has all its roads.
    const first = Math.min(...model.roads.map((r) => r.born));
    const before = spied({ growth: first - 0.001 });
    laid((sink) => drawRoads(before.draw, sink));
    expect(roadCalls(idsOf(before.pen))).toHaveLength(0);
    const after = spied({ growth: first + 0.001 });
    laid((sink) => drawRoads(after.draw, sink));
    expect(roadCalls(idsOf(after.pen)).length).toBeGreaterThan(0);
  });

  it("climb from a track to their class along their length, with no pop", () => {
    // Bug: a road that is its final class the day it is born, or that changes class all at once.
    const grown = model.roads.find((r) => r.cls >= 1 && Math.max(...r.since) - Math.min(...r.since) > 0.01) as LandRoad;
    expect(grown).toBeDefined();
    const alone = only([grown]);
    const kinds = (growth: number) => {
      const { draw, pen } = spied({ model: alone, growth });
      laid((sink) => drawRoads(draw, sink));
      return new Set(roadCalls(idsOf(pen)));
    };
    const lo = Math.min(...grown.since);
    const hi = Math.max(...grown.since);
    expect([...kinds(Math.max(grown.born, lo - 0.01))]).toEqual(["track"]);
    const middle = kinds((lo + hi) / 2);
    expect(middle.has("track")).toBe(true);
    expect(middle.size).toBeGreaterThan(1);
    expect(kinds(hi + 0.01).has("track")).toBe(false);
  });

  it("end at a place that exists by then", () => {
    // Bug: a road drawn to a place not yet founded, which leads nowhere.
    for (const growth of [0.2, 0.4, 0.6, 0.8, 1]) {
      const era = landAt(model, growth);
      const ids = new Set(era.settlements.map((s) => s.id));
      for (const { road: r } of era.roads) {
        expect(ids.has(r.from)).toBe(true);
        expect(ids.has(r.to)).toBe(true);
      }
    }
  });

  it("draw a highway as two lines and a road as one", () => {
    // Bug: a highway the same as a road, so the classes cannot be told apart on the sheet.
    const points: Point[] = [[0, 0], [20_000, 5000], [40_000, 0], [60_000, -5000]];
    const calls = (cls: 0 | 1 | 2) => {
      const { draw, pen } = spied();
      laid((sink) => drawRuns(draw, sink, [{ cls, points }]));
      return pen.calls.filter((c) => c.stroke.id !== "bridge").length;
    };
    expect(calls(1)).toBe(1);
    expect(calls(2)).toBe(2);
    // Two real lines, side by side: each follows the road and neither is the other.
    const { draw, pen } = spied();
    laid((sink) => drawRuns(draw, sink, [{ cls: 2, points }]));
    const [a, b] = pen.calls.filter((c) => c.stroke.id === "highway");
    expect(a?.pts.length).toBeGreaterThanOrEqual(6);
    expect(b?.pts.length).toBe(a?.pts.length);
    expect(a?.pts).not.toEqual(b?.pts);
  });

  it("draw nothing at no ink", () => {
    // Bug: a fade of 0 that still lays ink (a thing that comes in with the zoom, present before it has).
    const { draw, pen } = spied();
    const runs: RoadRun[] = [{ cls: 2, points: [[0, 0], [30_000, 0]] }];
    laid((sink) => drawRuns(draw, sink, runs, 0));
    expect(pen.calls).toHaveLength(0);
  });
});

describe("a road over a river", () => {
  const across: Point[] = [[-4000, 0], [4000, 0]];

  it("finds where it crosses a river, and not a river it does not cross", () => {
    // Bug: a bridge searched for in the wrong cell, or a crossing found for a river that lies beside the road.
    const crossed = bridgesOf({ ...model, rivers: [stream(false)] }, across);
    expect(crossed).toHaveLength(1);
    expect(crossed[0].x).toBeCloseTo(0, 5);
    expect(crossed[0].y).toBeCloseTo(0, 5);
    expect(bridgesOf({ ...model, rivers: [stream(false)] }, [[2000, -4000], [2000, 4000]])).toHaveLength(0);
  });

  it("marks no bridge over a brook", () => {
    // Bug: a ladder of ticks over every trickle the zoom shows.
    expect(bridgesOf({ ...model, rivers: [stream(true)] }, across)).toHaveLength(0);
  });

  it("is drawn as two ticks across the water for a road, and none for a track", () => {
    // Bug: a bridge drawn on a track, or none at all on a road.
    const withRiver = { model: { ...model, rivers: [stream(false)] } };
    const ticks = (cls: 0 | 1) => {
      const { draw, pen } = spied(withRiver);
      laid((sink) => drawRuns(draw, sink, [{ cls, points: across }]));
      return countOf(pen, "bridge");
    };
    expect(ticks(1)).toBe(2);
    expect(ticks(0)).toBe(0);
  });
});
