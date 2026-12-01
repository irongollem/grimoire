import { describe, expect, it } from "vitest";
import { glintAt, rippleAt, rollAt, rowAt, swellsAt } from "./water.ts";

const scene = { loop: 12 };
const times = Array.from({ length: 1200 }, (_, i) => i / 100);

describe("water", () => {
  it("keeps the far waterline still, so a shore painted there never wobbles", () => {
    for (const t of times) {
      expect(rippleAt(scene, { strength: 1.8, flow: "still" }, 0, t)).toBeCloseTo(0, 12);
      expect(Math.abs(glintAt(scene, { flow: "still" }, 0, t).dx)).toBe(0);
    }
    expect(rowAt(0, 0.9)).toEqual({ from: 0, scale: 1 });
  });

  it("ripples more towards the viewer", () => {
    const widest = (f: number) => Math.max(...times.map((t) => Math.abs(rippleAt(scene, { strength: 1, flow: "still" }, f, t))));
    expect(widest(1)).toBeGreaterThan(3 * widest(0.25));
  });

  it("reads a nearer row from further out, and draws it as much wider, so a thing on the water keeps its shape", () => {
    const { from, scale } = rowAt(0.8, 0.5);
    expect(scale).toBeCloseTo(1.4);
    expect(from * scale).toBeCloseTo(0.8);
  });

  it("rolls still water in order, never folding the paint over itself nor reading from below the box", () => {
    for (const t of times.filter((_, i) => i % 20 === 0)) {
      let last = -1;
      for (let f = 0; f <= 1; f += 0.005) {
        const from = rollAt(scene, { strength: 1.8, flow: "still" }, f, t);
        expect(from).toBeGreaterThan(last);
        expect(from).toBeLessThanOrEqual(f);
        last = from;
      }
    }
  });

  it("rolls towards the viewer: a crest is further down a moment later", () => {
    const water = { strength: 1, flow: "still" } as const;
    // One wave, followed from 0.8 of the way down in small steps, so it is never mistaken for the next.
    let crest = 0.8;
    const start = crest;
    for (let t = 0; t <= 0.3; t += 0.02) {
      const near = Array.from({ length: 81 }, (_, i) => crest - 0.04 + i / 1000);
      crest = near.reduce((best, f) => (rollAt(scene, water, f, t) / f > rollAt(scene, water, best, t) / best ? f : best));
    }
    expect(crest).toBeGreaterThan(start + 0.02);
    expect(crest).toBeLessThan(0.95);
  });

  // The seam a viewer would see: a picture of the water starting again while it is the one that shows.
  it.each(["towards", "away"] as const)("starts a swell again only while the other hides it, flowing %s", (flow) => {
    let last = swellsAt(scene, flow, 0);
    let restarts = 0;
    for (const t of times.slice(1)) {
      const now = swellsAt(scene, flow, t);
      now.forEach((swell, i) => {
        if (Math.abs(swell.d - last[i].d) < 0.4) return;
        restarts++;
        expect(swell.seen).toBeLessThan(0.05);
      });
      last = now;
    }
    expect(restarts).toBeGreaterThan(0);
  });

  it("comes nearer flowing towards, and draws back flowing away", () => {
    const grows = (flow: "towards" | "away") => swellsAt(scene, flow, 1.1)[0].d - swellsAt(scene, flow, 1)[0].d;
    expect(grows("towards")).toBeGreaterThan(0);
    expect(grows("away")).toBeLessThan(0);
  });
});
