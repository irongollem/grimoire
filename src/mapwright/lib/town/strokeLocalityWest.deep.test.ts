/*
 * A stroke moves nothing outside its reach, at every population (#1456): the cases found on seed 21.
 */
import { vi } from "vitest";
import { pondsBesideGreatRoad, stroke } from "@/mapwright/lib/town/strokeKit";
import { strokePromises } from "@/mapwright/lib/town/strokeSuite";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

strokePromises([
  { name: "a brook, seed 21", seed: 21, marks: () => [stroke(21, "river", 3, [120, -300], [100, -60], [140, 240])] },
  // Bug: the road's far vertices lost between the two ponds.
  { name: "two small ponds beside one great road, seed 21", seed: 21, marks: () => pondsBesideGreatRoad(21) },
  {
    name: "two strokes, one reaching what the other reaches, seed 21",
    seed: 21,
    marks: () => [stroke(21, "water", 25, [280, -200], [300, -185]), stroke(21, "water", 20, [330, -140], [350, -120])],
  },
]);
