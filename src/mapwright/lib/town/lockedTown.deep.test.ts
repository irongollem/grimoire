/*
 * Locked blocks through the whole generator (#1456): a lock just taken changes nothing.
 */

import { describe, expect, it, vi } from "vitest";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { lockBlock } from "@/mapwright/lib/town/locks";
import { NEVER, type Block } from "@/mapwright/public/town";
import { recipe, onFlat, blocksOf, neighbours, marked, NAMED, namedBlocks } from "@/mapwright/lib/town/lockTestKit";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

describe("a lock just taken", { timeout: 60_000 }, () => {
  it.each([7])("changes nothing but the block's mark, one block or two neighbours (seed %i)", (seed) => {
    // Bug: a lock that reshuffles the town round it, or doubles the road two neighbours share.
    const model = onFlat({ seed });
    const blocks = blocksOf(model);
    const sets = [[blocks[blocks.length >> 1]], neighbours(model)];
    for (const set of sets) {
      const locks = set.map((b) => lockBlock(model, b.id));
      const again = onFlat({ seed, locks });
      expect(set.every((b) => again.blocks.find((x) => x.id === b.id)?.locked)).toBe(true);
      expect(again).toEqual(marked(model, locks));
    }
  });

  it("changes nothing, labels and wall pieces included, round a temple, a wall and named streets", () => {
    // Bug: a lock whose names or wall pieces differ from the generated ones even when nothing was changed.
    const model = onFlat({ seed: NAMED });
    const locks = namedBlocks(model).map((b) => lockBlock(model, b.id));
    expect(locks[0].walls.length).toBeGreaterThan(0);
    expect(Object.keys(locks[0].names).some((id) => id.startsWith("landmark:temple"))).toBe(true);
    expect(onFlat({ seed: NAMED, locks })).toEqual(marked(model, locks));
  });

  it("changes nothing round the landmarks and the square, on the town's own land", () => {
    // Bug: a locked landmark claimed twice, redated, or clearing the ground its neighbours already kept.
    const model = townFor(recipe());
    const inside = (b: Block) => model.landmarks.filter((l) => pointInRing(b.ring, ...l.at)).length;
    const block = model.blocks.filter((b) => b.gone >= NEVER && inside(b) > 0).sort((a, b) => inside(b) - inside(a))[0];
    const lock = lockBlock(model, block.id);
    expect(lock.landmarks.length).toBeGreaterThan(0);
    expect(townFor(recipe({ locks: [lock] }))).toEqual(marked(model, [lock]));
  });
});
