import { describe, expect, it } from "vitest";
import { createRng } from "./rng";

// The canonical mulberry32 from Tommy Ettinger's published reference (the form src/lib/inkSeep.ts used before it
// took the shared kernel), written out here so the kernel is held to the exact sequence stored visuals depend on.
function referenceMulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("createRng", () => {
  // Fails if the kernel's algorithm drifts from mulberry32: seeded pictures, ink seeps and notice-board scatter
  // would all quietly change shape for stored work.
  it.each([0, 1, 42, 0xdeadbeef, 0xffffffff, 2166136261])("matches the reference sequence for seed %i", (seed) => {
    const ours = createRng(seed);
    const ref = referenceMulberry32(seed);
    for (let i = 0; i < 200; i++) expect(ours()).toBe(ref());
  });

  it("pins the first values for seed 1", () => {
    const rand = createRng(1);
    expect([rand(), rand(), rand()]).toEqual([...Array(3)].map(((r) => () => r())(referenceMulberry32(1))));
  });

  it("replays the same sequence for the same seed and differs between seeds", () => {
    expect(createRng(7)()).toBe(createRng(7)());
    expect(createRng(7)()).not.toBe(createRng(8)());
  });
});
