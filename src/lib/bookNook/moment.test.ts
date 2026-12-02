import { describe, expect, it } from "vitest";
import { elapsedFor, isHidden, momentAlpha, momentAt, momentFits, momentLength, tapTarget, travelAt, wipeRegions } from "./moment.ts";
import type { Layer, Moment, Scene } from "./scene.ts";

const become: Moment = { change: { kind: "become", src: "b.png", reveal: { kind: "fade" } }, leadIn: 1, duration: 2, hold: 3, onTap: true, at: 4 };
// length = 1 + 2 + 3 + 2 = 8

describe("momentLength / momentFits", () => {
  it("counts the lead-in, the change, the hold and the going back", () => {
    expect(momentLength(become)).toBe(8);
    expect(momentLength({ ...become, leadIn: undefined })).toBe(7);
  });
  // Bug: a moment that ends after the loop does would jump back mid-change at the seam.
  it("refuses a timed moment that runs past the loop, or starts before it", () => {
    expect(momentFits(become, 12)).toBe(true);
    expect(momentFits(become, 11.9)).toBe(false);
    expect(momentFits({ ...become, at: -0.5 }, 30)).toBe(false);
  });
  it("lets a tap-only moment fit any loop", () => {
    expect(momentFits({ ...become, at: undefined }, 2)).toBe(true);
  });
});

describe("momentAt", () => {
  it("walks the phases and eases progress", () => {
    expect(momentAt(become, null).phase).toBe("rest");
    expect(momentAt(become, 0.5).phase).toBe("lead");
    const mid = momentAt(become, 2);
    expect(mid.phase).toBe("changing");
    expect(mid.progress).toBeCloseTo(0.5, 5);
    expect(momentAt(become, 5).progress).toBe(1);
    expect(momentAt(become, 5).phase).toBe("held");
    expect(momentAt(become, 7).phase).toBe("returning");
    expect(momentAt(become, 7).progress).toBeCloseTo(0.5, 5);
  });
  // Bug: a finished moment left the part stuck in its changed state.
  it("is back at rest after the end", () => {
    expect(momentAt(become, 8)).toMatchObject({ phase: "rest", progress: 0 });
    expect(momentAt(become, 100).phase).toBe("rest");
  });
  // Bug: the part kept shaking through the change, or the shake grew past a shudder.
  it("shakes only in the lead-in, and by under two degrees", () => {
    let widest = 0;
    for (let e = 0; e < 1; e += 0.01) widest = Math.max(widest, Math.abs(momentAt(become, e, 200).shake.rotate));
    expect(widest).toBeGreaterThan(0);
    expect(widest).toBeLessThanOrEqual((2 * Math.PI) / 180);
    expect(momentAt(become, 1.5, 200).shake).toEqual({ dx: 0, dy: 0, rotate: 0 });
    expect(momentAt(become, 5, 200).shake).toEqual({ dx: 0, dy: 0, rotate: 0 });
  });
});

const layer = (moment?: Moment): Layer => ({ kind: "layer", id: "chest", src: "c.png", depth: 1, anchor: { x: 0.5, y: 1 }, at: { x: 500, y: 800 }, width: 200, moment });

describe("elapsedFor", () => {
  it("is null for a layer with no moment", () => {
    expect(elapsedFor(layer(), 5, { now: 5, fired: new Map([["chest", 5]]) })).toBeNull();
  });
  it("plays a timed moment by loop time, with no clock", () => {
    expect(elapsedFor(layer(become), 3.9)).toBeNull();
    expect(elapsedFor(layer(become), 6)).toBe(2);
    expect(elapsedFor(layer(become), 12)).toBeNull();
  });
  // Bug: a viewer's tap was ignored while the timed moment was resting, or the timed one overrode a tap in progress.
  it("lets a tap that is still playing win over the timed start", () => {
    const clock = { now: 100, fired: new Map([["chest", 98]]) };
    expect(elapsedFor(layer(become), 6, clock)).toBe(2);
    expect(elapsedFor(layer({ ...become, at: 5 }), 6, { now: 100, fired: new Map([["chest", 97]]) })).toBe(3);
  });
  it("falls back to the timed start once the tap has finished", () => {
    expect(elapsedFor(layer(become), 6, { now: 100, fired: new Map([["chest", 90]]) })).toBe(2);
  });
  // Bug: a tap fired on a part that is not tappable made it play.
  it("ignores a recorded tap on a moment that is not on tap", () => {
    expect(elapsedFor(layer({ ...become, onTap: false, at: undefined }), 0, { now: 1, fired: new Map([["chest", 0]]) })).toBeNull();
  });
});

describe("appear and travel", () => {
  const appear: Moment = { change: { kind: "appear", reveal: { kind: "fade" } }, duration: 1, hold: 1 };
  // Bug: the eyes in the dark showed before their moment.
  it("is hidden until the change begins and comes back to hidden", () => {
    expect(isHidden(appear, momentAt(appear, null))).toBe(true);
    expect(isHidden(appear, momentAt(appear, 0.5))).toBe(false);
    expect(isHidden(appear, momentAt(appear, 4))).toBe(true);
    expect(isHidden(become, momentAt(become, null))).toBe(false);
  });
  it("fades in by progress", () => {
    expect(momentAlpha(appear, momentAt(appear, 1.5))).toBe(1);
    expect(momentAlpha(appear, momentAt(appear, 0.5))).toBeCloseTo(0.5, 5);
  });

  const travel: Moment = { change: { kind: "travel", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], turn: true }, duration: 2, hold: 2 };
  const change = travel.change as Extract<Moment["change"], { kind: "travel" }>;
  // Bug: the pear, after dropping, climbed back up its path instead of staying at the end.
  it("goes outward only and stays at the end while held and fading back", () => {
    expect(travelAt(change, momentAt(travel, 0)).dx).toBeCloseTo(0, 3);
    expect(travelAt(change, momentAt(travel, 1)).dx).toBeCloseTo(50, 0);
    expect(travelAt(change, momentAt(travel, 2)).dx).toBeCloseTo(100, 3);
    expect(travelAt(change, momentAt(travel, 3)).dx).toBeCloseTo(100, 3);
    const back = momentAt(travel, 5);
    expect(back.phase).toBe("returning");
    expect(travelAt(change, back).dx).toBeCloseTo(100, 3);
    expect(momentAlpha(travel, back)).toBeCloseTo(0.5, 5);
    expect(momentAlpha(travel, momentAt(travel, 3))).toBe(1);
  });
  it("turns to face its way only when asked", () => {
    expect(travelAt(change, momentAt(travel, 1)).rotate).toBeCloseTo(0, 5);
    // Arrived and held, and while it fades back: it used to flip round to face the way it came (The Crossing's map).
    expect(travelAt(change, momentAt(travel, 3)).rotate).toBeCloseTo(0, 5);
    expect(travelAt(change, momentAt(travel, 4.5)).rotate).toBeCloseTo(0, 5);
    const down = { ...change, points: [{ x: 0, y: 0 }, { x: 0, y: 100 }] };
    expect(travelAt(down, momentAt(travel, 1)).rotate).toBeCloseTo(Math.PI / 2, 3);
    expect(travelAt({ ...down, turn: false }, momentAt(travel, 1)).rotate).toBe(0);
  });
  // The Crossing's stone: drawn at its arrival size it was too large where it rested, so it grows as it comes.
  it("grows as it goes, keeps its arrival size held and while it fades back, and stays its size without grow", () => {
    const grows = { ...change, grow: 1.4 };
    expect(travelAt(grows, momentAt(travel, 0)).scale).toBeCloseTo(1, 5);
    expect(travelAt(grows, momentAt(travel, 1)).scale).toBeCloseTo(1.2, 2);
    expect(travelAt(grows, momentAt(travel, 3)).scale).toBeCloseTo(1.4, 5);
    expect(travelAt(grows, momentAt(travel, 5)).scale).toBeCloseTo(1.4, 5);
    expect(travelAt(change, momentAt(travel, 1)).scale).toBe(1);
  });
  it("stands still on a path with fewer than two points", () => {
    expect(travelAt({ kind: "travel", points: [{ x: 5, y: 5 }] }, momentAt(travel, 1))).toEqual({ dx: 0, dy: 0, rotate: 0, scale: 1 });
  });
});

describe("wipeRegions", () => {
  // Bug: a seam meant to draw itself from the left drew from the right.
  it("reveals from the side named, and the rest is what is left", () => {
    expect(wipeRegions("left", 0.25)).toEqual({ revealed: { x: 0, y: 0, w: 0.25, h: 1 }, rest: { x: 0.25, y: 0, w: 0.75, h: 1 } });
    expect(wipeRegions("right", 0.25).revealed).toEqual({ x: 0.75, y: 0, w: 0.25, h: 1 });
    expect(wipeRegions("top", 0.25).revealed).toEqual({ x: 0, y: 0, w: 1, h: 0.25 });
    expect(wipeRegions("bottom", 0.25).revealed).toEqual({ x: 0, y: 0.75, w: 1, h: 0.25 });
    expect(wipeRegions("bottom", 0.25).rest).toEqual({ x: 0, y: 0, w: 1, h: 0.75 });
  });
});

describe("tapTarget", () => {
  const tap: Moment = { change: { kind: "appear", reveal: { kind: "fade" } }, duration: 1, hold: 1, onTap: true };
  const scene: Scene = {
    id: "s",
    title: "S",
    size: { width: 1000, height: 1000 },
    loop: 10,
    camera: { drift: 0, push: 0 },
    grade: { tint: { color: [0, 0, 0], amount: 0 }, vignette: 0 },
    seed: 1,
    stack: [
      { ...layer(tap), id: "low", at: { x: 500, y: 600 }, width: 400 },
      { ...layer(tap), id: "high", at: { x: 500, y: 600 }, width: 200 },
      { ...layer({ ...tap, onTap: false }), id: "inert", at: { x: 500, y: 600 }, width: 200 },
    ],
  };
  const view = { window: { x: 0, y: 0, w: 1000, h: 1000 } };
  const sizes = new Map([["low", { width: 100, height: 100 }], ["high", { width: 100, height: 100 }], ["inert", { width: 100, height: 100 }]]);
  const stage = { width: 1000, height: 1000 };
  // layer "high" covers x 400..600, y 400..600 (anchor 0.5, 1; square image); "low" x 300..700, y 200..600.
  it("picks the topmost tappable part under the point, skipping parts that are not on tap", () => {
    expect(tapTarget(scene, sizes, 0, { x: 500, y: 500 }, stage, view)).toBe("high");
    expect(tapTarget(scene, sizes, 0, { x: 320, y: 500 }, stage, view)).toBe("low");
  });
  it("finds nothing outside every part, or for a part whose image is not loaded", () => {
    expect(tapTarget(scene, sizes, 0, { x: 50, y: 50 }, stage, view)).toBeNull();
    expect(tapTarget(scene, new Map(), 0, { x: 500, y: 500 }, stage, view)).toBeNull();
  });
  // Bug: a tap on the empty corner of a cut-out's picture caught the part and not what was behind it.
  it("passes through a transparent pixel to the part behind", () => {
    const seen: number[][] = [];
    const opaque = (id: string, u: number, v: number) => {
      seen.push([u, v]);
      return id !== "high";
    };
    expect(tapTarget(scene, sizes, 0, { x: 500, y: 500 }, stage, view, opaque)).toBe("low");
    expect(seen[0][0]).toBeCloseTo(0.5, 5);
    expect(seen[0][1]).toBeCloseTo(0.5, 5);
  });
});
