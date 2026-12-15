import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildBookSql,
  DraftError,
  escapeSql,
  findMigration,
  GENERATED_MARKER,
  rewriteMigration,
  stableId,
} from "./frame.mjs";

const book = { key: "grimoire-test", title: "Grimoire Test", publisher: "Dungeon Grimoire", copyright: "Original. It's ours.", sortOrder: 120 };
const spec = {
  book,
  idPrefix: "grimoire_test",
  table: "library_things",
  parse: (text: string, file: string, id: string) => {
    if (text.trim() === "") throw new DraftError(file, 1, "empty");
    return { id, text: text.trim() };
  },
  upsertSql: (row: { id: string; text: string }) => `upsert ${row.id} '${escapeSql(row.text)}';`,
};
const file = (name: string, text = "x") => ({ file: name, text });

describe("stable ids", () => {
  it("come from the file stem, hyphens as underscores", () => {
    expect(stableId("grimoire_test", "old-weald.md")).toBe("grimoire_test_old_weald");
  });
});

describe("buildBookSql", () => {
  // Bug caught: output that depends on directory order, so two runs (or two machines) write different migrations.
  it("is byte-identical for the same input, whatever order the files arrive in", () => {
    const a = buildBookSql(spec, [file("b.md"), file("a.md")]);
    expect(buildBookSql(spec, [file("a.md"), file("b.md")])).toBe(a);
  });

  // Bug caught: the book row never updated, so a changed notice never reaches a database that has the book.
  it("upserts the book row, with an apostrophe doubled", () => {
    const sql = buildBookSql(spec, [file("a.md")]);
    expect(sql).toContain("insert into public.content_sources");
    expect(sql).toContain("on conflict (key) do update set");
    expect(sql).toContain("'Original. It''s ours.'");
  });

  // Bug caught: a prune that reaches another book's rows, or misses the deleted draft's row.
  it("prunes this book's rows that no file makes, and nothing else", () => {
    const sql = buildBookSql(spec, [file("a.md"), file("b-c.md")]);
    expect(sql).toContain(
      "delete from public.library_things\n where source = 'grimoire-test' and id <> all (array['grimoire_test_a', 'grimoire_test_b_c']::text[]);",
    );
    expect(sql.indexOf("upsert grimoire_test_a")).toBeLessThan(sql.indexOf("delete from"));
  });

  it("runs the hooks between upsert and prune, handing the prune's own subquery to the clean-up", () => {
    const sql = buildBookSql(
      { ...spec, afterUpsertSql: () => "AFTER;", beforePruneSql: (removed: string) => `BEFORE ${removed};` },
      [file("a.md")],
    );
    expect(sql.indexOf("AFTER;")).toBeLessThan(sql.indexOf("BEFORE select id from public.library_things"));
    expect(sql.indexOf("BEFORE")).toBeLessThan(sql.indexOf("delete from"));
  });

  // Bug caught: two files making one row, the second silently replacing the first.
  it.each([["a-b.md", "a_b.md"]])("refuses %s and %s, which make one id", (one, other) => {
    expect(() => buildBookSql(spec, [file(one), file(other)])).toThrow(/also made by/);
  });

  it("lets a parser's failure through with its file and line", () => {
    expect(() => buildBookSql(spec, [file("a.md", " ")])).toThrow("a.md:1: empty");
  });
});

describe("writing the migration", () => {
  function dir() {
    return mkdtempSync(join(tmpdir(), "content-books-"));
  }

  // Bug caught: Mode 1 overwriting a migration somebody wrote by hand (or another book's).
  it("rewrites a file it generated and refuses one it did not", () => {
    const d = dir();
    const mine = join(d, "20260101000000_x_content.sql");
    writeFileSync(mine, `${GENERATED_MARKER} old\nold`);
    rewriteMigration(mine, "tool", "new sql;\n");
    expect(readFileSync(mine, "utf8")).toContain("new sql;");
    expect(readFileSync(mine, "utf8").startsWith(GENERATED_MARKER)).toBe(true);
    const theirs = join(d, "20260101000001_y_content.sql");
    writeFileSync(theirs, "create table t ();");
    expect(() => rewriteMigration(theirs, "tool", "x")).toThrow(/refusing to overwrite/);
    expect(readFileSync(theirs, "utf8")).toBe("create table t ();");
  });

  // Bug caught: Mode 1 picking whichever migration it found first, or silently none.
  it("finds exactly one migration by its suffix", () => {
    const d = dir();
    mkdirSync(d, { recursive: true });
    expect(() => findMigration(d, "_x_content.sql")).toThrow(/found 0/);
    writeFileSync(join(d, "1_x_content.sql"), "");
    expect(findMigration(d, "_x_content.sql")).toBe(join(d, "1_x_content.sql"));
    writeFileSync(join(d, "2_x_content.sql"), "");
    expect(() => findMigration(d, "_x_content.sql")).toThrow(/found 2/);
  });
});
