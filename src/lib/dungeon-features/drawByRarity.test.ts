import { describe, expect, it } from "vitest";
import { createRng } from "@/lib/rng";
import type { Item } from "@/types/item.types";
import { drawByRarity } from "./drawByRarity";

const item = (id: string, rarity: string, item_type = "wondrous") => ({ id, rarity, item_type }) as Pick<Item, "id" | "rarity" | "item_type">;
const POOL = [item("a", "rare"), item("b", "rare"), item("c", "rare", "weapon"), item("d", "common"), item("a@sword", "rare")];

describe("drawByRarity", () => {
  // Bug caught: an item of another rarity drawn, or a composed `entry@base` counted as a second candidate.
  it("draws only entries of the rarity, never a composed copy", () => {
    const seen = new Set(Array.from({ length: 60 }, (_, seed) => drawByRarity(POOL, "rare", createRng(seed))?.id));
    expect([...seen].sort()).toEqual(["a", "b", "c"]);
  });

  // Bug caught: the type filter ignored, so a weapon entry could drop a wondrous item.
  it("keeps to the type when one is given", () => {
    const seen = new Set(Array.from({ length: 30 }, (_, seed) => drawByRarity(POOL, "rare", createRng(seed), "weapon")?.id));
    expect([...seen]).toEqual(["c"]);
  });

  // Bug caught: an empty match drawing undefined (a crash later) instead of null, which the caller reports as "nothing matched".
  it("is null when the pool holds none", () => {
    expect(drawByRarity(POOL, "legendary", createRng(1))).toBeNull();
    expect(drawByRarity([], "rare", createRng(1))).toBeNull();
  });

  // Bug caught: the draw reading Math.random, so a seeded hoard rerolled on every render.
  it("is a pure function of the pool and the generator", () => {
    expect(drawByRarity(POOL, "rare", createRng(7))).toEqual(drawByRarity(POOL, "rare", createRng(7)));
  });

  // Bug caught: an rng at its top end (just under 1) indexing past the last match.
  it("stays inside the matches at the edges of the generator", () => {
    expect(drawByRarity(POOL, "rare", () => 0)?.id).toBe("a");
    expect(drawByRarity(POOL, "rare", () => 0.999999)?.id).toBe("c");
  });
});
