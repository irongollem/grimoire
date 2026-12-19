/*
 * A stroke moves nothing outside its reach, at every population (#1456): the cases found on seed 7. brushTown.test.ts
 * holds what stands on the paint itself; strokeLocalityEast/West hold the other seeds.
 */
import { describe, expect, it, vi } from "vitest";
import { pondsBesideGreatRoad, roadsWithLongSteps, stroke, town } from "@/mapwright/lib/town/strokeKit";
import { strokePromises } from "@/mapwright/lib/town/strokeSuite";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const forest = () => [stroke(7, "forest", 30, [-300, 200], [-270, 220])];

strokePromises([
  { name: "a forest patch, seed 7", seed: 7, marks: forest },
  // Bug: a keep (seed 7, 481_-147) gone, because the kind re-sited inside the paint replaced the far one.
  { name: "a cleared patch beside the keep, seed 7", seed: 7, marks: () => [stroke(7, "clear", 40, [100, -120], [140, -100])] },
  // Bug: the road's whole span between the two ponds replaced by a chord through 14 houses.
  { name: "two small ponds beside one great road, seed 7", seed: 7, marks: () => pondsBesideGreatRoad(7) },
]);

describe("the streets of a painted town", { timeout: 60_000 }, () => {
  it("lay no straight chord across a forest patch the paint made, where the plain town has none", () => {
    // Bug: seed 7's street st-402_478_-425_489 went straight through the patch as one 182 m step, 16 to 101 m past the brush.
    const plain = roadsWithLongSteps(town(7), 120);
    expect(roadsWithLongSteps(town(7, forest()), 120).filter((id) => !plain.includes(id))).toEqual([]);
  });
});
