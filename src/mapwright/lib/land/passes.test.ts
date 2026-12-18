import { describe, expect, it } from "vitest";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { landPieces, nodeOf } from "@/mapwright/lib/land/nodes";
import { passReach, PASS_REACH } from "@/mapwright/lib/land/passes";

const model = landOf(rolledLand({ seed: 7 }));

describe("the passes of a land", () => {
  it("lie in the mountains, apart from each other", () => {
    // Bug: a pass found on a plain, or a dozen passes in one saddle.
    const found = model.passes.filter((p) => p.pin === undefined);
    expect(found.length).toBeGreaterThan(2);
    for (const pass of found) expect(model.grid.ridge[nodeOf(model.grid, pass.x, pass.y)]).toBeGreaterThanOrEqual(0.3);
    for (const a of found) for (const b of found) if (a !== b) expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThanOrEqual(8 * model.grid.step);
  });

  it("make the mountains cheap to cross within their reach, and nowhere else", () => {
    // Bug: a reach that is a single node (no road can find it) or one that covers the chain (no pass at all).
    expect(PASS_REACH).toBeGreaterThanOrEqual(2);
    const near = passReach(model.grid, [{ x: 0, y: 0 }]);
    const at = nodeOf(model.grid, 0, 0);
    expect(near[at]).toBe(1);
    expect(near[at + PASS_REACH]).toBe(1);
    expect(near[at + PASS_REACH + 1]).toBe(0);
    expect(near.reduce((a, b) => a + b, 0)).toBe((2 * PASS_REACH + 1) ** 2);
  });
});

describe("the pieces of land", () => {
  it("are four ways joined, with the sea in none", () => {
    // Bug: a diagonal join, which findPath cannot walk, so a road is asked for between two places it cannot join.
    const piece = landPieces(model.grid);
    const { cols, height } = model.grid;
    expect(piece.every((p, i) => (height[i] > 0) === (p >= 0))).toBe(true);
    for (let i = 0; i + cols < piece.length; i++) {
      if (piece[i] >= 0 && piece[i + cols] >= 0) expect(piece[i]).toBe(piece[i + cols]);
    }
    expect(new Set(piece).size).toBeGreaterThan(2);
  });
});
