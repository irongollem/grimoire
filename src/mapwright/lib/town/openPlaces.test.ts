import { describe, expect, it } from "vitest";
import { clearOfRuns, makeOpenPlaces, openIndex } from "@/mapwright/lib/town/openPlaces";
import type { Point } from "@/mapwright/public/types";

const bounds = { x0: -2500, y0: -2500, x1: 2500, y1: 2500 };
const raw = (x: number, y: number) => Math.sqrt(x * x + y * y) / 1000;
const make = (over: Partial<Parameters<typeof makeOpenPlaces>[0]> = {}) =>
  makeOpenPlaces({ seed: 7, bounds, raw, canBuild: () => true, landmarks: [], ...over });

describe("open places", () => {
  const places = make();

  it("lie between the old core and the last of the mass, on ground that can be built on", () => {
    // Bug: a garden on the market place, far out in the fields, or in the lake.
    expect(places.length).toBeGreaterThan(5);
    for (const p of places) {
      expect(raw(p.x, p.y)).toBeGreaterThanOrEqual(0.3);
      expect(raw(p.x, p.y)).toBeLessThanOrEqual(1.24);
      expect(p.square.stages[0].born).toBe(raw(p.x, p.y));
    }
    expect(make({ canBuild: () => false })).toEqual([]);
  });

  it("keep their ring inside their radius", () => {
    // Bug: a place larger than what streets and walls were told to keep off.
    for (const p of places) {
      expect(p.radius).toBeGreaterThanOrEqual(14);
      expect(p.radius).toBeLessThanOrEqual(28);
      for (const [x, y] of p.square.stages[0].ring) {
        expect(Math.sqrt((x - p.x) ** 2 + (y - p.y) ** 2)).toBeLessThanOrEqual(p.radius + 1e-9);
      }
    }
  });

  it("keep 30 m off a landmark", () => {
    // Bug: a market laid over a temple.
    const [first] = places;
    const at: Point = [first.x + first.radius + 20 + 25, first.y];
    const left = make({ landmarks: [{ at, radius: 20 }] });
    expect(left.map((p) => p.square.id)).not.toContain(first.square.id);
    expect(left).toHaveLength(places.length - 1);
  });

  it("can be cleared of a wall's line", () => {
    // Bug: a wall through a churchyard.
    const [first] = places;
    const run: Point[] = [[first.x - 100, first.y + first.radius], [first.x + 100, first.y + first.radius]];
    const left = clearOfRuns(places, [run], 5);
    expect(left).not.toContain(first);
    expect(left.length).toBeGreaterThan(0);
  });

  it("are found from any point inside them, across the index's buckets", () => {
    // Bug: a place filed only in the bucket of its centre.
    const open = openIndex(places);
    for (const p of places) {
      for (const [x, y] of p.square.stages[0].ring) {
        expect(open(p.x + (x - p.x) * 0.95, p.y + (y - p.y) * 0.95)).toBe(p);
      }
      expect(open(p.x + p.radius + 1, p.y)).toBeNull();
    }
  });
});
