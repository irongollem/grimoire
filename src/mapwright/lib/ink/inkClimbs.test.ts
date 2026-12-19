import { describe, expect, it } from "vitest";
import { createBrush } from "@/mapwright/lib/ink/brush";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { inkClimbs } from "@/mapwright/lib/ink/inkClimbs";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { createOpList, spyPen } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { DrawInput } from "@/mapwright/lib/ink/types";
import { townAt } from "@/mapwright/lib/town/view";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";

/** The test town on ground that climbs `east` metres a metre eastward and `south` southward. */
function drawn(east: number, south: number, hilly = true) {
  const town = testTown();
  town.hilly = hilly;
  town.water = [];
  const { x0, y0, step, cols, rows } = town.ground.height;
  town.ground.height.values = Array.from(
    { length: cols * rows },
    (_, i) => 500 + (x0 + (i % cols) * step) * east + (y0 + Math.floor(i / cols) * step) * south,
  );
  const hand = HAND_SPECS.surveyor;
  const sheet = makeSheet(TEST_VIEW, { width: 1600, height: 1131 }, TEST_SEED);
  const mood = moodSpec(DEFAULT_MOOD, hand);
  const pen = spyPen();
  const brush = createBrush(PAINT_SPECS.flat, mood, sheet);
  const input: DrawInput = { town: townAt(town, 1), t: 1, sheet, hand, mood, culture: "human", decline: "none", pen, brush, furniture: proceduralFurniture };
  inkClimbs(input, createOpList());
  return {
    steps: pen.calls.filter((c) => c.stroke.id.startsWith("climb:")),
    walls: pen.calls.filter((c) => c.stroke.id.startsWith("retain:")),
  };
}

describe("inkClimbs", () => {
  it("steps the roads that go up a slope and walls the ones that run along it", () => {
    // The test town has roads running both ways, so one tilt gives both.
    const { steps, walls } = drawn(0.4, 0);
    expect(steps.length).toBeGreaterThan(0);
    expect(walls.length).toBeGreaterThan(0);
  });

  it("draws neither on a gentle slope, nor outside hill country", () => {
    // Bug: every road of a flat town striped, or a lowland town redrawn by the ground beside its river.
    expect(drawn(0.1, 0.1)).toEqual({ steps: [], walls: [] });
    expect(drawn(0.4, 0.4, false)).toEqual({ steps: [], walls: [] });
  });
});
