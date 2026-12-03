import { describe, expect, it } from "vitest";
import { belongingsText, MAX_BELONGINGS } from "./belongings.ts";

describe("belongingsText", () => {
  // Bug caught: a character with empty pockets told nothing about them, so it handed over a honey cake the scene
  // only mentioned (blind test, 3 Dec 2026); and a spent thing (quantity 0) still counted as carried.
  it("says outright that a character with nothing on record, or only spent things, carries nothing", () => {
    for (const things of [[], [{ name: "Healing salve", quantity: 0 }]]) {
      const text = belongingsText(things);
      expect(text).toMatch(/: nothing\./);
      expect(text).not.toContain("Healing salve");
    }
  });

  // Bug caught: the count dropped, so a character with three doses believes it has one; or "(1)" on every line.
  it("names each thing, with its count when more than one", () => {
    const text = belongingsText([
      { name: "Workshop Keys", quantity: 1 },
      { name: "Healing salve", quantity: 3 },
    ]);
    expect(text).toContain("- Workshop Keys\n");
    expect(text).toContain("- Healing salve (3)");
    expect(text).not.toContain("Workshop Keys (1)");
  });

  // Bug caught: a merchant's whole stock poured into every call.
  it("tells at most the limit and counts the rest", () => {
    const many = Array.from({ length: MAX_BELONGINGS + 4 }, (_, i) => ({ name: `Thing ${i + 1}`, quantity: 1 }));
    const text = belongingsText(many);
    expect(text).toContain(`- Thing ${MAX_BELONGINGS}`);
    expect(text).not.toContain(`- Thing ${MAX_BELONGINGS + 1}\n`);
    expect(text).toContain("and 4 more things");
  });
});
