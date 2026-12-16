import { describe, expect, it } from "vitest";
import { cultureFromTable } from "./useNameCultures";

const table = (over: object) => ({ id: "t", name: "Coastal", name_patterns: ["family"], entries: [], ...over }) as Parameters<typeof cultureFromTable>[0];

describe("cultureFromTable", () => {
  // Bug caught: an ordinary roll table offered as a culture, its entries read as name parts.
  it("is null for a table with no name patterns", () => {
    expect(cultureFromTable(table({ name_patterns: null }))).toBeNull();
  });

  // Bug caught: an entry with no slot becoming a part (the engine would place it at neither end), or a blank label becoming ""-part.
  it("keeps only entries with a slot and a text, trimmed", () => {
    const culture = cultureFromTable(
      table({
        entries: [
          { label: " gull ", slot: "start", concept: " bird " },
          { label: "wick", slot: "end" },
          { label: "orphan", concept: "none" },
          { label: "  ", slot: "start", concept: "blank" },
        ],
      }),
    );
    expect(culture?.parts).toEqual([
      { text: "gull", slot: "start", concept: "bird" },
      { text: "wick", slot: "end", concept: "" },
    ]);
  });

  // Bug caught: a pattern id the engine does not know reaching it and crashing the shape lookup.
  it("drops pattern ids outside the fixed vocabulary", () => {
    expect(cultureFromTable(table({ name_patterns: ["family", "haiku"] }))?.patterns).toEqual(["family"]);
  });
});
