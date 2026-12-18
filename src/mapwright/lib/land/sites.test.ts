import { describe, expect, it } from "vitest";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { riverFlowOf } from "@/mapwright/lib/land/nodes";
import { RIVER_FLOW } from "@/mapwright/lib/land/rivers";
import { candidatesOf } from "@/mapwright/lib/land/sites";

const model = landOf(rolledLand({ seed: 7 }));
const flow = riverFlowOf(model.grid, model.rivers);
const base = candidatesOf(model.grid, flow, [], 7);
const plain = base.find((c) => c.kind === "plain" && model.grid.cover[c.index] === 0 && model.grid.warmth[c.index] > 0.3);
if (!plain) throw new Error("The test land has no open plain.");
const { index: where, score: plainScore } = plain;

function scoreWith(change: (grid: typeof model.grid) => void): number {
  const grid = {
    ...model.grid,
    cover: new Uint8Array(model.grid.cover),
    height: new Float32Array(model.grid.height),
    warmth: new Float32Array(model.grid.warmth),
  };
  change(grid);
  return candidatesOf(grid, flow, [], 7).find((c) => c.index === where)?.score ?? NaN;
}

describe("what a site is worth", () => {
  it("is less in a wood, on high ground and in the cold, the same node otherwise", () => {
    // Bug: a penalty dropped or given the wrong sign, so towns climb the hills and clear the forest for a plain.
    expect(scoreWith(() => undefined)).toBe(plainScore);
    expect(scoreWith((g) => (g.cover[where] = 1))).toBeCloseTo(plainScore - 0.5, 9);
    expect(scoreWith((g) => (g.height[where] += 1300))).toBeCloseTo(plainScore - 1.25, 6);
    expect(scoreWith((g) => (g.warmth[where] = 0.1))).toBeCloseTo(plainScore - 2.4, 9);
  });

  it("is more on a river, more again at its mouth, and a ford is a crossing", () => {
    // Bug: a river that adds nothing, so a town is as likely on a hill as on the water it needs.
    const mouths = base.filter((c) => c.kind === "mouth");
    const rivers = base.filter((c) => c.kind === "river" || c.kind === "crossing");
    expect(mouths.length).toBeGreaterThan(0);
    expect(rivers.length).toBeGreaterThan(0);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(rivers.map((c) => c.score))).toBeGreaterThan(mean(base.filter((c) => c.kind === "plain").map((c) => c.score)) + 0.5);
    expect(mean(mouths.map((c) => c.score))).toBeGreaterThan(mean(rivers.map((c) => c.score)));
    // A mouth is a coast and a river and something over: more than a coast by itself by a good margin.
    const coasts = base.filter((c) => c.kind === "coast");
    expect(mean(mouths.map((c) => c.score)) - mean(coasts.map((c) => c.score))).toBeGreaterThan(1.2);
    for (const c of rivers) expect(flow[c.index]).toBeGreaterThanOrEqual(RIVER_FLOW);
  });
});
