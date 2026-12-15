import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ITEM_LINKS } from "./itemLinks.mjs";
import { buildSql, DEFAULT_DRAFTS, parseTable, readDrafts } from "./build-migration.mjs";

// The maintainer's real drafts live outside the repo, so CI does not have them: the test says so and skips. On their
// machine it is the check that an edit left every file buildable, and any failure names the file and line (an
// unreadable line, a creature mark the library does not hold, a second mark in one entry).
const here = existsSync(DEFAULT_DRAFTS);

describe.skipIf(!here)(here ? "the real table drafts" : `the real table drafts (skipped: ${DEFAULT_DRAFTS} is absent)`, () => {
  it("every table parses: a title, a use, numbered entries, every creature mark a library creature", () => {
    const files = readDrafts(DEFAULT_DRAFTS);
    expect(files.length).toBe(23);
    for (const { file, text } of files) {
      expect(parseTable(text, file).entries.length, file).toBeGreaterThan(0);
    }
  });

  it("links every wilderness creature to one library monster, never two to an entry", () => {
    const linked = readDrafts(DEFAULT_DRAFTS)
      .filter(({ file }) => file.startsWith("wilderness-"))
      .flatMap(({ file, text }) => parseTable(text, file).entries)
      .filter((e) => e.ref);
    expect(linked.length).toBeGreaterThan(0);
    for (const e of linked) expect(e.ref?.id, e.label).toMatch(/^srd_/);
  });

  // Bug caught: a shop kind edited so its marks stop resolving (or no longer leave the stock the maintainer expects), caught at build and not on a player's shop.
  it("stocks the shop kinds that have honest wares with library items, at most five and all in the link table", () => {
    const file = readDrafts(DEFAULT_DRAFTS).find((f) => f.file === "shop-kinds.md");
    const entries = parseTable(file?.text ?? "", "shop-kinds.md").entries;
    const stocked = entries.filter((e) => e.stock);
    expect(stocked.length).toBeGreaterThanOrEqual(12);
    const known = new Set(ITEM_LINKS.values());
    for (const e of stocked) {
      expect(e.stock?.length, e.label).toBeLessThanOrEqual(5);
      for (const key of e.stock ?? []) expect(known.has(key), `${e.label}: ${key}`).toBe(true);
    }
    expect(entries.find((e) => e.label.startsWith("Chandler"))?.stock).toEqual(["candle", "rope_hempen_50_feet", "oil_flask"]);
  });

  it("builds the whole book's SQL", () => {
    expect(buildSql(readDrafts(DEFAULT_DRAFTS))).toContain("grimoire_tables_");
  });
});
