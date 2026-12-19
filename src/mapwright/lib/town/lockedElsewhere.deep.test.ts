/*
 * Locked blocks under another recipe (#1456): a lock holds its content under another seed and other sliders without
 * breaking the model round it.
 */

import { describe, expect, it, vi } from "vitest";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { lockBlock } from "@/mapwright/lib/town/locks";
import { NEVER, type TownRecipe } from "@/mapwright/public/town";
import { onFlat, held, neighbours, holds, holdsAll, NAMED, namedBlocks } from "@/mapwright/lib/town/lockTestKit";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

describe("a lock under another recipe", { timeout: 60_000 }, () => {
  const source = onFlat();
  const pair = neighbours(source).map((b) => lockBlock(source, b.id));
  const other: Partial<TownRecipe> = { seed: 11, sprawl: 0.8, fortification: 0.2, order: 0.9 };

  it.each([["another seed and sliders", other]])("holds a temple, a wall and named streets entire, names, wall pieces and trees too (%s)", (_name, change) => {
    // Bug: a locked dedication or street name that follows the seed, or a wall that goes through the block unlocked.
    const named = onFlat({ seed: NAMED });
    const [one, two] = namedBlocks(named).map((b) => lockBlock(named, b.id));
    const locks = [one, two];
    expect(locks.every((lock) => lock.walls.length > 0 && Object.keys(lock.names).length > 0)).toBe(true);
    const model = onFlat({ ...change, locks });
    for (const lock of locks) holdsAll(lock, model);
    // The names are the ones the original had, not what the new seed would say.
    const temple = Object.entries(one.names).find(([id]) => id.startsWith("landmark:temple"));
    if (!temple) throw new Error("no temple name");
    expect(model.labels.find((l) => l.id === temple[0])?.texts).toEqual(temple[1]);
    expect(onFlat({ ...change, locks: [] }).labels.find((l) => l.id === temple[0])?.texts).not.toEqual(temple[1]);
    expect(model.labels.map((l) => l.id)).toEqual([...new Set(model.labels.map((l) => l.id))]);
  });

  it("lets a DM rename after locking: recipe names win over locked ones", () => {
    // Bug: a locked name that cannot be renamed again.
    const named = onFlat({ seed: NAMED });
    const lock = namedBlocks(named).map((b) => lockBlock(named, b.id))[0];
    const [id] = Object.keys(lock.names).filter((k) => k.startsWith("landmark:temple"));
    expect(onFlat({ locks: [lock], names: { [id]: "My Temple" } }).labels.find((l) => l.id === id)?.texts.every((t) => t.text === "My Temple")).toBe(true);
  });

  it("holds two neighbours exactly and leaves a sound model", () => {
    // Bug: a locked block regrown, built over, or a lot left naming a road that was cut away.
    const model = onFlat({ ...other, locks: pair });
    for (const lock of pair) holds(lock, model);
  });

  it("can be locked again without a second suffix", () => {
    // Bug: ids growing "@lock@lock", or a relock that loses the block.
    const first = onFlat({ ...other, locks: [pair[0]] });
    const block = first.blocks.find((b) => b.locked && b.gone >= NEVER && held(b.ring, first).length > 0);
    if (!block) throw new Error("no locked block");
    const again = lockBlock(first, block.id);
    holds(again, onFlat({ ...other, locks: [again] }));
  });

  it("holds a landmark and its date", () => {
    // Bug: a locked temple moved by the seed, or a second one beside it.
    const block = source.blocks.find(
      (b) => b.gone >= NEVER && source.landmarks.some((l) => l.kind === "temple" && pointInRing(b.ring, ...l.at)),
    );
    if (!block) throw new Error("no block with the temple");
    const lock = lockBlock(source, block.id);
    const model = onFlat({ ...other, locks: [lock] });
    holds(lock, model);
    expect(model.landmarks.filter((l) => l.kind === "temple").map((l) => l.id)).toEqual(
      lock.landmarks.filter((l) => l.kind === "temple").map((l) => l.id),
    );
  });

});
