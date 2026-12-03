# Schema snapshot

Generated, read-only. One file per table (with its constraints, indexes, triggers, policies, comments and grants),
view, function, type and sequence of the `public` and `private` schemas, dumped from a fresh database that holds
exactly this checkout's migrations. It answers "what is this function's definition now?" with one file instead of
the last of several restatements across the migrations.

- **Never apply it and never edit it.** The migrations are the source of truth; this is their result.
- **Regenerate with `npm run db:types`** (it also writes `src/types/database.generated.ts`), and commit the result
  with the migration. CI regenerates both from its own database and fails when they differ.
- Overloaded functions carry their argument types in the file name (`name__uuid_text.sql`).
- `_schema_level.sql` holds what belongs to no single object: the schemas' comments and grants and the default
  privileges.
- `rows/` holds the rows the migrations seed that code mirrors (the AI system prompts, the world link catalogue), as
  JSON, without ids or timestamps. A test that holds code equal to a seeded row reads it here, never from a migration:
  the newest migration to write a row is not findable once a baseline folds the history (#1324). A new mirror adds its
  table to `ROW_SNAPSHOTS` in `scripts/schema/snapshot.mjs`.
