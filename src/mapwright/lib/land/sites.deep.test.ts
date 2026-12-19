import { describe, expect, it } from "vitest";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { riverFlowOf } from "@/mapwright/lib/land/nodes";
import { RIVER_FLOW } from "@/mapwright/lib/land/rivers";
import { nodeOf, nodeX, nodeY } from "@/mapwright/lib/land/nodes";
import { candidatesOf, oceanOf, PASS_FOOT } from "@/mapwright/lib/land/sites";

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

  it("is worth half a point more at the foot of a pass, within the foot's reach and not beyond it", () => {
    // Bug: the foot of a pass worth nothing (or worth it everywhere), so no town gathers where a road comes through.
    const { grid } = model;
    const withPass = candidatesOf(grid, flow, [{ x: nodeX(grid, where), y: nodeY(grid, where) }], 7);
    const before = new Map(base.map((c) => [c.index, c.score]));
    let near = 0;
    let far = 0;
    for (const c of withPass) {
      const dc = Math.abs((c.index % grid.cols) - (where % grid.cols));
      const dr = Math.abs(Math.floor(c.index / grid.cols) - Math.floor(where / grid.cols));
      const gain = c.score - (before.get(c.index) ?? NaN);
      if (Math.max(dc, dr) <= PASS_FOOT) {
        expect(gain, `node ${c.index}`).toBeCloseTo(0.5, 9);
        near++;
      } else {
        expect(gain, `node ${c.index}`).toBe(0);
        far++;
      }
    }
    expect(near).toBeGreaterThan(5);
    expect(far).toBeGreaterThan(100);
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

describe("which water is a sea", () => {
  it("is only the water joined to the sheet's rim: a closed pool inland is a lake", () => {
    // Bug: every water node counted as sea, so a lake gives its shore a harbour and a river a mouth.
    const { cols, rows, height } = model.grid;
    const ocean = oceanOf(model.grid);
    for (let i = 0; i < cols * rows; i++) {
      if (height[i] > 0) expect(ocean[i]).toBe(0);
    }
    expect(ocean[0]).toBe(1);
    const pool = { ...model.grid, height: new Float32Array(height).fill(100) };
    for (let r = 20; r < 26; r++) for (let c = 20; c < 26; c++) pool.height[r * cols + c] = -10;
    expect(oceanOf(pool).some((v) => v === 1)).toBe(false);
  });

  it("gives a harbour or a mouth only to a coast of the ocean, on every seed", () => {
    // Bug: harbours beside a lake (seed 7's every town a "mouth"), so the city Torhaven stands at a pond.
    for (const seed of [1, 3, 7]) {
      const land = landOf(rolledLand({ seed }));
      const ocean = oceanOf(land.grid);
      for (const s of land.settlements) {
        if (s.site !== "harbour" && s.site !== "mouth") continue;
        const n = nodeOf(land.grid, s.x, s.y);
        const c = n % land.grid.cols;
        const r = (n - c) / land.grid.cols;
        const reach = 2;
        const touches = [-reach, reach].some(
          (d) => ocean[r * land.grid.cols + c + d] === 1 || ocean[(r + d) * land.grid.cols + c] === 1,
        );
        expect(touches).toBe(true);
      }
    }
  });
});
