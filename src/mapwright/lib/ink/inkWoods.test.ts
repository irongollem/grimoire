import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { describe, expect, it } from "vitest";
import { createBrush } from "@/mapwright/lib/ink/brush";
import { harmed } from "@/mapwright/lib/ink/declineHarmKit";
import type { Harm } from "@/mapwright/lib/ink/harm";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { inkWoods, LEAST_CROWN } from "@/mapwright/lib/ink/inkWoods";
import { createOpList, spyPen, subpathsOf } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, testTown } from "@/mapwright/lib/ink/testTown";
import { NEVER } from "@/mapwright/public/town";
import type { Paint } from "@/mapwright/public/ink";

const SIZE = { width: 1600, height: 1131 };

/** A square wood of `side` by `side` trees, 7 m apart, round the origin. */
function block(side: number, kind = 0): number[] {
  const trees: number[] = [];
  for (let gx = 0; gx < side; gx++) {
    for (let gy = 0; gy < side; gy++) trees.push(gx * 7, gy * 7, 4, 0, NEVER, kind);
  }
  return trees;
}

function drawn(trees: number[], width: number, paint: Paint = "watercolour", harm?: Harm) {
  const town = testTown();
  const hand = HAND_SPECS.surveyor;
  const sheet = makeSheet({ cx: 20, cy: 20, width }, SIZE, TEST_SEED);
  const brush = createBrush(PAINT_SPECS[paint], moodSpec(DEFAULT_MOOD, hand), sheet);
  const list = createOpList();
  const pen = spyPen();
  inkWoods(
    {
      town: { ...town, outskirts: { ...town.outskirts, trees } },
      t: 1,
      sheet,
      hand,
      mood: moodSpec(DEFAULT_MOOD, hand), culture: "human", decline: "none",
      harm,
      pen,
      brush,
      furniture: proceduralFurniture,
    },
    list,
  );
  brush.flush(list);
  const outlines = list.layers.ink.flatMap((op) => (op.t === "stroke" ? subpathsOf(op.shape) : []));
  return { sheet, list, outlines, pen };
}

/** Points of the outlines lying inside the circle. */
function inside(outlines: Float32Array[], x: number, y: number, r: number): number {
  let count = 0;
  for (const path of outlines) {
    for (let i = 0; i < path.length; i += 2) {
      if ((path[i] - x) * (path[i] - x) + (path[i + 1] - y) * (path[i + 1] - y) < r * r) count++;
    }
  }
  return count;
}

describe("inkWoods", () => {
  it("draws a crown for every tree of a wood at a city's distance", () => {
    // Bug: a wood thinned to its rim and a scatter, which reads as a flat stain with loose dots on it.
    const { outlines, sheet } = drawn(block(6), 1500);
    for (let gx = 0; gx < 6; gx++) {
      for (let gy = 0; gy < 6; gy++) {
        expect(inside(outlines, sheet.x(gx * 7), sheet.y(gy * 7), sheet.len(4) * 1.4)).toBeGreaterThan(0);
      }
    }
  });

  it("cuts a crown's outline away where the crown in front covers it", () => {
    // Bug: every circle drawn whole, so a wood reads as chain mail and not as massed crowns.
    const trees = [0, 0, 4, 0, NEVER, 0, 0, 3, 4, 0, NEVER, 0];
    const { outlines, sheet } = drawn(trees, 200);
    const alone = drawn(trees.slice(0, 6), 200);
    const front = [sheet.x(0), sheet.y(3), sheet.len(4) * 0.8] as const;
    // The front crown's own shading is inside itself; the back one's lower half must not be.
    expect(inside(alone.outlines, ...front)).toBeGreaterThan(0);
    expect(inside(outlines, ...front)).toBeLessThanOrEqual(inside(drawn(trees.slice(6), 200).outlines, ...front));
  });

  it("lets one crown stand for a patch from so far off that a crown would be a dot", () => {
    // Bug: tens of thousands of specks, slow to draw and grey to look at.
    const { outlines } = drawn(block(12), 9000);
    expect(outlines.length).toBeGreaterThan(0);
    expect(outlines.length).toBeLessThan(60);
    const widths = outlines.map((path) => {
      const xs = Array.from(path).filter((_, i) => i % 2 === 0);
      return Math.max(...xs) - Math.min(...xs);
    });
    expect(Math.max(...widths)).toBeGreaterThan(1.5 * LEAST_CROWN);
  });

  it("keeps the woods' outlines and lays no green under the ink-only paint", () => {
    // Bug: woods that exist only as colour, gone from a black and white print.
    const { outlines, list } = drawn(block(5), 600, "ink");
    expect(outlines.length).toBeGreaterThan(0);
    expect(list.layers.wash).toEqual([]);
  });

  it("lays no green crown over a painted burn, only black stakes", () => {
    // Bug: the massed woods not asking what burned, so a burned wood stays green.
    const burnt = drawn(block(6), 600, "watercolour", harmed({ burn: () => 1 }));
    expect(burnt.list.layers.wash).toEqual([]);
    expect(burnt.outlines).toEqual([]);
    expect(burnt.pen.calls.filter((c) => c.stroke.id === "burnt-tree").length).toBeGreaterThan(0);
  });

  it("leaves lone and orchard trees to be drawn as themselves", () => {
    // Bug: an orchard's planted rows melted into a wood.
    const { list } = drawn([...block(2, 1), ...block(2, 2)], 600);
    expect(list.layers.ink).toEqual([]);
    expect(list.layers.wash).toEqual([]);
  });
});
