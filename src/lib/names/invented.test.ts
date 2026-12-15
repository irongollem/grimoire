import { describe, expect, it } from "vitest";
import { createRng } from "../rng";
import { buildInvented, inventWord, orderFor, trainChain } from "./invented";

const TRAINING = ["branwick", "talhild", "mordor", "ashley", "branley", "talwick", "morhild", "ashdor", "brandor", "talley"];

describe("trainChain / inventWord", () => {
  it("only invents within the length bounds", () => {
    const chain = trainChain(TRAINING, 2);
    for (let i = 0; i < 50; i++) {
      const w = inventWord(chain, createRng(i), { min: 4, max: 7 });
      if (w !== null) expect(w.length >= 4 && w.length <= 7).toBe(true);
    }
  });
  it("returns null when no word can fit the bounds", () => {
    expect(inventWord(trainChain(["ab"], 2), createRng(1), { min: 3, max: 12 })).toBeNull();
  });
  it("uses order 3 from 150 words", () => {
    expect(orderFor(149)).toBe(2);
    expect(orderFor(150)).toBe(3);
  });
});

describe("buildInvented", () => {
  it("never repeats a training word and is deterministic", () => {
    const a = buildInvented({ training: TRAINING, kind: "given", count: 10, seed: 5 });
    expect(a.length).toBeGreaterThan(0);
    expect(a.every((n) => !TRAINING.includes(n.words[0]))).toBe(true);
    expect(buildInvented({ training: TRAINING, kind: "given", count: 10, seed: 5 })).toEqual(a);
  });
  it("makes two words for both, one otherwise, tagged invented", () => {
    expect(buildInvented({ training: TRAINING, kind: "both", count: 3, seed: 1 }).every((n) => n.words.length === 2 && n.engine === "invented")).toBe(true);
    expect(buildInvented({ training: TRAINING, kind: "family", count: 3, seed: 1 }).every((n) => n.words.length === 1)).toBe(true);
  });
  it("skips avoided names and keeps the batch unique", () => {
    const first = buildInvented({ training: TRAINING, kind: "given", count: 8, seed: 2 });
    const avoid = new Set(first.map((n) => n.text.toLowerCase()));
    const next = buildInvented({ training: TRAINING, kind: "given", count: 8, seed: 2, avoid });
    expect(next.every((n) => !avoid.has(n.text.toLowerCase()))).toBe(true);
    const texts = next.map((n) => n.text);
    expect(new Set(texts).size).toBe(texts.length);
  });
  it("returns fewer, and terminates, when the chain cannot produce more", () => {
    expect(buildInvented({ training: ["brand"], kind: "given", count: 5, seed: 1 })).toEqual([]);
    expect(buildInvented({ training: ["brand", "brand", "brand"], kind: "given", count: 5, seed: 1 })).toEqual([]);
    expect(buildInvented({ training: [], kind: "given", count: 5, seed: 1 })).toEqual([]);
  });
});
