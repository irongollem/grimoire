import { describe, expect, it } from "vitest";
import { attunementText } from "./attunementText";

describe("attunementText", () => {
  // Bug caught: the panel read "Requires attunement requires attunement by a spellcaster" for every Open5e item.
  it("says the phrase once when the requirement already holds it", () => {
    expect(attunementText("requires attunement by a spellcaster")).toBe("Requires attunement by a spellcaster");
  });

  it("puts a bare condition after the words, and says just the words with none", () => {
    expect(attunementText("by a cleric")).toBe("Requires attunement by a cleric");
    expect(attunementText(null)).toBe("Requires attunement");
    expect(attunementText("  ")).toBe("Requires attunement");
  });
});
