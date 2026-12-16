import { describe, expect, it } from "vitest";
import { tune } from "@/mapwright/lib/town/params";
import { makeFrame } from "@/mapwright/lib/town/site";
import type { Ground } from "@/mapwright/lib/town/stageTypes";
import { testGround } from "@/mapwright/lib/town/testGround";
import type { TownRecipe } from "@/mapwright/public/town";

const RIVER = { y: 0, halfWidth: 10 };
const higherNorth = (_x: number, y: number) => (y < 0 ? 10 : 5);
const higherSouth = (_x: number, y: number) => (y > 0 ? 10 : 5);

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

function frameOn(ground: Ground, over: Partial<TownRecipe> = {}) {
  const made = recipe(over);
  return makeFrame({ recipe: made, ground, tuning: tune(made) });
}

const market = (x: number, y: number) => ({ pins: [{ id: "m", kind: "market" as const, x, y }] });

describe("the old centre", () => {
  it("stands 95 m up the higher bank from the crossing", () => {
    // Bug: the normal not turned to the higher bank, or turned to one fixed side.
    const north = frameOn(testGround({ river: RIVER, heightAt: higherNorth }));
    expect(north.crossing).toEqual([0, 0]);
    expect(north.centre).toEqual([0, -95]);
    expect(north.side).toBe(1);
    const south = frameOn(testGround({ river: RIVER, heightAt: higherSouth }));
    expect(south.centre).toEqual([0, 95]);
    expect(south.side).toBe(-1);
  });

  it("crosses where the banks are level", () => {
    // Bug: the nearest point taken whatever its banks are like.
    const bluff = (x: number, y: number) => (y < 0 && Math.abs(x) < 50 ? 40 : 5);
    const frame = frameOn(testGround({ river: RIVER, heightAt: bluff }));
    expect(frame.crossing).toEqual([-60, 0]);
  });

  it("is the market pin, on the pin's own bank", () => {
    // Bug: the pin ignored, or the higher bank outranking it.
    const ground = testGround({ river: RIVER, heightAt: higherNorth });
    const frame = frameOn(ground, market(300, 200));
    expect(frame.centre).toEqual([300, 200]);
    expect(frame.crossing).toEqual([300, 0]);
    expect(frame.nrm[1]).toBeGreaterThan(0);
  });

  it("gives up the crossing for a pin far from the river", () => {
    // Bug: a town dragged to a river it is nowhere near.
    const ground = testGround({ river: RIVER });
    expect(frameOn(ground, market(0, 500)).crossing).toEqual([0, 0]);
    const far = frameOn(ground, market(0, 600));
    expect(far.crossing).toBeNull();
    expect(far.centre).toEqual([0, 600]);
  });

  it("comes from the seed, with no crossing, where there is no river", () => {
    // Bug: a crossing without a river, or every seed starting on the same spot.
    const frames = [1, 2, 3].map((seed) => frameOn(testGround(), { seed }));
    for (const frame of frames) {
      expect(frame.crossing).toBeNull();
      expect(Math.abs(frame.centre[0])).toBeLessThanOrEqual(60);
      expect(Math.abs(frame.centre[1])).toBeLessThanOrEqual(40);
    }
    expect(new Set(frames.map((frame) => frame.centre.join())).size).toBe(3);
    expect(frameOn(testGround(), market(12, -34)).centre).toEqual([12, -34]);
  });
});

describe("raw time", () => {
  it("is the same in the old core whatever the sprawl, and not beyond it", () => {
    // Bug: sprawl moving the old core, or not reaching the outline at all.
    const tight = frameOn(testGround(), { sprawl: 0 });
    const loose = frameOn(testGround(), { sprawl: 1 });
    const [cx, cy] = tight.centre;
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      // The outline reaches 0.8 to 1.2 times as far, so 160 m is inside the 200 m core in every direction.
      expect(loose.sBase(cx + 160 * dx, cy + 160 * dy)).toBe(tight.sBase(cx + 160 * dx, cy + 160 * dy));
      expect(loose.sBase(cx + 600 * dx, cy + 600 * dy)).toBeLessThan(tight.sBase(cx + 600 * dx, cy + 600 * dy));
    }
  });

  it("comes later on the far bank", () => {
    // Bug: the town spilling over the river as if it were not there.
    const frame = frameOn(testGround({ river: RIVER }));
    // Centre (0, 95): these two lie the same way from it, 2 m apart, one on each bank.
    expect(frame.centre).toEqual([0, 95]);
    expect(frame.sBase(0, -1) - frame.sBase(0, 1)).toBeGreaterThan(0.12);
  });

  it("is roughened by at most 0.08 and never falls below 0", () => {
    // Bug: the grain left out, or a negative time at the centre.
    let roughest = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const frame = frameOn(testGround(), { seed });
      const [cx, cy] = frame.centre;
      expect(frame.sBase(cx, cy)).toBe(0);
      expect(frame.sAt(cx, cy)).toBeGreaterThanOrEqual(0);
      const rough = Math.abs(frame.sAt(cx + 300, cy) - frame.sBase(cx + 300, cy));
      expect(rough).toBeLessThanOrEqual(0.08);
      roughest = Math.max(roughest, rough);
    }
    expect(roughest).toBeGreaterThan(0.01);
  });
});
