import { describe, expect, it } from "vitest";
import { fallsAt } from "@/mapwright/lib/ink/decline";
import { harmOf, hurtOf } from "@/mapwright/lib/ink/harm";
import { middle, rect, scar } from "@/mapwright/lib/ink/harmTestKit";
import { generateTown } from "@/mapwright/lib/town/generate";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { lockRing } from "@/mapwright/lib/town/locks";
import type { Decline } from "@/mapwright/public/ink";

const RECIPE = { seed: 7, strokes: [], pins: [], population: 2600, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5, locks: [] };
const SHARES = { waning: 0.2, ruined: 0.62, abandoned: 0.92 } as Record<Decline, number>;

describe("fire and flood on a grown town", () => {
  const model = generateTown(RECIPE);

  it.each(["fire", "flood"] as const)("%s: about the step's share is hurt or falls", (cause) => {
    // Bug: the share counted over other houses than those that stand (all ever built, or the landmarks too).
    const standing = model.buildings.filter((b) => b.born <= 1);
    for (const decline of ["waning", "ruined", "abandoned"] as const) {
      const harm = harmOf(model, 1, { decline, cause })!;
      const gone = standing.filter((b) => hurtOf(harm, b.id, middle(b)) || fallsAt(decline, { cause, harm }, b.id, 0, ...middle(b)));
      expect(Math.abs(gone.length / standing.length - SHARES[decline])).toBeLessThan(0.08);
    }
  });

  it("keeps a painted locked quarter's fate through three other seeds", () => {
    // Bug: a house's fate following its place in the list or the town around it, not its id and where it stands.
    const [cx, cy] = [model.centre[0], model.centre[1]];
    const ring = rect(cx - 90, cy - 90, cx + 90, cy + 90);
    const lock = lockRing(model, "quarter", ring);
    const scars = [scar("burned", [[cx, cy]], 200)];
    const fates = [8, 9, 10].map((seed) => {
      const rolled = generateTown({ ...RECIPE, seed, locks: [lock] });
      const harm = harmOf(rolled, 1, { decline: "waning", cause: "fire", scars })!;
      return rolled.buildings
        .filter((b) => b.born <= 1 && pointInRing(ring, ...middle(b)))
        .map((b) => `${b.id}:${hurtOf(harm, b.id, middle(b))}`)
        .sort();
    });
    expect(fates[0].length).toBeGreaterThan(20);
    expect(fates[0].some((f) => f.endsWith(":scorched"))).toBe(true);
    expect(fates[1]).toEqual(fates[0]);
    expect(fates[2]).toEqual(fates[0]);
  }, 120_000);
});
