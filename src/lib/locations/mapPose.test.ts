import { describe, it, expect } from "vitest";
import {
  boxOf,
  centreOn,
  clampPose,
  freeRect,
  restPose,
  restScale,
  scaleBounds,
  shiftWithFree,
  zoomAbout,
} from "./mapPose";

const frame = { width: 1200, height: 800 };
const natural = { width: 2000, height: 1000 };
// Details card open on the right: the free rect is 750 by 700, from (0, 50).
const free = freeRect(frame, { top: 50, right: 450, bottom: 50, left: 0 });

describe("restScale", () => {
  it("covers the whole frame for geography, and keeps a plan inside what the cards leave free", () => {
    // Cover: max(1200/2000, 800/1000) = 0.8. Contain: min(750/2000, 700/1000) = 0.375.
    expect(restScale(natural, frame, free, "cover")).toBeCloseTo(0.8);
    expect(restScale(natural, frame, free, "contain")).toBeCloseTo(0.375);
  });
});

describe("restPose and clampPose", () => {
  it("lets a corner pin be brought to the middle of the free rect, past the map's edge", () => {
    for (const corner of [{ x: 0, y: 0 }, { x: 1, y: 1 }]) {
      const pose = restPose(natural, frame, free, "cover", corner);
      const held = clampPose(pose, natural, free);
      expect(held).toEqual(pose);
      expect(held.x + corner.x * natural.width * held.scale).toBeCloseTo(375);
      expect(held.y + corner.y * natural.height * held.scale).toBeCloseTo(400);
    }
  });

  it("still centres a corner when the free rect is narrower than the kept strip allows", () => {
    const narrow = freeRect(frame, { top: 0, right: 1100, bottom: 0, left: 0 });
    const pose = centreOn({ x: 0, y: 0 }, natural, 1, narrow);
    expect(clampPose(pose, natural, narrow)).toEqual(pose);
  });

  it("never lets the map be thrown out of the free rect", () => {
    const lost = clampPose({ scale: 1, x: 5000, y: -5000 }, natural, free);
    const box = boxOf(lost, natural);
    expect(box.x).toBeCloseTo(free.x + free.width - 64);
    expect(box.y + box.height).toBeCloseTo(free.y + 64);
  });
});

describe("scaleBounds", () => {
  it.each(["cover", "contain"] as const)("keeps min below the %s rest and max above it, even with no free room", (rest) => {
    const tiny = freeRect(frame, { top: 900, right: 900, bottom: 900, left: 900 });
    for (const area of [free, tiny]) {
      const { min, max } = scaleBounds(natural, frame, area, rest);
      const at = restScale(natural, frame, area, rest);
      expect(min).toBeGreaterThan(0);
      expect(min).toBeLessThanOrEqual(at);
      expect(max).toBeGreaterThanOrEqual(at);
    }
  });
});

describe("zoomAbout", () => {
  it("keeps the map point under the anchor, also when the bound cuts the factor short", () => {
    const pose = { scale: 1, x: -100, y: -40 };
    const anchor = { x: 300, y: 200 };
    const zoomed = zoomAbout(pose, 100, anchor, { min: 0.1, max: 4 });
    expect(zoomed.scale).toBe(4);
    // The map point under the anchor was (400, 240).
    expect(zoomed.x + 400 * zoomed.scale).toBeCloseTo(300);
    expect(zoomed.y + 240 * zoomed.scale).toBeCloseTo(200);
  });
});

describe("shiftWithFree", () => {
  it("moves a hand-panned map with the free rect instead of resetting it", () => {
    const wider = freeRect(frame, { top: 50, right: 0, bottom: 50, left: 0 });
    // The free centre moves from x 375 to 600.
    expect(shiftWithFree({ scale: 2, x: -321, y: -77 }, free, wider)).toEqual({ scale: 2, x: -96, y: -77 });
  });
});
