// Builds the SQL of the Grimoire Tables content migration (#1449) from the maintainer's table drafts, one markdown file per
// table. The drafts are not kept in the repo; this reads them from a directory. See README.md for the commands. The parts
// every content book shares (the book row, stable ids, upsert and prune, writing the migration, escaping) are
// scripts/content-books/frame.mjs; this file is only the tables format and the row it becomes.
//
// A table file: `# Name`, a `Use it for: ...` line, then a numbered list (`1. text`, counting up from 1). An entry may carry one
// creature mark, `[[Giant Crocodile]]` or `[[Giant Crocodile|a giant crocodile]]`: the mark is a library creature's name
// (scripts/tables/creatureLinks.mjs), the text after `|` (else the name) is what the entry reads, and the entry's `ref` is that
// creature. In shop-kinds.md the same marks name the items a shop stocks (several per entry, scripts/tables/itemLinks.mjs) and
// the entry's `stock` lists their conceptual keys. Anything it cannot read is an error with the file and line, never a guess: this output goes into the library
// every campaign can open.

import { fileURLToPath } from "node:url";
import { buildBookSql, DraftError, readDrafts as readFrameDrafts, runCli, sqlLiteral, sqlTextArray, stableId } from "../content-books/frame.mjs";
import { creatureId } from "./creatureLinks.mjs";
import { ITEM_LINKS, ITEMS_WITH_BASES } from "./itemLinks.mjs";

export { DraftError, escapeSql } from "../content-books/frame.mjs";

export const DEFAULT_DRAFTS = "/Users/jeffrey/Repositories/grimoire-designs/analog-generators/content/tables";
export const SOURCE = "grimoire-tables";
export const ID_PREFIX = "grimoire_tables";
const TOOL = "scripts/tables/build-migration.mjs";

/** The book the tables live in; the migration that first ships it writes its row, this keeps it current. */
export const BOOK = {
  key: SOURCE,
  title: "Grimoire Tables",
  publisher: "Dungeon Grimoire",
  copyright:
    "Original writing for Dungeon Grimoire, drafted with AI help and revised by hand over time. Nothing is taken from a published table.",
  sortOrder: 112,
};

/** Files in the drafts directory that are not tables. */
const NOT_TABLES = ["README.md"];

/** The dice a table may be rolled with when its entry count is exactly the die. Any other count is weighted. */
const DICE = [4, 6, 8, 10, 12, 20, 100];

/** The group tag of a table: the first word of its file stem (`weather-cold` is `weather`), unless it is listed here. */
const GROUP_BY_STEM = new Map([
  ["occupations", "npc"],
  ["quirks", "npc"],
  ["voices", "npc"],
  ["wants", "npc"],
  ["backstory-hooks", "npc"],
]);

const MARK = /\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g;

/** `grimoire_tables_<stem>`, the stem's hyphens turned to underscores. */
export function tableId(file) {
  return stableId(ID_PREFIX, file);
}

/** The group tag of a draft file. */
export function tableGroup(file) {
  const stem = file.replace(/\.md$/, "");
  return GROUP_BY_STEM.get(stem) ?? stem.split("-")[0];
}

/** The files whose marks name items the shop stocks, not one creature: the shop kinds. */
const STOCK_STEMS = new Set(["shop-kinds"]);

/** What a mark may name, per file: `{ items, based }` is the item link table and the keys that come with a base. */
const REAL_LINKS = { items: ITEM_LINKS, based: ITEMS_WITH_BASES };

/** One creature-table entry's text: the creature mark read, the brackets gone. */
function parseCreatureEntry(body, file, line) {
  const marks = [...body.matchAll(MARK)];
  if (body.replaceAll(MARK, "").match(/\[\[|\]\]/)) throw new DraftError(file, line, "a creature mark is not closed or is not [[Name]] / [[Name|text]]");
  if (marks.length > 1) throw new DraftError(file, line, `an entry may name one creature, this one marks ${marks.length}`);
  if (marks.length === 0) return { label: body };
  const [mark, name, shown] = marks[0];
  const id = creatureId(name);
  if (id === undefined) throw new DraftError(file, line, `"${name.trim()}" is not a creature in scripts/tables/creatureLinks.mjs (add it there once the library has it, or drop the mark)`);
  const text = (shown ?? name).trim();
  if (text === "") throw new DraftError(file, line, "a creature mark shows no text");
  return { label: body.replace(mark, text), ref: { kind: "monster", id } };
}

/** One shop-kind entry: every item mark read (several are fine), the brackets gone, `stock` the items' keys in draft order. */
function parseStockEntry(body, file, line, links) {
  if (body.replaceAll(MARK, "").match(/\[\[|\]\]/)) throw new DraftError(file, line, "an item mark is not closed or is not [[Name]] / [[Name|text]]");
  const stock = [];
  const label = body.replaceAll(MARK, (_mark, name, shown) => {
    const key = links.items.get(name.trim().toLowerCase());
    if (key === undefined) throw new DraftError(file, line, `"${name.trim()}" is not an item in scripts/tables/itemLinks.mjs (add it there once the library has it, or drop the mark)`);
    if (links.based.has(key)) throw new DraftError(file, line, `"${name.trim()}" is an item chosen with a base, which a shop cannot stock without the DM picking one`);
    const text = (shown ?? name).trim();
    if (text === "") throw new DraftError(file, line, "an item mark shows no text");
    if (!stock.includes(key)) stock.push(key);
    return text;
  });
  return stock.length === 0 ? { label } : { label, stock };
}

/**
 * One table file. The marks of a shop kind's entries name items (`stock`); everywhere else one creature (`ref`).
 * `links` is for tests: the item link table and the keys that come with a base.
 * @returns {{ id: string, name: string, description: string, group: string, dice: string | null,
 *   entries: { label: string, min: number, max: number, weight?: number, ref?: { kind: "monster", id: string }, stock?: string[] }[] }}
 */
export function parseTable(markdown, file, links = REAL_LINKS) {
  const stocks = STOCK_STEMS.has(file.replace(/\.md$/, ""));
  const lines = markdown.split(/\r?\n/);
  let name = null;
  let description = null;
  const items = [];

  lines.forEach((raw, index) => {
    const n = index + 1;
    const line = raw.trim();
    if (line === "") return;
    if (line.startsWith("# ")) {
      if (name !== null) throw new DraftError(file, n, "a second title");
      name = line.slice(2).trim();
      return;
    }
    if (line.startsWith("Use it for:")) {
      if (description !== null) throw new DraftError(file, n, "a second `Use it for:` line");
      // The drafts write it as a clause ("for players: ..."); a description is a sentence.
      const clause = line.slice("Use it for:".length).trim();
      description = clause.charAt(0).toUpperCase() + clause.slice(1);
      return;
    }
    const numbered = /^(\d+)\.\s+(.*)$/.exec(line);
    if (numbered) {
      const expected = items.length + 1;
      if (Number(numbered[1]) !== expected) throw new DraftError(file, n, `the entry is numbered ${numbered[1]}, expected ${expected}`);
      const body = numbered[2].trim();
      if (body === "") throw new DraftError(file, n, `entry ${expected} is empty`);
      items.push({ ...(stocks ? parseStockEntry(body, file, n, links) : parseCreatureEntry(body, file, n)), line: n });
      return;
    }
    throw new DraftError(file, n, `cannot read this line: "${line}"`);
  });

  if (name === null) throw new DraftError(file, 1, "no `# Name` title");
  if (description === null || description === "") throw new DraftError(file, 1, "no `Use it for:` line");
  if (items.length === 0) throw new DraftError(file, lines.length, "the table has no numbered entries");
  const seen = new Map();
  for (const item of items) {
    const first = seen.get(item.label);
    if (first !== undefined) throw new DraftError(file, item.line, `"${item.label}" is in the table twice (first on line ${first})`);
    seen.set(item.label, item.line);
  }
  const dieSides = DICE.includes(items.length) ? items.length : null;
  const entries = items.map(({ label, ref, stock }, i) => {
    const base = dieSides === null ? { label, weight: 1, min: 1, max: 1 } : { label, min: i + 1, max: i + 1 };
    return { ...base, ...(ref ? { ref } : {}), ...(stock ? { stock } : {}) };
  });
  return { id: tableId(file), name, description, group: tableGroup(file), dice: dieSides === null ? null : `1d${dieSides}`, entries };
}

/** One idempotent upsert of a table into `library_roll_tables`. */
export function tableSql(table) {
  return [
    "insert into public.library_roll_tables (id, name, description, dice, entries, tags, notes, source, name_patterns)",
    `values (${sqlLiteral(table.id)}, ${sqlLiteral(table.name)}, ${sqlLiteral(table.description)}, ${table.dice === null ? "null" : sqlLiteral(table.dice)},`,
    `  ${sqlLiteral(JSON.stringify(table.entries))}::jsonb,`,
    `  ${sqlTextArray([SOURCE, table.group])}, null, ${sqlLiteral(SOURCE)}, null)`,
    "on conflict (id) do update set",
    "  name = excluded.name, description = excluded.description, dice = excluded.dice, entries = excluded.entries,",
    "  tags = excluded.tags, notes = excluded.notes, source = excluded.source, name_patterns = excluded.name_patterns;",
  ].join("\n");
}

/**
 * What must happen before the prune deletes a table, while its id is still readable (`removed` is the SQL of the subquery
 * selecting the ids going): a `{{table:<id>}}` token to it in a campaign table's entry becomes "(missing table)", the
 * engine's own wording for a table that is not there, and content_integrity would otherwise fail the deploy.
 */
export function pruneSql(removed) {
  return [
    '-- A {{table:<id>}} token to a table that is going becomes the engine\'s own "(missing table)".',
    "do $prune$",
    "declare r record;",
    "begin",
    `  for r in select t.id from (${removed}) as t(id) loop`,
    "    update public.roll_tables rt set entries = (",
    "      select jsonb_agg(",
    "        case when jsonb_typeof(x.e -> 'label') = 'string'",
    "             then jsonb_set(x.e, '{label}', to_jsonb(replace(x.e ->> 'label', '{{table:' || r.id || '}}', '(missing table)')))",
    "             else x.e end order by x.ord)",
    "        from jsonb_array_elements(rt.entries) with ordinality as x(e, ord))",
    "     where jsonb_typeof(rt.entries) = 'array' and rt.entries::text like '%{{table:' || r.id || '}}%';",
    "  end loop;",
    "end $prune$;",
  ].join("\n");
}

const SPEC = { book: BOOK, idPrefix: ID_PREFIX, table: "library_roll_tables", parse: (text, file) => parseTable(text, file), upsertSql: tableSql, beforePruneSql: pruneSql };

/**
 * The SQL of every table, in file-name order.
 * @param {{ file: string, text: string }[]} files
 */
export function buildSql(files) {
  return buildBookSql(SPEC, files);
}

/** The table files of a drafts directory. */
export function readDrafts(dir) {
  return readFrameDrafts(dir, NOT_TABLES);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runCli({
    argv: process.argv.slice(2),
    tool: TOOL,
    defaultDir: DEFAULT_DRAFTS,
    migrationDir: fileURLToPath(new URL("../../supabase/migrations", import.meta.url)),
    migrationSuffix: "_grimoire_tables_content.sql",
    newName: "grimoire_tables_content",
    build: (dir) => buildSql(readDrafts(dir)),
  });
}
