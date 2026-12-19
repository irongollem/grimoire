/*
 * The DM's drawn bridges (#1456, drawnRoads.ts).
 *
 * Bugs these fail on: a drawn bridge is not laid, or does not carry the road across; any bridge anywhere counts as
 * carrying the road; an end in the water is laid there, or is dropped without a word.
 */

import { describe, expect, it, vi } from "vitest";
import { at, channel, distanceToLine, groundOf, recipeOf, roadsOf, townOf } from "@/mapwright/lib/town/drawnTestKit";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { townAt } from "@/mapwright/lib/town/view";
import type { DrawnBridge, Point } from "@/mapwright/public/types";

vi.setConfig({ testTimeout: 60_000 });

const SEED = 7;

const LANE = (): Point[] => at(SEED, [-300, -120], [300, -120]);

/** Water 24 m across at the centre's longitude, which a road along y = -120 crosses at right angles. */
const WATER = () => channel(SEED, 0, -220, -20);

const road = () => ({ id: "a", class: "lane" as const, points: LANE() });

const bridge = (from: Point, to: Point, id = "b"): DrawnBridge => ({ id, from, to });

const town = (bridges: DrawnBridge[] = [], water = WATER()) => townOf(recipeOf(SEED, [water], { roads: [road()], bridges }));

const bridgeRoad = (model: ReturnType<typeof town>, id = "b") => model.roads.find((r) => r.id === `drawn-bridge-${id}`);

const centreX = () => at(SEED, [0, 0])[0][0];

describe("a drawn bridge", () => {
  const ends = (): [Point, Point] => [at(SEED, [-30, -120])[0], at(SEED, [30, -120])[0]];

  it("is a road of kind bridge between its ends, and a bridge from the founding", () => {
    const [a, b] = ends();
    const model = town([bridge(a, b)]);
    const laid = bridgeRoad(model);
    expect(laid?.kind).toBe("bridge");
    // Straight from end to end: a street that joins it may have given it a vertex between, never moved it.
    expect(laid?.points[0]).toEqual(a);
    expect(laid?.points[laid.points.length - 1]).toEqual(b);
    for (const p of laid?.points ?? []) expect(distanceToLine([a, b], p)).toBeLessThan(0.05);
    expect(model.bridges.filter((x) => x.road === laid?.id)).toHaveLength(1);
    const seen = townAt(model, bornForPopulation(90)).bridges.filter((x) => x.road === laid?.id);
    expect(seen.map((x) => x.stages.map((s) => s.kind))).toEqual([["bridge"]]);
  });

  it("is open to the town's own streets: one of them joins it", () => {
    // Bug: a bridge the streets cannot see, so none ever ends on it. Which street reaches it is the town's layout (a
    // reserve beside the plaza stops the streets that met it at y = -120), so it is thrown 30 m south of the road, where
    // a street does end on it.
    const [a, b] = [at(SEED, [-30, -90])[0], at(SEED, [30, -90])[0]];
    const model = town([bridge(a, b)]);
    const laid = bridgeRoad(model);
    const joined = model.roads.filter(
      (r) => !r.id.startsWith("drawn-") && [r.points[0], r.points[r.points.length - 1]].some((p) => distanceToLine(laid?.points ?? [], p) < 0.6),
    );
    expect(joined.length).toBeGreaterThanOrEqual(1);
  });

  it("carries the drawn road across: it goes on, on the far bank, from the bridge's end", () => {
    const [a, b] = ends();
    const roads = roadsOf(town([bridge(a, b)]), "a");
    expect(roads).toHaveLength(2);
    const [west, east] = roads;
    expect(west.points[west.points.length - 1]).toEqual(a);
    expect(east.points[0]).toEqual(b);
    expect(east.points[east.points.length - 1][0]).toBeGreaterThan(centreX() + 250);
  });

  it("carries it when drawn from the other bank, ends in the other order", () => {
    const [a, b] = ends();
    expect(roadsOf(town([bridge(b, a)]), "a")).toHaveLength(2);
  });

  it("does not carry a road to which it is too far: the road still stops at the bank", () => {
    // Ends 60 m up the bank from where the road runs, past the 25 m it may be away.
    const far = bridge(at(SEED, [-30, -190])[0], at(SEED, [30, -190])[0]);
    const model = town([far]);
    expect(roadsOf(model, "a")).toHaveLength(1);
    expect(bridgeRoad(model)).toBeDefined();
  });

  it("an end in the water is moved to the bank near it", () => {
    const [, b] = ends();
    const wetEnd = at(SEED, [-4, -120])[0];
    const laid = bridgeRoad(town([bridge(wetEnd, b)]));
    const ground = groundOf(recipeOf(SEED, [WATER()]));
    if (!laid) throw new Error("the bridge was dropped");
    const [x, y] = laid.points[0];
    expect(ground.waterGap(x, y)).toBeGreaterThan(0);
    expect(Math.hypot(x - wetEnd[0], y - wetEnd[1])).toBeLessThanOrEqual(40);
  });

  it("an end in the middle of a lake no bank is near is dropped, and a note says so", () => {
    const lake = channel(SEED, 0, -220, -20, 200);
    const [, b] = ends();
    const model = town([bridge(at(SEED, [0, -120])[0], at(SEED, [150, -120])[0])], lake);
    expect(model.roads.some((r) => r.id.startsWith("drawn-bridge-"))).toBe(false);
    expect(model.notes).toContainEqual({ kind: "bridge-dropped", ref: "b" });
    expect(b).toBeDefined();
  });
});
