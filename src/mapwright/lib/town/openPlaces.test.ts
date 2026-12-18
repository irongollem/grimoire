import { describe, expect, it } from "vitest";
import { amongHouses, clearOfRuns, makeOpenPlaces, openIndex } from "@/mapwright/lib/town/openPlaces";
import { MAX_BORN } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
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

describe("the shape of an open place", () => {
  const places = makeOpenPlaces({ seed: 7, bounds, raw, canBuild: () => true, landmarks: [] });

  it("is no regular figure: its own number of corners, and not all at one distance", () => {
    // Bug: every green and market an eight-sided disc of near equal radius, read on the sheet as a stamp.
    const counts = new Set(places.map((p) => p.square.stages[0].ring.length));
    expect(counts.size).toBeGreaterThanOrEqual(3);
    for (const n of counts) {
      expect(n).toBeGreaterThanOrEqual(6);
      expect(n).toBeLessThanOrEqual(9);
    }
    const lopsided = places.filter((p) => {
      const rs = p.square.stages[0].ring.map(([x, y]) => Math.hypot(x - p.x, y - p.y));
      return Math.max(...rs) / Math.min(...rs) > 1.25;
    });
    expect(lopsided.length).toBeGreaterThan(places.length * 0.6);
  });

  it("is a ring that goes once round its middle, never folded over", () => {
    // Bug: corners turned so far off their place that the ring crosses itself and the fill shows a bow tie.
    for (const p of places) {
      const ring = p.square.stages[0].ring;
      let turned = 0;
      ring.forEach(([x, y], k) => {
        const [nx, ny] = ring[(k + 1) % ring.length];
        const step = Math.atan2((x - p.x) * (ny - p.y) - (y - p.y) * (nx - p.x), (x - p.x) * (nx - p.x) + (y - p.y) * (ny - p.y));
        expect(step).toBeGreaterThan(0);
        turned += step;
      });
      expect(turned).toBeCloseTo(2 * Math.PI, 6);
    }
  });
});

describe("open places among houses", () => {
  const [place] = makeOpenPlaces({ seed: 7, bounds, raw, canBuild: () => true, landmarks: [] });
  const square = { ...place.square, stages: [{ ...place.square.stages[0], born: 0.4 }] };
  const rim = Math.max(...square.stages[0].ring.map(([x, y]) => Math.hypot(x - place.x, y - place.y)));
  /** A house `out` past the rim, in the middle of the `k`th of eight directions. */
  const house = (k: number, born: number, out = 20) => {
    const [c, s] = direction(((k + 0.5) / 8) * 2 * Math.PI);
    return { at: [place.x + c * (rim + out), place.y + s * (rim + out)] as Point, born };
  };
  const round = (count: number, born = 0.5) => Array.from({ length: count }, (_, k) => house(k, born));

  it("stay when houses stand in five directions, from the time the fifth does", () => {
    // Bug: the filter dropping every place, or dating it by the first house rather than the fifth direction.
    const dates = [0.9, 0.5, 0.6, 0.7, 0.8, 0.55, 1.1, 1.2];
    const [kept] = amongHouses([square], dates.map((born, k) => house(k, born)));
    // Sorted dates: 0.5, 0.55, 0.6, 0.7, 0.8: the fifth direction is up at 0.8.
    expect(kept.stages[0].born).toBe(0.8);
    expect(amongHouses([square], round(8, 0.5))[0].stages[0].born).toBe(0.5);
    // A place never shows before its own date.
    expect(amongHouses([square], round(8, 0.1))[0].stages[0].born).toBe(0.4);
  });

  it("go when houses stand on one side only, as on the edge of a town beside a field", () => {
    // Bug: a green in an open field with a few houses on one side, drawn as a bare disc.
    expect(amongHouses([square], round(4))).toEqual([]);
    expect(amongHouses([square], round(5))).toHaveLength(1);
  });

  it("ignore houses farther than the reach, and put a place the town never fills past the last stop", () => {
    // Bug: a house two blocks away counted as round the place; or a place born after the slider's end kept.
    expect(amongHouses([square], Array.from({ length: 8 }, (_, k) => house(k, 0.5, 90)))).toEqual([]);
    expect(amongHouses([square], round(8, MAX_BORN + 0.1))).toEqual([]);
    expect(amongHouses([square], [])).toEqual([]);
  });
});
