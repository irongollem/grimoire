/*
 * Where a drawn road meets water (#1456, drawnRoads.ts).
 *
 * Bugs these fail on: a drawn road runs on into the water, or keeps going on the far bank after it; a road cut short
 * or dropped is not said.
 */

import { describe, expect, it, vi } from "vitest";
import { at, channel, groundOf, recipeOf, roadsOf, townOf } from "@/mapwright/lib/town/drawnTestKit";
import type { DrawnBridge, Point } from "@/mapwright/public/types";

vi.setConfig({ testTimeout: 60_000 });

const SEED = 7;

const LANE = (): Point[] => at(SEED, [-300, -120], [300, -120]);

/** Water 24 m across at the centre's longitude, which a road along y = -120 crosses at right angles. */
const WATER = () => channel(SEED, 0, -220, -20);

const road = () => ({ id: "a", class: "lane" as const, points: LANE() });

const bridge = (from: Point, to: Point, id = "b"): DrawnBridge => ({ id, from, to });

const town = (bridges: DrawnBridge[] = [], water = WATER()) => townOf(recipeOf(SEED, [water], { roads: [road()], bridges }));

const centreX = () => at(SEED, [0, 0])[0][0];

describe("a drawn road meets water", () => {
  it("the water is where the test says it is", () => {
    const g = groundOf(recipeOf(SEED, [WATER()]));
    const [cx, cy] = at(SEED, [0, -120])[0];
    expect(g.waterGap(cx, cy)).toBeLessThanOrEqual(0);
    expect(g.waterGap(cx - 40, cy)).toBeGreaterThan(5);
    expect(g.waterGap(cx + 40, cy)).toBeGreaterThan(5);
  });

  it("stops at the near bank, and what lay beyond the water is dropped", () => {
    const model = town();
    const roads = roadsOf(model, "a");
    expect(roads).toHaveLength(1);
    const ground = groundOf(recipeOf(SEED, [WATER()]));
    const xs = roads[0].points.map((p) => p[0]);
    // The first point is the far west end, the road ends at the bank and not a metre into the water.
    expect(xs[0]).toBeLessThan(centreX() - 250);
    expect(Math.max(...xs)).toBeLessThan(centreX());
    expect(Math.max(...xs)).toBeGreaterThan(centreX() - 25);
    for (const [x, y] of roads[0].points) expect(ground.waterGap(x, y)).toBeGreaterThan(0);
  });
});

describe("a drawn road wholly on water", () => {
  it("is dropped, and a note says so", () => {
    const lake = channel(SEED, 0, -220, -20, 200);
    const model = townOf(recipeOf(SEED, [lake], { roads: [{ id: "w", class: "lane", points: at(SEED, [-40, -120], [40, -120]) }] }));
    expect(roadsOf(model, "w")).toEqual([]);
    expect(model.notes).toContainEqual({ kind: "road-dropped", ref: "drawn-road-w" });
  });
});

describe("a bridge decides where the crossing is", () => {
  // The repro of the report: water 60 m across the road's line, a river drawn as one round stroke. Ends of the bridge sit
  // 16 to 50 m back from the water, past the 25 m a bridge once had to be from where the road came to water.
  const wide = () => ({ id: "wide", kind: "water" as const, radius: 60, paths: [at(SEED, [0, -130], [4, -127])] });
  const avenue = () => ({ id: "a", class: "avenue" as const, points: at(SEED, [-500, -130], [500, -130]) });
  const wideTown = (h: number) =>
    townOf(recipeOf(SEED, [wide()], { roads: [avenue()], bridges: [{ id: "b", from: at(SEED, [-h, -130])[0], to: at(SEED, [h, -130])[0] }] }));

  it.each([76, 110])("a bridge with its ends %i m out carries the road: the far bank is laid, and nothing is said", (h) => {
    const model = wideTown(h);
    const roads = roadsOf(model, "a");
    expect(roads).toHaveLength(2);
    const [west, east] = roads;
    expect(west.points[0][0]).toBeCloseTo(centreX() - 500, 0);
    expect(east.points[east.points.length - 1][0]).toBeCloseTo(centreX() + 500, 0);
    expect(west.points[west.points.length - 1][0]).toBeCloseTo(centreX() - h, 0);
    expect(east.points[0][0]).toBeCloseTo(centreX() + h, 0);
    expect(model.notes.filter((n) => n.ref.includes("a") && n.kind === "road-dropped")).toEqual([]);
  });

  it("a bridge that lies off the road's line does not carry it, and the lost far bank is said, not silent", () => {
    const off = { id: "b", from: at(SEED, [-90, -230])[0], to: at(SEED, [90, -230])[0] };
    const model = townOf(recipeOf(SEED, [wide()], { roads: [avenue()], bridges: [off] }));
    expect(roadsOf(model, "a")).toHaveLength(1);
    expect(model.notes).toContainEqual({ kind: "road-clipped", ref: "drawn-road-a" });
  });
});

describe("a road cut by water says so", () => {
  it("a road that is part wet and part dry keeps its dry half and a note names the road", () => {
    const model = town();
    expect(roadsOf(model, "a")).toHaveLength(1);
    expect(model.notes).toContainEqual({ kind: "road-clipped", ref: "drawn-road-a" });
  });

  it("a bridged crossing loses nothing, so says nothing", () => {
    const model = town([bridge(at(SEED, [-30, -120])[0], at(SEED, [30, -120])[0])]);
    expect(model.notes.filter((n) => n.ref === "drawn-road-a")).toEqual([]);
  });
});
