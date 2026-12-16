import { describe, expect, it } from "vitest";
import { claimLandmarks } from "@/mapwright/lib/town/landmarks";
import { tune } from "@/mapwright/lib/town/params";
import { makeFrame } from "@/mapwright/lib/town/site";
import type { Claims, Ground } from "@/mapwright/lib/town/stageTypes";
import { testGround } from "@/mapwright/lib/town/testGround";
import type { LandmarkKind, TownPinKind, TownRecipe } from "@/mapwright/public/town";

const SEEDS = [1, 7, 42, 99, 1456, 2024, 31337, 90001];
const RIVER = { y: 0, halfWidth: 10 };

function recipe(over: Partial<TownRecipe> = {}): TownRecipe {
  return {
    seed: 1456,
    strokes: [],
    pins: [],
    population: 1000,
    order: null,
    sprawl: 0.5,
    fortification: 0,
    greenery: 0.5,
    locks: [],
    ...over,
  };
}

function claimsOn(ground: Ground, over: Partial<TownRecipe> = {}) {
  const made = recipe(over);
  const frame = makeFrame({ recipe: made, ground, tuning: tune(made) });
  return { frame, ...claimLandmarks({ recipe: made, ground, frame }) };
}

const pin = (id: string, kind: TownPinKind, x: number, y: number) => ({ id, kind, x, y });
const apart = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const of = (claims: Claims, kind: LandmarkKind) => claims.landmarks.filter((l) => l.kind === kind);

function overlaps(claims: Claims) {
  return claims.reserves.flatMap((a, i) =>
    claims.reserves
      .slice(i + 1)
      .filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r)
      .map((b) => [a, b]),
  );
}

describe("pinned landmarks", () => {
  it("stand exactly at every pin of their kind, in place of the generated one", () => {
    // Bug: only the first pin of a kind honoured, a pin nudged to fit, or the seed's temple built as well.
    for (const seed of SEEDS) {
      const claims = claimsOn(testGround(), {
        seed,
        pins: [pin("a", "temple", 12.3, -45.6), pin("b", "temple", 14, -44)],
      });
      expect(of(claims, "temple").map((l) => [l.pin, l.at])).toEqual([
        ["a", [12.3, -45.6]],
        ["b", [14, -44]],
      ]);
    }
  });

  it("are kept in water, with a note", () => {
    // Bug: a wet pin dropped, moved, or kept silently.
    const claims = claimsOn(testGround({ river: RIVER }), { pins: [pin("wet", "keep", 200, 0)] });
    expect(of(claims, "keep").map((l) => l.at)).toEqual([[200, 0]]);
    expect(claims.notes).toEqual([{ kind: "pin-in-water", ref: "wet" }]);
  });

  it("keep generated landmarks off their ground", () => {
    // Bug: the seed building a temple or a keep on top of what the DM placed.
    const ground = testGround({ river: RIVER });
    for (const seed of SEEDS) {
      const free = claimsOn(ground, { seed });
      const pins = free.landmarks.map((l, i) => pin(`p${i}`, "place", l.at[0], l.at[1]));
      const taken = claimsOn(ground, { seed, pins });
      const placed = taken.reserves.slice(0, pins.length);
      for (const l of taken.landmarks) {
        for (const r of placed) expect(apart(l.at, [r.x, r.y])).toBeGreaterThanOrEqual(l.radius + 12);
      }
    }
  });

  it("move nothing that was not in the way", () => {
    // Bug: a draw from a running sequence, so one pin reshuffles the town.
    const ground = testGround({ river: RIVER });
    const free = claimsOn(ground);
    const pinned = claimsOn(ground, { pins: [pin("far", "place", 900, 900)] });
    expect(pinned.landmarks).toEqual(free.landmarks);
  });
});

describe("generated landmarks", () => {
  it("do not move when fortification, sprawl or greenery do", () => {
    // Bug: a slider read by the stage that decides where the old town's buildings are.
    const ground = testGround({ river: RIVER });
    for (const seed of SEEDS) {
      const base = claimsOn(ground, { seed }).landmarks;
      expect(claimsOn(ground, { seed, fortification: 1 }).landmarks).toEqual(base);
      expect(claimsOn(ground, { seed, sprawl: 1 }).landmarks).toEqual(base);
      expect(claimsOn(ground, { seed, sprawl: 0, greenery: 1 }).landmarks).toEqual(base);
    }
  });

  it("never claim the same ground twice", () => {
    // Bug: a candidate taken without asking what is already there.
    for (const seed of SEEDS) {
      expect(overlaps(claimsOn(testGround(), { seed }))).toEqual([]);
      expect(overlaps(claimsOn(testGround({ river: RIVER }), { seed }))).toEqual([]);
    }
  });

  it("put the temple 78 m out, away from the river", () => {
    // Bug: the bearing taken from east, or toward the water.
    for (const seed of SEEDS) {
      const claims = claimsOn(testGround({ river: RIVER }), { seed });
      const [temple] = of(claims, "temple");
      const [cx, cy] = claims.frame.centre;
      expect(apart(temple.at, claims.frame.centre)).toBeCloseTo(78, 6);
      const toward = (temple.at[0] - cx) * claims.frame.nrm[0] + (temple.at[1] - cy) * claims.frame.nrm[1];
      expect(toward / 78).toBeGreaterThanOrEqual(Math.cos(0.6) - 1e-9);
    }
  });

  it("put the keep on the highest dry ground of the ring, well back from the water", () => {
    // Bug: the first candidate taken whatever its height, or a keep at the water's edge.
    for (const seed of SEEDS) {
      // Highest to the west, so the first candidate (due east) is the worst.
      const ground = testGround({ river: RIVER, heightAt: (x) => 0 - x });
      const claims = claimsOn(ground, { seed, pins: [pin("m", "market", 0, -95)] });
      const [keep] = of(claims, "keep");
      expect(keep.at[0]).toBeLessThan(-150);
      expect(ground.waterGap(...keep.at)).toBeGreaterThanOrEqual(70);
      expect(apart(keep.at, of(claims, "temple")[0].at)).toBeGreaterThanOrEqual(110);
    }
  });

  it("keep the keep on the town's bank, however high the far one is", () => {
    // Bug: the keep cut off from its town by the river.
    for (const seed of SEEDS) {
      const ground = testGround({ river: RIVER, heightAt: (_x, y) => y });
      const claims = claimsOn(ground, { seed, pins: [pin("m", "market", 0, -95)] });
      expect(ground.side(...of(claims, "keep")[0].at)).toBe(claims.frame.side);
    }
  });

  it("keep the keep 110 m from a temple pinned on the best ground", () => {
    // Bug: the two reserves merely touching, keep wall against church.
    for (const seed of SEEDS) {
      const ground = testGround({ heightAt: (x, y) => 0 - Math.hypot(x - 230, y) });
      const claims = claimsOn(ground, { seed, pins: [pin("m", "market", 0, 0), pin("t", "temple", 230, 0)] });
      expect(apart(of(claims, "keep")[0].at, [230, 0])).toBeGreaterThanOrEqual(110);
    }
  });

  it("keep the keep 80 m inside the sheet", () => {
    // Bug: a motte hanging off the edge of the map.
    const ground: Ground = { ...testGround(), bounds: { x0: -300, y0: -300, x1: 300, y1: 300 } };
    for (const seed of SEEDS) {
      const [keep] = of(claimsOn(ground, { seed }), "keep");
      expect(Math.max(Math.abs(keep.at[0]), Math.abs(keep.at[1]))).toBeLessThanOrEqual(220);
    }
  });

  it("put the well on dry ground of the town's bank, off the market", () => {
    // Bug: a well across the river, in the mud of the bank, or in the middle of the stalls.
    const ground = testGround({ river: RIVER });
    for (let seed = 1; seed <= 60; seed++) {
      const claims = claimsOn(ground, { seed, pins: [pin("m", "market", 0, -25)] });
      for (const well of of(claims, "well")) {
        expect(ground.side(...well.at)).toBe(claims.frame.side);
        expect(ground.waterGap(...well.at)).toBeGreaterThanOrEqual(30);
        const [dx, dy] = [well.at[0], well.at[1] + 25];
        expect(Math.abs(dx) >= 47 || Math.abs(dy) >= 39).toBe(true);
      }
    }
  });

  it("try the other end of the river when one mill site is off the sheet or under water", () => {
    // Bug: the upstream site taken without asking whether it can be built on.
    const flat = testGround({ river: RIVER });
    const cut: Ground = { ...flat, bounds: { ...flat.bounds, x0: -100 } };
    const flooded: Ground = { ...flat, waterGap: (x, y) => (x < -100 ? 0 : flat.waterGap(x, y)) };
    for (const ground of [cut, flooded]) {
      const claims = claimsOn(ground, { pins: [pin("m", "market", 0, -95)] });
      expect(of(claims, "mill")).toHaveLength(1);
      expect(of(claims, "mill")[0].at[0]).toBeGreaterThanOrEqual(150);
    }
  });

  it("put mill and docks on the town's bank, facing the water", () => {
    // Bug: the far bank, the docks upstream, or the wheel turned landward.
    const towns = SEEDS.flatMap((seed) => [-95, 95].map((y) => ({ seed, pins: [pin("m", "market", 0, y)] })));
    for (const town of towns) {
      const ground = testGround({ river: RIVER });
      const claims = claimsOn(ground, town);
      const crossing = claims.frame.crossing ?? [NaN, NaN];
      const [mill] = of(claims, "mill");
      const [docks] = of(claims, "docks");
      expect(Math.abs(mill.at[0] - crossing[0])).toBeGreaterThanOrEqual(150);
      expect(Math.abs(mill.at[0] - crossing[0])).toBeLessThanOrEqual(210);
      expect(docks.at[0] - crossing[0]).toBeGreaterThanOrEqual(60);
      expect(docks.at[0] - crossing[0]).toBeLessThanOrEqual(140);
      for (const l of [mill, docks]) {
        expect(ground.side(...l.at)).toBe(claims.frame.side);
        // Local +y after the turn is (-sin, cos).
        const ahead: [number, number] = [l.at[0] - 3 * Math.sin(l.angle), l.at[1] + 3 * Math.cos(l.angle)];
        expect(ground.waterGap(...ahead)).toBeLessThan(ground.waterGap(...l.at));
      }
    }
  });

  it("build no mill or docks without a river", () => {
    // Bug: a mill standing in a dry field.
    for (const seed of SEEDS) {
      const claims = claimsOn(testGround(), { seed });
      expect(of(claims, "mill")).toEqual([]);
      expect(of(claims, "docks")).toEqual([]);
    }
  });

  it("set the hall against a long edge of the plaza, outside it", () => {
    // Bug: the hall on the short end, or standing in the market.
    const claims = claimsOn(testGround());
    const [hall] = of(claims, "hall");
    const [cx, cy] = claims.frame.centre;
    // With no river the plaza's long edges run east to west.
    expect(Math.abs(hall.at[1] - cy)).toBeCloseTo(27, 6);
    expect(Math.abs(hall.at[0] - cx)).toBeLessThanOrEqual(27);
  });

  it("date their forms in raw time", () => {
    // Bug: born-clock numbers or swapped stages reaching the clock.
    const claims = claimsOn(testGround({ river: RIVER }));
    const dates = Object.fromEntries(claims.landmarks.map((l) => [l.kind, l.stages.map((s) => [s.form, s.born])]));
    expect(dates).toEqual({
      temple: [["shrine", 0.03], ["temple", 0.3]],
      keep: [["motte", 0.3], ["keep", 0.45]],
      mill: [["mill", 0.05]],
      well: [["well", 0]],
      hall: [["hall", 0.5]],
      guildhall: [["guildhall", 0.62]],
      docks: [["docks", 0.42]],
    });
    expect(claims.square.stages.map((s) => [s.kind, s.born])).toEqual([["green", 0.22], ["market", 0.5]]);
  });
});
