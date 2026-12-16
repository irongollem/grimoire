# Grimoire Names: the content migration

The eleven library name cultures (`library_roll_tables`, book `grimoire-names`, #1449) are markdown drafts, one file per
culture, kept outside the repo (default `/Users/jeffrey/Repositories/grimoire-designs/analog-generators/content/names`).
`build-migration.mjs` turns them into SQL; the parts every content book shares live in `../content-books/frame.mjs`.

After editing a draft:

```bash
node scripts/names/build-migration.mjs          # Mode 1: rewrites supabase/migrations/*_name_cultures_content.sql (unpushed only)
node scripts/names/build-migration.mjs --new    # Mode 2: after that migration shipped, a fresh one via `supabase migration new`
node scripts/names/build-migration.mjs --stdout # just print it
```

Then apply it locally: `docker exec -i supabase_db_grimoire psql -U postgres -v ON_ERROR_STOP=1 -1 < <the file>`.
Migrations auto-apply from CI on push; never `supabase db push`.

A row's id comes from the file name (`coastal.md` is `grimoire_names_coastal`), so editing parts never changes it. A deleted
file deletes its culture (first clearing every pin on it: library species, species, places and factions, and turning a `{{table:<id>}}` token to it in a campaign table into "(missing table)"). Same drafts give byte-identical SQL. It stops with
`file:line: message` on a part with no concept, a part twice in one list, an unknown pattern, a missing section, or a pattern
whose list is empty. An `Examples:` line is for readers and is skipped. Half-elf and half-orc use the human grid; a DM pins a culture for a mixed heritage. `npx vitest run scripts/names scripts/content-books` covers it, including the real drafts when present.
