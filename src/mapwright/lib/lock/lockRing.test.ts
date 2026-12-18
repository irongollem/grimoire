import { describe, expect, it, vi } from "vitest";
import { isEmptyLock, lockAt, ringFrom, ringsOverlap } from "@/mapwright/lib/lock/lockRing";
import { lockRing } from "@/mapwright/lib/town/locks";
import { townOnGround } from "@/mapwright/lib/town/generate";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { testGround } from "@/mapwright/lib/town/testGround";
import { isLock } from "@/mapwright/public/lockShape";
import type { TownLock, TownModel, TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const square = (x: number, y: number, side: number): Point[] => [
  [x, y],
  [x + side, y],
  [x + side, y + side],
  [x, y + side],
];

describe("ringFrom", () => {
  it("keeps a drawn ring's shape with few corners", () => {
    // Bug: every pointer sample stored, or the ring cut down to nothing.
    const drawn: Point[] = Array.from({ length: 400 }, (_, i) => {
      const a = (i / 400) * Math.PI * 2;
      return [100 * Math.cos(a), 100 * Math.sin(a)];
    });
    const ring = ringFrom(drawn)!;
    expect(ring.length).toBeGreaterThan(6);
    expect(ring.length).toBeLessThan(60);
  });

  it("cuts a scribbled ring down to what a lock stores", () => {
    // Bug: a jagged ring kept with a thousand corners, which the parser then drops the lock for.
    const drawn: Point[] = Array.from({ length: 2000 }, (_, i) => {
      const a = (i / 2000) * Math.PI * 2;
      const r = i % 2 ? 1000 : 1012;
      return [r * Math.cos(a), r * Math.sin(a)];
    });
    const ring = ringFrom(drawn)!;
    expect(ring.length).toBeGreaterThan(6);
    expect(ring.length).toBeLessThanOrEqual(200);
  });

  it("refuses a slip of the finger and a straight line", () => {
    // Bug: a tap or a swipe leaving a lock that holds nothing and cannot be seen.
    expect(ringFrom(square(0, 0, 10))).toBeNull();
    expect(
      ringFrom([
        [0, 0],
        [200, 0],
        [400, 0],
      ]),
    ).toBeNull();
  });
});

describe("ringsOverlap", () => {
  it("sees a corner inside, a ring inside a ring and two bars crossing", () => {
    // Bug: two locks on one spot, each laying its own copy of the houses there.
    expect(ringsOverlap(square(0, 0, 100), square(50, 50, 100))).toBe(true);
    expect(ringsOverlap(square(0, 0, 100), square(40, 40, 10))).toBe(true);
    const flat: Point[] = [
      [0, 40],
      [100, 40],
      [100, 60],
      [0, 60],
    ];
    const tall: Point[] = [
      [40, 0],
      [60, 0],
      [60, 100],
      [40, 100],
    ];
    expect(ringsOverlap(flat, tall)).toBe(true);
    expect(ringsOverlap(square(0, 0, 100), square(150, 0, 100))).toBe(false);
  });
});

describe("lockAt", () => {
  const lock = (id: string, ring: Point[]) => ({ id, ring }) as TownLock;
  const locks = [lock("a", square(0, 0, 100)), lock("b", square(200, 0, 100))];

  it("finds the lock under a point or just outside its edge, and none on bare ground", () => {
    expect(lockAt(locks, 50, 50, 5)?.id).toBe("a");
    expect(lockAt(locks, 303, 50, 5)?.id).toBe("b");
    expect(lockAt(locks, 150, 50, 5)).toBeNull();
  });
});

const recipe = (over: Partial<TownRecipe> = {}): TownRecipe => ({
  seed: 7,
  strokes: [],
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
  ...over,
});

// A whole town takes seconds to generate.
vi.setConfig({ testTimeout: 120_000 });

const flat = testGround({ river: { y: 60, halfWidth: 12 } });
const onFlat = (over: Partial<TownRecipe> = {}) => townOnGround(recipe(over), flat);

const within = (ring: Point[], model: TownModel) =>
  model.buildings
    .filter((b) => pointInRing(ring, ...ringCentroid(b.parts[0].ring)))
    .map((b) => JSON.stringify([b.id, b.parts.map((p) => p.ring)]))
    .sort();

/** A lopsided ring over the town, cutting across streets and lots as a finger would. */
const drawn = (model: TownModel): Point[] => {
  const [x, y] = model.centre;
  return [
    [x - 130, y - 150],
    [x + 20, y - 170],
    [x + 90, y - 90],
    [x - 10, y - 40],
    [x - 120, y - 60],
  ];
};

describe("lockRing", () => {
  it("holds the houses of a ring drawn across streets through another seed and other sliders", () => {
    // Bug: a lock that holds only whole blocks, or one the recipe parser would drop.
    const model = onFlat();
    const ring = drawn(model);
    const held = within(ring, model);
    expect(held.length).toBeGreaterThan(5);
    const lock = lockRing(model, "l1", ring);
    expect(isLock(lock)).toBe(true);
    expect(isEmptyLock(lock)).toBe(false);
    const other = { seed: 9, sprawl: 0.9, greenery: 0.1, order: 1 } as const;
    expect(within(ring, onFlat(other))).not.toEqual(held);
    expect(within(ring, onFlat({ ...other, locks: [lock] }))).toEqual(held);
  });

  it("knows a ring over bare ground holds nothing", () => {
    // Bug: a lock kept, and shown, that holds no street, house or tree.
    const lock = lockRing(onFlat(), "l1", square(2300, 2300, 30));
    expect(isEmptyLock(lock)).toBe(true);
  });
});
