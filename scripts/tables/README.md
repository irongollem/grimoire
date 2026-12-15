# Grimoire Tables: the content migration

The 23 library roll tables of the book `grimoire-tables` (`library_roll_tables`, #1449) are markdown drafts, one file per table,
kept outside the repo (default `/Users/jeffrey/Repositories/grimoire-designs/analog-generators/content/tables`).
`build-migration.mjs` turns them into SQL; the parts every content book shares live in `../content-books/frame.mjs`.

After editing a draft:

```bash
node scripts/tables/build-migration.mjs          # Mode 1: rewrites supabase/migrations/*_grimoire_tables_content.sql (unpushed only)
node scripts/tables/build-migration.mjs --new    # Mode 2: after that migration shipped, a fresh one via `supabase migration new`
node scripts/tables/build-migration.mjs --stdout # just print it
```

Then apply it locally: `docker exec -i supabase_db_grimoire psql -U postgres -v ON_ERROR_STOP=1 -1 < <the file>`.
Migrations auto-apply from CI on push; never `supabase db push`.

A draft is `# Name`, a `Use it for:` line (the table's description, capitalised) and a numbered list counting up from 1. An entry
count that is exactly a die (4, 6, 8, 10, 12, 20, 100) makes a die table, one position each; any other count is weighted, one
share each. Tags are the book and a group: `npc` for occupations, quirks, voices, wants and backstory hooks, else the first word
of the file name (`weather`, `wilderness`, `tavern`, `shop`). A row's id comes from the file name (`quirks.md` is
`grimoire_tables_quirks`, the ids `src/lib/rollTables/tablesBook.ts` names), so editing entries never changes it. A deleted file
deletes its table (first turning a `{{table:<id>}}` token to it in a campaign table into "(missing table)"). Same drafts give
byte-identical SQL.

**Creature marks.** An entry may mark the one creature it is about: `[[Giant Crocodile]]`, or `[[Winter Wolf|winter wolves]]`
when the prose needs another form. The brackets go, the entry reads the text after `|` (else the name), and its `ref` becomes
`{ kind: "monster", id }` from `creatureLinks.mjs`, a plain table of name to library monster id (the 2024 SRD row, then the
2014 SRD, then another book). A mark for a creature not in that table, a second mark in one entry, or one that is not closed
is an error. `supabase/checks/content_integrity.sql` fails a deploy whose entry names a monster the library does not hold.

**Item marks (shop kinds).** In `shop-kinds.md` the same marks name the real library items a shop of that kind stocks, several per
entry: `Chandler: [[Candle|candles]], [[Rope, Hempen (50 feet)|rope]], tallow`. The prose is the maintainer's and only gains marks;
the brackets go. Each mark resolves through `itemLinks.mjs` (item name to `library_items.conceptual_key`, a plain table like
`creatureLinks.mjs`; the Grimoire Equipment book's mundane gear, else the SRD) and the entry gets `stock`, the keys in draft order.
An item the table lacks, or one chosen with a base (`ITEMS_WITH_BASES`), fails the build with `file:line`. Words with no honest library
item stay unmarked (a Glover makes a shop with no stock that says "Add stock from the shop's page"). At runtime the card picks, for
each key, the visible row of the campaign's own books (bundled gear, then an SRD, then any other book), the first five that resolve;
the draft's mark is the data and nothing matches an item by name (`placeRoll.ts`). `content_integrity.sql` fails a deploy whose `stock`
key no `library_items.conceptual_key` holds.

It stops with `file:line: message` on an unreadable line, a numbering gap, an empty or repeated entry, a missing title or use
line, or a bad creature or item mark. `{braces}` in a rumour are loaded as written (a DM replaces them).
`npx vitest run scripts/tables scripts/names scripts/content-books` covers it, including the real drafts when present.
