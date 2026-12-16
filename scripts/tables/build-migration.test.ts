import { describe, expect, it } from "vitest";
import { buildSql, escapeSql, parseTable, pruneSql, tableGroup, tableId } from "./build-migration.mjs";
import { ITEM_LINKS, ITEMS_WITH_BASES } from "./itemLinks.mjs";

/** A tiny table draft; `items` are the numbered entries' text, in order. */
function draft(items: string[] = ["Net-mender", "Lamplighter"], opts: { title?: string; use?: string | null } = {}): string {
  return [
    `# ${opts.title ?? "Occupations"}`,
    "",
    ...(opts.use === null ? [] : [`Use it for: ${opts.use ?? "the ordinary jobs a town might have."}`, ""]),
    ...items.map((item, i) => `${i + 1}. ${item}`),
    "",
  ].join("\n");
}

const many = (n: number) => Array.from({ length: n }, (_, i) => `Entry ${i + 1}`);

describe("the die", () => {
  // Bug caught: a 20-line table made weighted (or a 30-line one given a d30), so "Roll" and the sent question disagree with the book.
  it.each([4, 6, 8, 10, 12, 20, 100])("a table of exactly %i entries rolls its own die, one position each", (n) => {
    const table = parseTable(draft(many(n)), "t.md");
    expect(table.dice).toBe(`1d${n}`);
    expect(table.entries[n - 1]).toEqual({ label: `Entry ${n}`, min: n, max: n });
  });

  it.each([5, 24, 30, 61])("a table of %i entries is weighted: no die, weight 1 each", (n) => {
    const table = parseTable(draft(many(n)), "t.md");
    expect(table.dice).toBeNull();
    expect(table.entries[0]).toEqual({ label: "Entry 1", weight: 1, min: 1, max: 1 });
  });
});

describe("the heading and the use line", () => {
  it("keeps the heading as the name and the use as a capitalised description", () => {
    const table = parseTable(draft(["a", "b"], { title: "Weather, cold", use: "the day's weather." }), "weather-cold.md");
    expect(table.name).toBe("Weather, cold");
    expect(table.description).toBe("The day's weather.");
  });

  // Bug caught: a draft without a use line loading with an empty description in the library list.
  it("refuses a missing use line, a second title and a second use line, naming the line", () => {
    expect(() => parseTable(draft(["a"], { use: null }), "t.md")).toThrow(/t\.md:1: no `Use it for:` line/);
    expect(() => parseTable(`${draft(["a"])}# Again\n`, "t.md")).toThrow(/t\.md:\d+: a second title/);
    expect(() => parseTable(`# T\nUse it for: a\nUse it for: b\n1. x\n`, "t.md")).toThrow(/t\.md:3: a second `Use it for:` line/);
  });
});

describe("the numbered list", () => {
  // Bug caught: a skipped or repeated number silently shifting every later entry's position on a die.
  it("refuses a gap, naming the line", () => {
    expect(() => parseTable("# T\nUse it for: a\n\n1. a\n3. c\n", "t.md")).toThrow(/t\.md:5: the entry is numbered 3, expected 2/);
  });

  it("refuses an empty entry, an unreadable line and an empty table", () => {
    expect(() => parseTable("# T\nUse it for: a\n1. a\n2. \n", "t.md")).toThrow(/t\.md:4/);
    expect(() => parseTable("# T\nUse it for: a\n1. a\nsome prose\n", "t.md")).toThrow(/t\.md:4: cannot read this line/);
    expect(() => parseTable("# T\nUse it for: a\n", "t.md")).toThrow(/no numbered entries/);
  });

  // Bug caught: the same line twice, which a weighted table would roll at double the chance without anyone meaning it.
  it("refuses an entry that is in the table twice", () => {
    expect(() => parseTable(draft(["Net-mender", "Lamplighter", "Net-mender"]), "t.md")).toThrow(/t\.md:7: "Net-mender" is in the table twice \(first on line 5\)/);
  });

  it("leaves a {braces} placeholder as written", () => {
    expect(parseTable(draft(["They say {a local name} paid.", "b"]), "rumours.md").entries[0].label).toBe("They say {a local name} paid.");
  });
});

describe("a creature mark", () => {
  it("strips the brackets, keeps the prose and sets the entry's monster ref", () => {
    const table = parseTable(draft(["A [[Giant Crocodile]] sleeps there.", "b"]), "wilderness-swamp.md");
    expect(table.entries[0]).toEqual({
      label: "A Giant Crocodile sleeps there.",
      weight: 1, min: 1, max: 1,
      ref: { kind: "monster", id: "srd_srd_2024_giant_crocodile" },
    });
  });

  it("reads [[Name|text]] as the library creature Name shown as text", () => {
    const entry = parseTable(draft(["A pack of [[Winter Wolf|winter wolves]] follows.", "b"]), "t.md").entries[0];
    expect(entry.label).toBe("A pack of winter wolves follows.");
    expect(entry.ref).toEqual({ kind: "monster", id: "srd_srd_2024_winter_wolf" });
  });

  it("matches the name in any case", () => {
    expect(parseTable(draft(["[[hill giant]]", "b"]), "t.md").entries[0].ref?.id).toBe("srd_srd_2024_hill_giant");
  });

  // Bug caught: a typo in a mark quietly loading an entry with no picture (or a ref to a creature that does not exist).
  it("refuses a creature the link table does not hold, naming the file and line", () => {
    expect(() => parseTable(draft(["a", "A [[Mountain Lion]] watches."]), "wilderness-hills.md")).toThrow(
      /wilderness-hills\.md:6: "Mountain Lion" is not a creature in scripts\/tables\/creatureLinks\.mjs/,
    );
  });

  // Bug caught: two links in one entry, where the second would be dropped without a word and the DM would not know which one opens.
  it("refuses a second mark in one entry", () => {
    expect(() => parseTable(draft(["a", "[[Wolf|Wolves]] and a [[Brown Bear]]"]), "t.md")).toThrow(/t\.md:6: an entry may name one creature, this one marks 2/);
  });

  // Bug caught: a half-typed mark ("[[Wolf") reaching the library as literal brackets in the text.
  it("refuses an unclosed mark", () => {
    expect(() => parseTable(draft(["a", "A [[Wolf watches."]), "t.md")).toThrow(/t\.md:6: a creature mark is not closed/);
  });

  // Bug caught: ref written on a die table's entry without min/max, or dropped from a weighted one.
  it("keeps the ref on a die table's entry beside its range", () => {
    const items = many(12);
    items[3] = "[[Giant Crab|Giant crabs]] come ashore.";
    expect(parseTable(draft(items), "t.md").entries[3]).toEqual({
      label: "Giant crabs come ashore.", min: 4, max: 4, ref: { kind: "monster", id: "srd_srd_2024_giant_crab" },
    });
  });
});

describe("an item mark in the shop kinds", () => {
  const kinds = (...items: string[]) => parseTable(draft(["Filler: nothing", ...items], { title: "Shop kinds" }), "shop-kinds.md");

  // Bug caught: the brackets reaching the entry's text, or the stock keys coming out in another order than the draft's.
  it("strips every mark to its shown text and lists the items' keys in draft order", () => {
    const entry = kinds("Chandler: [[Candle|candles]], [[Rope, Hempen (50 feet)|rope]], [[Oil (flask)|lamp oil]], tallow, wicks").entries[1];
    expect(entry.label).toBe("Chandler: candles, rope, lamp oil, tallow, wicks");
    expect(entry.stock).toEqual(["candle", "rope_hempen_50_feet", "oil_flask"]);
    expect(entry.ref).toBeUndefined();
  });

  // Bug caught: the same item marked twice stocking one shop with two rows of it.
  it("lists an item once however often it is marked", () => {
    expect(kinds("X: [[Candle]], [[candle|more candles]]").entries[1].stock).toEqual(["candle"]);
  });

  it("leaves an entry with no mark with no stock", () => {
    expect(kinds("Glover: gloves, buckles").entries[1]).not.toHaveProperty("stock");
  });

  // Bug caught: a typo in a mark quietly loading a kind with fewer wares than the maintainer wrote.
  it("refuses an item the link table does not hold, naming the file and line", () => {
    expect(() => kinds("X: [[Candel|candles]]")).toThrow(/shop-kinds\.md:6: "Candel" is not an item in scripts\/tables\/itemLinks\.mjs/);
  });

  // Bug caught: a "+1 weapon" stocked with no base chosen, which the inventory could not show.
  it("refuses an item that is chosen with a base", () => {
    const links = { items: new Map([["sword of sharpness", "sword_of_sharpness"]]), based: ITEMS_WITH_BASES };
    expect(() => parseTable(draft(["X: [[Sword of Sharpness]]"], { title: "Shop kinds" }), "shop-kinds.md", links)).toThrow(/shop-kinds\.md:5: "Sword of Sharpness" is an item chosen with a base/);
  });

  it("refuses an unclosed mark", () => {
    expect(() => kinds("X: [[Candle candles")).toThrow(/shop-kinds\.md:6: an item mark is not closed/);
  });

  // Bug caught: the item link table being read for every table, so a creature mark in a wilderness draft resolves to nothing (or an item mark passes there).
  it("reads marks as creatures in every other table", () => {
    expect(() => parseTable(draft(["a", "[[Candle]]"]), "wilderness-swamp.md")).toThrow(/"Candle" is not a creature/);
  });

  // Bug caught: a link table entry that a shop could never stock (an item with a base) slipping in.
  it("keeps no item that comes with a base in the link table", () => {
    for (const [name, key] of ITEM_LINKS) expect(ITEMS_WITH_BASES.has(key), name).toBe(false);
  });
});

describe("the id and the tags", () => {
  it("builds the id from the file stem, hyphens to underscores (the ids tablesBook.ts names)", () => {
    expect(tableId("backstory-hooks.md")).toBe("grimoire_tables_backstory_hooks");
    expect(tableId("occupations.md")).toBe("grimoire_tables_occupations");
  });

  it("tags the book and a group: npc for the character tables, else the file's first word", () => {
    expect(tableGroup("occupations.md")).toBe("npc");
    expect(tableGroup("backstory-hooks.md")).toBe("npc");
    expect(tableGroup("weather-cold.md")).toBe("weather");
    expect(tableGroup("wilderness-swamp.md")).toBe("wilderness");
    expect(tableGroup("rumours.md")).toBe("rumours");
    expect(buildSql([{ file: "weather-cold.md", text: draft() }])).toContain("array['grimoire-tables', 'weather']::text[]");
  });
});

describe("the SQL", () => {
  it("doubles an apostrophe in the name, the description and the JSON", () => {
    expect(escapeSql("O'Neil")).toBe("O''Neil");
    const sql = buildSql([{ file: "t.md", text: draft(["The drover's mark", "b"], { title: "Drover's", use: "the drover's trade." }) }]);
    expect(sql).toContain("'Drover''s'");
    expect(sql).toContain("The drover''s trade.");
    expect(sql).toContain("The drover''s mark");
  });

  it("is the Grimoire Tables book, sorted after Grimoire Names, with its notice", () => {
    const sql = buildSql([{ file: "t.md", text: draft() }]);
    expect(sql).toContain("'grimoire-tables', 'Grimoire Tables', 'Dungeon Grimoire'");
    expect(sql).toContain("Nothing is taken from a published table.");
    expect(sql).toContain(", true, true, 112)");
    expect(sql).toContain("on conflict (id) do update");
  });

  it("gives the same output on two runs, whatever the file order", () => {
    const files = [{ file: "b.md", text: draft() }, { file: "a.md", text: draft() }];
    expect(buildSql(files)).toBe(buildSql([...files].reverse()));
  });

  // Bug caught: the id following the content (an edit to an entry minting a new row beside the old one).
  it("keeps a row's id when its entries change", () => {
    const a = buildSql([{ file: "quirks.md", text: draft(["x"]) }]);
    const b = buildSql([{ file: "quirks.md", text: draft(["y"]) }]);
    expect(a).not.toBe(b);
    expect(a).toContain("'grimoire_tables_quirks'");
    expect(b).toContain("'grimoire_tables_quirks'");
  });

  // Bug caught: a deleted draft leaving its table in the library for ever (or taking another book's rows with it).
  it("prunes only this book's rows whose draft is gone, after turning a {{table:}} token to one into (missing table)", () => {
    const sql = buildSql([{ file: "quirks.md", text: draft() }, { file: "voices.md", text: draft() }]);
    const del = sql.indexOf("delete from public.library_roll_tables");
    expect(sql.slice(del)).toContain("source = 'grimoire-tables' and id <> all (array['grimoire_tables_quirks', 'grimoire_tables_voices']");
    const tokens = sql.indexOf("(missing table)");
    expect(tokens).toBeGreaterThan(0);
    expect(tokens).toBeLessThan(del);
    expect(pruneSql("select 'x'::text")).toContain("replace(x.e ->> 'label', '{{table:' || r.id || '}}', '(missing table)')");
  });

  it("refuses two files that make one id, and an empty directory", () => {
    expect(() => buildSql([{ file: "old-weald.md", text: draft() }, { file: "old_weald.md", text: draft() }])).toThrow(/also made by/);
    expect(() => buildSql([])).toThrow(/no draft files/);
  });
});
