import { describe, expect, it } from "vitest";
import { CEILING_DB, CUTS, voiceChain } from "./map-table-voice.ts";

describe("the Map Table voice cut", () => {
  it("plays every second of the take exactly once, in shot order", () => {
    // A gap would lose a word and an overlap would say one twice; the pieces must join where the previous one ends.
    expect(CUTS[0]?.from).toBe(0);
    for (let i = 1; i < CUTS.length; i++) expect(CUTS[i]?.from).toBe(CUTS[i - 1]?.to);
    expect(CUTS[CUTS.length - 1]?.to).toBeNull();
  });

  it("limits at the ceiling the maintainer set, in linear terms", () => {
    expect(voiceChain(0)).toContain(`limit=${(10 ** (CEILING_DB / 20)).toFixed(3)}`);
  });
});
