import { describe, expect, it } from "vitest";
import { glintAt, rippleAt, rowAt, swellsAt } from "./water.ts";

const scene = { loop: 12 };
const times = Array.from({ length: 1200 }, (_, i) => i / 100);

describe("water", () => {
  it("keeps the far waterline still, so a shore painted there never wobbles", () => {
    for (const t of times) {
      expect(rippleAt(scene, { strength: 1.8 }, 0, t)).toBeCloseTo(0, 12);
      expect(Math.abs(glintAt(scene, 0, t).dx)).toBe(0);
    }
    expect(rowAt(0, 0.9)).toEqual({ from: 0, scale: 1 });
  });

  it("ripples more towards the viewer", () => {
    const widest = (f: number) => Math.max(...times.map((t) => Math.abs(rippleAt(scene, { strength: 1 }, f, t))));
    expect(widest(1)).toBeGreaterThan(3 * widest(0.25));
  });

  it("reads a nearer row from further out, and draws it as much wider, so a thing on the water keeps its shape", () => {
    const { from, scale } = rowAt(0.8, 0.5);
    expect(scale).toBeCloseTo(1.4);
    expect(from * scale).toBeCloseTo(0.8);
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
