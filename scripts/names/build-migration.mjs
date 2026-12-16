// Builds the SQL of the Grimoire Names content migration (#1449) from the maintainer's culture drafts, one markdown
// file per culture. The drafts are not kept in the repo; this reads them from a directory. See README.md for the
// commands. The parts every content book shares (the book row, stable ids, upsert and prune, writing the migration,
// escaping) are scripts/content-books/frame.mjs; this file is only the names format and the row it becomes.
//
// A culture file: `# Name`, then `Species:` / `Patterns:` / `Examples:` lines, then `## Starts` and `## Ends`
// lists of `- text · concept`. `Examples:` lines are for readers and are not loaded. Anything it cannot read is an
// error with the file and line, never a guess: this output goes into the library every campaign can open.

import { fileURLToPath } from "node:url";
import {
  buildBookSql,
  DraftError,
  readDrafts as readFrameDrafts,
  runCli,
  sqlLiteral,
  sqlTextArray,
  stableId,
} from "../content-books/frame.mjs";

export { DraftError, escapeSql } from "../content-books/frame.mjs";

export const DEFAULT_DRAFTS = "/Users/jeffrey/Repositories/grimoire-designs/analog-generators/content/names";
export const SOURCE = "grimoire-names";
export const ID_PREFIX = "grimoire_names";
const TOOL = "scripts/names/build-migration.mjs";

/** The book the eleven cultures live in; `20261216095330_name_cultures` creates its row first, this keeps it current. */
export const BOOK = {
  key: SOURCE,
  title: "Grimoire Names",
  publisher: "Dungeon Grimoire",
  copyright:
    "Original writing for Dungeon Grimoire, drafted with AI help and revised by hand over time. No names are taken from another generator, book or setting.",
  sortOrder: 111,
};

/** Files in the drafts directory that are not cultures. */
const NOT_CULTURES = ["README.md", "defaults.md"];

/** The Patterns line's tokens, as the drafts write them, and the pattern id each means. */
const PATTERN_TOKENS = new Map([
  ["start + end (family)", "family"],
  ["start + end", "family"],
  ["start (given, short)", "given_short"],
  ["start (given)", "given_short"],
  ["start + end (given)", "given_compound"],
  ["start (given + family)", "given_family"],
  ["start (given) + start + end (family)", "given_family"],
  ["start + end (given) + start + end (clan)", "compound_given_family"],
  ["start + end (given) + start + end (family)", "compound_given_family"],
  ["start + end (given) + start + end (kin)", "compound_given_family"],
  ["start + end (given) + start (house)", "compound_given_house"],
]);

/** The lists each pattern draws from; a pattern whose list is empty could never build a name. */
const PATTERN_NEEDS = {
  family: ["starts", "ends"],
  given_short: ["starts"],
  given_compound: ["starts", "ends"],
  given_family: ["starts", "ends"],
  compound_given_family: ["starts", "ends"],
  compound_given_house: ["starts", "ends"],
};

/**
 * The library species that use a culture (defaults.md, "Other species"), by the SRD books' row ids and the culture's
 * file stem. Human, Half-Elf, Half-Orc and every other species are absent: the engine falls to the human grid for them.
 * Half-elf and half-orc use the human grid; a DM pins a culture on the place, faction or species for a mixed heritage.
 * The 2014 SRD has no orc.
 */
export const SPECIES_CULTURES = [
  ["srd_srd_elf", "elvish"], ["srd_srd_2024_elf", "elvish"],
  ["srd_srd_dwarf", "highcairn"], ["srd_srd_2024_dwarf", "highcairn"],
  ["srd_srd_halfling", "halfling"], ["srd_srd_2024_halfling", "halfling"],
  ["srd_srd_2024_orc", "orcish"],
  ["srd_srd_gnome", "gnomish"], ["srd_srd_2024_gnome", "gnomish"],
  ["srd_srd_dragonborn", "draconic-born"], ["srd_srd_2024_dragonborn", "draconic-born"],
  ["srd_srd_tiefling", "infernal-touched"], ["srd_srd_2024_tiefling", "infernal-touched"],
];

/** `grimoire_names_<stem>`, the stem's hyphens turned to underscores. */
export function cultureId(file) {
  return stableId(ID_PREFIX, file);
}

/** The `Key: value · Key: value` header line as a map of lower-cased key to its value. */
function headerFields(text) {
  const fields = new Map();
  for (const part of text.split(" · ")) {
    const at = part.indexOf(":");
    if (at > 0) fields.set(part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim());
  }
  return fields;
}

/** One `text · concept` list item; the concept is everything after the first ` · `, commas included. */
function parsePart(body, file, line) {
  const at = body.indexOf(" · ");
  if (at < 0) throw new DraftError(file, line, `the part "${body}" has no concept (write "text · concept")`);
  const text = body.slice(0, at).trim().toLowerCase();
  const concept = body.slice(at + 3).trim();
  if (text === "") throw new DraftError(file, line, "a part has no text");
  if (concept === "") throw new DraftError(file, line, `the part "${text}" has an empty concept`);
  return { text, concept };
}

/**
 * One culture file.
 * @returns {{ id: string, name: string, species: string[], biomes: string, eras: string, patterns: string[],
 *   starts: { text: string, concept: string }[], ends: { text: string, concept: string }[] }}
 */
export function parseCulture(markdown, file) {
  const lines = markdown.split(/\r?\n/);
  let name = null;
  let species = null;
  let biomes = "any";
  let eras = "any";
  let patterns = null;
  let patternsLine = 1;
  let slot = null;
  const lists = { starts: [], ends: [] };
  const headings = { starts: 0, ends: 0 };
  const seen = { starts: new Map(), ends: new Map() };

  lines.forEach((raw, index) => {
    const n = index + 1;
    const line = raw.trim();
    if (line === "") return;
    if (line.startsWith("# ")) {
      if (name !== null) throw new DraftError(file, n, "a second title");
      name = line.slice(2).trim();
      return;
    }
    if (line === "## Starts") return void ((slot = "starts"), (headings.starts = n));
    if (line === "## Ends") return void ((slot = "ends"), (headings.ends = n));
    if (line.startsWith("Species:")) {
      const fields = headerFields(line);
      species = (fields.get("species") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
      biomes = fields.get("biomes") ?? "any";
      eras = fields.get("eras") ?? "any";
      return;
    }
    if (line.startsWith("Patterns:")) {
      const ids = [];
      for (const token of line.slice("Patterns:".length).split(" · ")) {
        const key = token.trim().replace(/\s+/g, " ").toLowerCase();
        const id = PATTERN_TOKENS.get(key);
        if (!id) throw new DraftError(file, n, `unknown pattern "${token.trim()}"`);
        if (!ids.includes(id)) ids.push(id);
      }
      patterns = ids;
      patternsLine = n;
      return;
    }
    // `Examples:` is for readers only and is deliberately not loaded: the Invented engine trains on the culture's parts
    // plus names built from them (and on the campaign's own names when it learns from the world), never on this line.
    if (line.startsWith("Examples:")) return;
    if (line.startsWith("- ")) {
      if (slot === null) throw new DraftError(file, n, "a part outside Starts and Ends");
      const part = parsePart(line.slice(2), file, n);
      const first = seen[slot].get(part.text);
      if (first !== undefined) throw new DraftError(file, n, `"${part.text}" is in ${slot} twice (first on line ${first})`);
      seen[slot].set(part.text, n);
      lists[slot].push(part);
      return;
    }
    throw new DraftError(file, n, `cannot read this line: "${line}"`);
  });

  if (name === null) throw new DraftError(file, 1, "no `# Name` title");
  if (species === null || species.length === 0) throw new DraftError(file, 1, "no Species line");
  if (patterns === null || patterns.length === 0) throw new DraftError(file, 1, "no Patterns line");
  if (headings.starts === 0) throw new DraftError(file, lines.length, "no `## Starts` section");
  if (headings.ends === 0) throw new DraftError(file, lines.length, "no `## Ends` section");
  for (const pattern of patterns) {
    for (const list of PATTERN_NEEDS[pattern]) {
      if (lists[list].length === 0) {
        throw new DraftError(file, patternsLine, `the pattern ${pattern} needs ${list === "starts" ? "a start" : "an end"} part, but the ${list === "starts" ? "Starts" : "Ends"} list is empty`);
      }
    }
  }
  if (lists.starts.length === 0) throw new DraftError(file, headings.starts, "the Starts list is empty");
  if (lists.ends.length === 0) throw new DraftError(file, headings.ends, "the Ends list is empty");
  return { id: cultureId(file), name, species, biomes, eras, patterns, starts: lists.starts, ends: lists.ends };
}

/** The one plain sentence a table carries as its description. */
export function describeCulture(culture) {
  const who = culture.species.join(" and ");
  const where = [];
  if (culture.biomes !== "any") where.push(`biomes: ${culture.biomes}`);
  if (culture.eras !== "any") where.push(`eras: ${culture.eras}`);
  return `Name parts for ${who} characters${where.length > 0 ? ` (${where.join("; ")})` : ""}.`;
}

/** The entries of a culture: every start, then every end, each weighing one. */
export function cultureEntries(culture) {
  const entry = (part, slotName) => ({ label: part.text, slot: slotName, concept: part.concept, weight: 1, min: 1, max: 1 });
  return [...culture.starts.map((p) => entry(p, "start")), ...culture.ends.map((p) => entry(p, "end"))];
}

/** One idempotent upsert of a culture into `library_roll_tables`. */
export function cultureSql(culture) {
  const entries = JSON.stringify(cultureEntries(culture));
  return [
    "insert into public.library_roll_tables (id, name, description, dice, entries, tags, notes, source, name_patterns)",
    `values (${sqlLiteral(culture.id)}, ${sqlLiteral(culture.name)}, ${sqlLiteral(describeCulture(culture))}, null,`,
    `  ${sqlLiteral(entries)}::jsonb,`,
    `  ${sqlTextArray(["names", ...culture.species])}, null, ${sqlLiteral(SOURCE)}, ${sqlTextArray(culture.patterns)})`,
    "on conflict (id) do update set",
    "  name = excluded.name, description = excluded.description, dice = excluded.dice, entries = excluded.entries,",
    "  tags = excluded.tags, notes = excluded.notes, source = excluded.source, name_patterns = excluded.name_patterns;",
  ].join("\n");
}

/** Sets the species that use a culture that exists; a species whose culture file is gone is cleared by the prune step. */
function speciesSql(ids) {
  const rows = SPECIES_CULTURES.map(([species, stem]) => [species, stableId(ID_PREFIX, `${stem}.md`)]).filter(([, culture]) => ids.includes(culture));
  if (rows.length === 0) return "";
  return [
    "-- The library species that use a culture (defaults.md, \"Other species\"). Human, Half-Elf, Half-Orc and the rest stay null:",
    "-- the engine falls to the human grid for them.",
    "update public.library_species s",
    "   set name_culture_id = m.culture",
    "  from (values",
    rows.map(([species, culture]) => `    (${sqlLiteral(species)}, ${sqlLiteral(culture)})`).join(",\n"),
    "  ) as m(id, culture)",
    " where s.id = m.id;",
  ].join("\n");
}


/**
 * What must happen before the prune deletes a culture, while its id is still readable (`removed` is the SQL of the
 * subquery selecting the ids going). Nothing may keep pointing at it: a pin on a species, place or faction (the text id
 * has no foreign key, so the delete would leave it dangling and content_integrity would fail the deploy), or a
 * `{{table:<id>}}` token in a campaign table's entry, which the engine rolls as "(missing table)" anyway, so that is the
 * text the token becomes.
 */
export function pruneSql(removed) {
  return [
    '-- Nothing points at a culture that is going: its pins are cleared, and a {{table:<id>}} token becomes the engine\'s own "(missing table)".',
    ...["library_species", "species", "locations", "factions"].map(
      (table) => `update public.${table} set name_culture_id = null where name_culture_id in (${removed});`,
    ),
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

const SPEC = {
  book: BOOK,
  idPrefix: ID_PREFIX,
  table: "library_roll_tables",
  parse: parseCulture,
  upsertSql: cultureSql,
  afterUpsertSql: speciesSql,
  beforePruneSql: pruneSql,
};

/**
 * The SQL of every culture, in file-name order.
 * @param {{ file: string, text: string }[]} files
 */
export function buildSql(files) {
  return buildBookSql(SPEC, files);
}

/** The culture files of a drafts directory. */
export function readDrafts(dir) {
  return readFrameDrafts(dir, NOT_CULTURES);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runCli({
    argv: process.argv.slice(2),
    tool: TOOL,
    defaultDir: DEFAULT_DRAFTS,
    migrationDir: fileURLToPath(new URL("../../supabase/migrations", import.meta.url)),
    migrationSuffix: "_name_cultures_content.sql",
    newName: "names_content",
    build: (dir) => buildSql(readDrafts(dir)),
  });
}
