import { describe, expect, it } from "vitest";
import { correctedItemText } from "./open5eErrata";

const PREAMBLE = "An Ioun stone is named after Ioun.\\n\\nA stone has AC 24.\\n\\n";
const UPSTREAM =
  PREAMBLE + "**_Fortitude (Very Rare)_**. Your Constitution score increases by 2, to a maximum of 20, while this pink rhomboid orbits your head.";

describe("correctedItemText (#1404)", () => {
  // Bug caught: a re-import wrote Open5e's Fortitude paragraph back over the Absorption stone, and the rules pass read a
  // +2 Constitution into a stone that should cancel spells.
  it("gives Open5e's Absorption record the Absorption stone's text, keeping the shared preamble", () => {
    const text = correctedItemText("srd_ioun-stone-absorption", UPSTREAM);
    expect(text.startsWith(PREAMBLE)).toBe(true);
    expect(text).toContain("**_Absorption (Very Rare)_**. While this pale lavender ellipsoid orbits your head");
    expect(text).toContain("Once the stone has canceled 20 levels of spells");
    expect(text).not.toContain("Constitution score");
  });

  it("leaves the text alone once Open5e has fixed it (the wrong passage is no longer there)", () => {
    const fixed = PREAMBLE + "**_Absorption (Very Rare)_**. Something Open5e now says.";
    expect(correctedItemText("srd_ioun-stone-absorption", fixed)).toBe(fixed);
  });

  it("never touches another record, even one with the same words", () => {
    expect(correctedItemText("srd_ioun-stone-strength", UPSTREAM)).toBe(UPSTREAM);
  });
});
