/*
 * A stroke moves nothing outside its reach, at every population (#1456): the cases found on seed 13.
 */
import { vi } from "vitest";
import { stroke } from "@/mapwright/lib/town/strokeKit";
import { strokePromises } from "@/mapwright/lib/town/strokeSuite";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

strokePromises([
  // Bug: a hill dammed the main river into two pieces and `ground.side` read only the near piece, so every field,
  // wood and tree a kilometre away on that side flipped (5 fields, 1,185 wood trees, 16 lone trees).
  { name: "a hill, seed 13", seed: 13, marks: () => [stroke(13, "high", 80, [-260, 260], [-240, 280])] },
  // Beside the middle of the town, where it can cut the main river or take the market.
  { name: "a cliff beside the middle, seed 13", seed: 13, marks: () => [stroke(13, "cliff", 40, [-200, -150], [-150, -180])] },
]);
