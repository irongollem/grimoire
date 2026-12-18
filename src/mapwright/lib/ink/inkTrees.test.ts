import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { describe, expect, it } from "vitest";
import { nullBrush } from "@/mapwright/lib/ink/brush";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import type { Roofing } from "@/mapwright/lib/ink/inkRoofs";
import { inkTrees } from "@/mapwright/lib/ink/inkTrees";
import { createOpList, spyPen } from "@/mapwright/lib/ink/opList";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, testTown } from "@/mapwright/lib/ink/testTown";
import type { Furniture } from "@/mapwright/lib/ink/types";
import { townAt } from "@/mapwright/lib/town/view";
import type { Hand } from "@/mapwright/public/ink";
import { NEVER } from "@/mapwright/public/town";
import type { View } from "@/mapwright/public/types";

function drawn(trees: number[], view: View, hand: Hand = "surveyor", t = 1) {
  const calls: { style: string; r: number }[] = [];
  const furniture: Furniture = {
    ...proceduralFurniture,
    tree: (_pen, _brush, _x, _y, r, style) => {
      calls.push({ r, style });
    },
  };
  const town = testTown();
  const sheet = makeSheet(view, { width: 1600, height: 1131 }, TEST_SEED);
  const roofing = {
    input: { town, t, sheet, hand: HAND_SPECS[hand], mood: moodSpec(DEFAULT_MOOD, HAND_SPECS[hand]), culture: "human", decline: "none", pen: spyPen(), brush: nullBrush, furniture },
    brush: nullBrush,
    commit: () => {},
  } as Partial<Roofing> as Roofing;
  const list = createOpList();
  inkTrees(roofing, townAt({ ...town, outskirts: { ...town.outskirts, trees } }, t), list);
  return { calls, list };
}

const NEAR: View = { cx: 0, cy: 0, width: 140 };

describe("inkTrees", () => {
  it("stamps a lone tree and none of a wood's, which the ground has massed", () => {
    // Bug: a wood drawn twice, stamped trees over the massed crowns.
    const { calls } = drawn([0, 0, 3, 0, NEVER, 0, 8, 0, 3, 0, NEVER, 1], NEAR);
    expect(calls).toHaveLength(1);
  });

  it("draws an orchard tree as a small round crown in every hand", () => {
    // Bug: a quill's orchard as ragged as its wild trees.
    const { calls } = drawn([0, 0, 3, 0, NEVER, 2, 20, 0, 3, 0, NEVER, 1], NEAR, "quill");
    expect(calls.map((c) => c.style)).toEqual(["disc", "cloud"]);
    expect(calls[0].r).toBeLessThan(calls[1].r);
  });

  it("sets lone trees too small to shape as one op of dots", () => {
    // Bug: a city's far trees each stamped with a pen and a wash.
    const { calls, list } = drawn([0, 0, 3, 0, NEVER, 1, 30, 0, 3, 0, NEVER, 1], { cx: 0, cy: 0, width: 4000 });
    expect(calls).toEqual([]);
    const dots = list.layers.ink.flatMap((op) => (op.t === "discs" ? [op] : []));
    expect(dots).toHaveLength(1);
    expect(dots[0].xyr).toHaveLength(6);
  });

  it("sends the stamps no tree that is not standing at the moment shown", () => {
    // Bug: a tree not yet grown, drawn on the young town.
    const { calls } = drawn([0, 0, 3, 0.5, NEVER, 1, 20, 0, 3, 0, NEVER, 1], NEAR, "surveyor", 0.2);
    expect(calls).toHaveLength(1);
  });
});
