import { describe, expect, it } from "vitest";
import { HABITATS } from "@/lib/names/biome";
import { BOOK_TABLE } from "./tablesBook";

describe("BOOK_TABLE", () => {
  // Bug caught: a habitat's wilderness table keyed to another habitat's file, so a desert road met arctic wolves.
  it("names one wilderness table per habitat, by the habitat", () => {
    expect(Object.keys(BOOK_TABLE.wilderness).sort()).toEqual([...HABITATS].sort());
    for (const habitat of HABITATS) expect(BOOK_TABLE.wilderness[habitat]).toBe(`grimoire_tables_wilderness_${habitat}`);
  });

  // Bug caught: an id off the build script's rule (stem, hyphens to underscores): the roll would find no table.
  it("spells the tavern and shop tables as their draft stems", () => {
    expect([BOOK_TABLE.tavernNameFirst, BOOK_TABLE.tavernNameSecond, BOOK_TABLE.tavernFeatures, BOOK_TABLE.shopKinds, BOOK_TABLE.shopQuirks]).toEqual([
      "grimoire_tables_tavern_name_first",
      "grimoire_tables_tavern_name_second",
      "grimoire_tables_tavern_features",
      "grimoire_tables_shop_kinds",
      "grimoire_tables_shop_quirks",
    ]);
  });
});
