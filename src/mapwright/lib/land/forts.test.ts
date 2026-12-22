import { describe, expect, it } from "vitest";
import { fortsOf, type FortLand } from "@/mapwright/lib/land/forts";
import { emptyGrid } from "@/mapwright/lib/land/grid";
import { nodeOf, nodeX, nodeY } from "@/mapwright/lib/land/nodes";
import type { FortAsk } from "@/mapwright/lib/land/story";
import { RIVER_FLOW } from "@/mapwright/lib/land/rivers";
import type { LandEvent } from "@/mapwright/public/land";

const STEP = 2048;

/** A plain of dry land 40 nodes square, `x0` metres from the sheet's middle. */
function plain(x0 = 0): FortLand {
  const grid = emptyGrid({ x0, y0: 0, x1: x0 + 39 * STEP, y1: 39 * STEP }, 11);
  grid.height.fill(100);
  return { grid, seed: 7, riverFlow: new Float32Array(grid.height.length), settlements: [], roads: [], passes: [], ruins: [] };
}

const node = (land: FortLand, c: number, r: number): number => r * land.grid.cols + c;
const ask = (line: number[], ruined?: number): FortAsk => ({
  event: { kind: "dispute", at: 0.9, cell: 0, holder: 0, rival: 1, along: "march" } satisfies LandEvent,
  line,
  born: 0.9,
  ...(ruined !== undefined && { ruined }),
});

describe("where a fort stands", () => {
  it("not on a river, not on steep ground without a pass, and at least 8 nodes from another", () => {
    // Bug: a fort in the water, on a cliff, or two forts in a heap.
    const land = plain();
    const wet = node(land, 10, 10);
    const steep = node(land, 11, 10);
    const fine = node(land, 14, 10);
    land.riverFlow[wet] = RIVER_FLOW * 2;
    land.grid.ridge[steep] = 0.9;
    expect(fortsOf(land, [ask([wet]), ask([steep])])).toEqual([]);
    const forts = fortsOf(land, [ask([wet, steep, fine]), ask([node(land, 17, 10)]), ask([node(land, 30, 10)])]);
    expect(forts.map((f) => nodeOf(land.grid, f.x, f.y))).toEqual([fine, node(land, 30, 10)]);
  });

  it("not off the sheet or against its edge, and a line with nowhere to stand has none", () => {
    // Bug: a fort half off the paper, or an event that names a fort never placed.
    const land = plain(320_000 - 20 * STEP);
    const lost = ask([node(land, 30, 10), node(land, 19, 10)]);
    const forts = fortsOf(land, [lost]);
    expect(forts).toEqual([]);
    expect(lost.event.fort).toBeUndefined();
  });

  it("keeps clear of a settlement, closer only where there is nowhere else, and records when it falls", () => {
    // Bug: a fort drawn on top of a town.
    const land = plain();
    const town = node(land, 10, 10);
    land.settlements = [
      { id: "s", x: nodeX(land.grid, town), y: nodeY(land.grid, town), tier: 1, born: 0, site: "plain", name: "S", realm: 0 },
    ];
    const asked = ask([node(land, 13, 10), node(land, 20, 10)], 0.95);
    const [far] = fortsOf(land, [asked]);
    expect(nodeOf(land.grid, far.x, far.y)).toBe(node(land, 20, 10));
    expect(far.ruined).toBe(0.95);
    expect(asked.event.fort).toBe(far.id);
    const [pressed] = fortsOf(land, [ask([node(land, 11, 10), node(land, 13, 10)])]);
    expect(nodeOf(land.grid, pressed.x, pressed.y)).toBe(node(land, 13, 10));
  });
});
