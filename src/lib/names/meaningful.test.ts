import { describe, expect, it } from "vitest";
import { buildNames, swapPart } from "./meaningful";
import type { NameCulture, NamePart } from "./types";

const s = (text: string): NamePart => ({ text, slot: "start", concept: text });
const e = (text: string): NamePart => ({ text, slot: "end", concept: text });
const rich: NameCulture = {
  id: "r",
  name: "R",
  patterns: ["given_short", "given_compound", "family", "given_family"],
  parts: [s("bran"), s("tal"), s("mor"), s("ash"), e("wick"), e("hild"), e("dor"), e("ley")],
};

describe("buildNames", () => {
  it("is deterministic for a seed and varies across seeds", () => {
    const a = buildNames(rich, { kind: "given", count: 5, seed: 7 }).map((n) => n.text);
    expect(buildNames(rich, { kind: "given", count: 5, seed: 7 }).map((n) => n.text)).toEqual(a);
    expect(buildNames(rich, { kind: "given", count: 5, seed: 8 }).map((n) => n.text)).not.toEqual(a);
  });
  // Bug caught: Both yielding only two-word names (or only one-word), so a mixed list never appeared.
  it("Both mixes one-word and two-word names; full is always two words", () => {
    const wordCount = (kind: "both" | "full") => buildNames(rich, { kind, count: 60, seed: 4 }).map((n) => n.words.length);
    expect(new Set(wordCount("both"))).toEqual(new Set([1, 2]));
    expect(wordCount("full").every((n) => n === 2)).toBe(true);
  });
  it("keeps names unique within a batch", () => {
    const names = buildNames(rich, { kind: "both", count: 30, seed: 1 }).map((n) => n.text.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });
  it("skips names in avoid", () => {
    const first = buildNames(rich, { kind: "given", count: 20, seed: 3 });
    const avoid = new Set(first.map((n) => n.text.toLowerCase()));
    const again = buildNames(rich, { kind: "given", count: 20, seed: 3, avoid });
    expect(again.every((n) => !avoid.has(n.text.toLowerCase()))).toBe(true);
  });
  it("returns fewer rather than looping when the culture runs dry", () => {
    const tiny: NameCulture = { id: "t", name: "T", patterns: ["given_compound"], parts: [s("a"), e("b")] };
    expect(buildNames(tiny, { kind: "given", count: 5, seed: 1 }).map((n) => n.text)).toEqual(["Ab"]);
    expect(buildNames(tiny, { kind: "given", count: 5, seed: 1, avoid: new Set(["ab"]) })).toEqual([]);
  });
  it("builds only names the pattern shapes allow, with the parts recorded", () => {
    const [n] = buildNames({ ...rich, patterns: ["given_family"] }, { kind: "both", count: 1, seed: 2 });
    expect(n.words.map((w) => w.parts.map((p) => p.slot))).toEqual([["start"], ["start", "end"]]);
  });
  it("yields no names for a culture that can build none", () => {
    expect(buildNames({ ...rich, parts: [] }, { kind: "given", count: 3, seed: 1 })).toEqual([]);
  });
});

describe("swapPart", () => {
  const [name] = buildNames(rich, { kind: "given", count: 1, seed: 11 });
  it("replaces exactly one part with another of the same slot and a different text", () => {
    for (let seed = 0; seed < 20; seed++) {
      const out = swapPart(name, rich, { word: 0, part: 0 }, seed);
      if (out.engine !== "parts") throw new Error("engine");
      const before = name.words[0].parts[0];
      const after = out.words[0].parts[0];
      expect(after.slot).toBe(before.slot);
      expect(after.text).not.toBe(before.text);
      expect(out.words[0].parts.slice(1)).toEqual(name.words[0].parts.slice(1));
      expect(out.text).not.toBe(name.text);
    }
  });
  it("leaves the name unchanged when the slot has no alternative", () => {
    const one: NameCulture = { id: "o", name: "O", patterns: ["given_short"], parts: [s("solo")] };
    const [n] = buildNames(one, { kind: "given", count: 1, seed: 1 });
    expect(swapPart(n, one, { word: 0, part: 0 }, 1)).toBe(n);
  });
  it("leaves the name unchanged when every result is in avoid", () => {
    const two: NameCulture = { id: "o", name: "O", patterns: ["given_short"], parts: [s("aa"), s("bb")] };
    const [n] = buildNames(two, { kind: "given", count: 1, seed: 1 });
    const other = n.text === "Aa" ? "bb" : "aa";
    expect(swapPart(n, two, { word: 0, part: 0 }, 1, new Set([other]))).toBe(n);
  });
});
