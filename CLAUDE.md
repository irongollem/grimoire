# Grimoire — Claude Code Instructions

## Leave the Plate Clean — read this before you report anything as done

**If a check you ran surfaces a problem, you fix it. There is no second question.**

This rule keeps getting broken, always the same way: a lint error, type error, failing test or broken reference shows up in output you asked for, and instead of the one-line fix it gets *explained*. That explanation is the violation. These phrasings are banned — not discouraged, banned:

- "pre-existing" / "already failing on `main`" / "was there before my change"
- "not mine" / "I never touched that file" / "unrelated to this work"
- "out of scope" / "not part of this issue" / "worth a follow-up"

**The tell to watch for in yourself:** the moment you start establishing *provenance* — running `git stash`, `git blame`, or diffing against `main` to work out whether the problem is yours — stop. That investigation costs more than the fix. Wanting to know whose fault it is means you have already decided to skip it. Just fix it.

**"Green" means clean.** Never report a check as passing while narrating an exception to it. `lint: 1 error` is a failing lint run, whoever wrote the line. If your summary contains both "green" and a caveat about a warning, the work is not done.

**The baseline is green, and it stays green.** Every push runs build, lint and the test suite, and they pass today. So a lint error, type error or failing test you find in this repo is not "the normal state of things" — it is an accident a previous worker left behind, and finding it makes it yours. Fix it and the baseline is clean again; explain it away and it becomes permanent, because the next worker will read it as pre-existing too. That is precisely how it survives.

Same rule forward in time: no "we'll refactor later", no "we'll extract this when we do the next one", no knowingly-added technical debt, no deferring the hard part of a task because the easy part is finished.

**The only two exits**, and both require saying so out loud:

1. It is another agent's or the user's in-flight uncommitted work — leave it alone and name the file.
2. The fix genuinely exceeds this change's blast radius (a real refactor, a schema change, a dependency bump). Then it gets its own commit or a GitHub issue **in this same session**, and you say which one you did.

"I noticed it and left it" is never an option. If you are unsure which exit applies, fix it.

## The Design Is The Spec — read it before you touch quest work

**There are several designs, and they say different things.**

1. **The model** is the 14-board canvas — <https://claude.ai/code/artifact/30dd83c5-1688-4848-b168-86e9af9ae34e> — boards `Main` `Today` `Site` `SiteEditor` `Graph` `Runner` `Prep` `Player` `Plan` `Cutover` `Gaps` `DirectionA/B/C`. Its `Main` board still holds: beats are events, objectives are state, a beat raises / achieves / fails / reveals; the dungeon is a place in the Atlas. Its *surface* boards were superseded by the second design. (Content lives in the `appifact-doc` state block, not the DOM: after `Artifact action:"read"`, `json.loads(re.search(r'<script[^>]*id="appifact-doc"[^>]*>(.*?)</script>', html, re.S).group(1))["content"]["files"]`.)
2. **The surfaces** are **`quests/Quest Manager Redesign.html`** in the Grimoire project on Claude Design (with `qm-redesign.css`, `qm-icons.js`), read through the design-sync tool (`DesignSync get_file`, project `9f4667da-cdb6-42c7-87c7-b571f4f51d6a`). Eight frames: `01 Delta` `02 Story flow` `03 Inspector` `04 Run` `05 Advance` `06 Site` `07 Log` `08 Player`. Its first frame names what the model could not say — a quest holding several cursors (threads), a route that says "and also" (parallel), payoffs in one list — and the rest draw every DM and player surface around that. Epic #850 implemented it in full on 8 Sep 2026; its body is the plan and the decisions.

3. **The site** is **`atlas/Sites & Cartographer.html`** in the same project (with `sites.css`, `sa-plan.js`, `sa-icons.js`), sixteen frames: `01 Delta` `02 Atlas place pane` `03 Floor plan` `04 Cartographer` `05 Publish review` `06 Levels` `07 Zones` `08 Run` `09 Data model` `10 Dungeon Craft` `11 Craft both ways` `12 Tracing` `13 Battle map` `14 Room audio` `15 Quest and site` `16 Fog and player view`. Its first frame says what changed in one line: the Cartographer threw its structure away at bake time, so the DM redrew by hand in the Atlas what the editor already knew. Epic #868 implemented it in full on 9 Sep 2026 in four waves; its body holds the decisions the sheet left to the implementation (door play state as `door_id` facts in the state log, `dungeon_maps.rev`, a `zone` layer inside `layers` jsonb, an arch cutting the fill like a door). One frame-15 line — "Cleared can satisfy an objective" — was split out as #869 because the consequence engine keys every firing on a beat transition, and closed the same day the way `assert_quest_objective_status` already worked: an `assert` transition per (state event, quest). The maintainer's framing while it was built: "a room or other subpart from a site is a zoomed in beat", which is why the run surface reuses the beat's read-aloud and payoff pieces rather than inventing room equivalents.

4. **The site workbench** is epic #884 (14 Sep 2026), a decision record rather than a sheet, and it overrides frames 02/03 of the third design where they disagree. Three decisions: a site's map is a **stack of three layers** — Plan (regions, doors, placements), Drawing (`dungeon_maps` via `source_map_id`, displayed as a transparent bake in `map_layer_url`) and Picture (`map_url`: a scan, or the AI styler's render of the Drawing, which *bubbles down* to this layer) — each independently empty, bound by one grid; a site has **Browse and Build** states (`?build=true`), Run being a layout that gates nothing of its own, and the structural panels' add rows, handles and Trace/Bind show in Build only (this reverses #783's "always-editable"); and the **Cartographer editor runs in place** inside Build's map area as well as at `/cartographer` (this reverses #807's "no live canvas in the Atlas" for editing, not for display). Publish writes `map_layer_url`, never `map_url`. Read the epic body before touching any of it.

5. **Vellum ink** is epic #1031 (8 Oct 2026), drawn on the *Vellum Ink* canvas (claude.ai artifact `7ki7cZxWSVDq5xDC67CNLn`, frames `01 Delta` to `08 Pro note`, on the *Dungeon Grimoire* design system). Print is the book's voice and hand is the DM's: what is typed into an `AppInput` is set in Fondamento, and so is a DM note's whole text (`DmNoteBox` carries `data-hand`); placeholders and everything scanned at the table stay in print. A short field is a line on a card surface (`bg-card`, which includes the sidebar and the phone search overlay) and a torn slip on the bare page; stat grids keep their boxes. Anything floating carries `data-slip` and is drawn as a torn slip with a `border-image`, not a `::before`, because an input cannot have one and a `::before` scrolls away inside a list. A new menu, popover or picker list gets `data-slip`; read the epic body before changing any of it.

6. **Scriptorium chapters and handouts** are the canvas *Scriptorium Chapters* (claude.ai artifact `9dbv3njiLcf9dkZVee93BY`, frames `01 Delta` to `12 The player's handout`, plus `11b`), approved 29 Oct 2026; the decisions are in epic #1115 under "Story 13". A Scriptorium document is a book of chapters and nothing else (a handout is a book of one chapter on a paper); every chapter opens on a right-hand page so one is laid out at a time; players read a handout only through `get_player_handout`. Read `context/features/publishing-tools.md` "Books, chapters and handouts" before changing any of it.
7. **The Map Table** is the canvas *Map Table* (claude.ai artifact `UEoinAz1bQr9bASnSwBnKd`, frames `01 The whole cycle` to `15 What changes underneath`), approved 31 Oct 2026 and built as epic #1125, whose body holds sixteen decisions. It overrides the fourth design where they disagree: **Build is retired** (a place always reads the same, with Overview and Map tabs) and **Edit map is full screen** at `/locations/:id/map`, not a box in the Atlas pane (#884 decisions 2 and 3). That holds for sites and battle maps only: since 14 Nov 2026 any other place edits its picture, grid, scale and pins in place on its Map tab, through four icon tools (ruler, grid, pin, folder; `AtlasMapTools`), because a picture with pins on it needs no editor of its own (`context/features/world-building.md`, "The Map tab's four tools"). Walls, doors and lights are **one vector graph** (a grid wall is a segment whose id is its edge key; `MapLive` v3); **moving maps stay on the DM's device** (OPFS, a WebP still on R2, `locations.map_motion`); one **Play screen** explores and fights (`/locations/:id/explore`, `/encounters/:id/run`, the Table screen at `/…/table`); every creature takes its **size**; pings, measure lines and drawings travel on the private `table:<campaign id>` and `table-dm:<campaign id>` Broadcast topics, the only ones a client may send on (the second the DM's alone). Read the epic body before changing any of it.

8. **Editable map materials** are the maintainer's approved Map Table follow-up of 1 Nov 2026, recorded in `context/features/cartographer.md` under "Editable material regions". They override decision 5's use of floor cells as the material source: each patch has an editable vector boundary independent of physical walls, with floor/terrain cells derived for gameplay. Painting an oasis over desert creates a separate unwalled shape; changing its boundary reveals the desert beneath. The brush explicitly chooses **New shape** or **Extend selected** and names the selected target. Floor-only is the default; B selects Brush from another tool and toggles walls when Brush is already active. A material boundary with no wall never blocks, while a hidden physical wall still does. Preserve the cheap moving footprint and fit only on pause/release.
9. **The map is the table** is epic #1133 (2 Nov 2026), a decision record whose body holds eight decisions, and it overrides the Map Table where they disagree. The maintainer's framing: "a fight is just a conveniently structured set of data which monsters and other things are active in a given area". So fog belongs to the map, not the fight: **`map_memory`** keeps what the party has seen per campaign and map place, shared by exploring and every fight on it (`encounter_state.fog_mask` is gone); the doors the DM opened or shut live beside it, `map_memory.door_states` written through `set_map_door` (#1134; `encounter_state.door_states` is gone too), so a door stays as the party left it from a fight into exploring and back. **Sight lifts the fog** on every player screen (memory plus what the party sees now, with real senses; tokens only where seen, a player's own always, every player on the TV). Two campaign settings, Map memory (Remembered / Strict) and Sight (Shared / Each their own). **One Table screen per map** (`/locations/:id/table`) that follows a live fight on it; entering a room marks it Explored with no prompt and offers an encounter prepared there. Read the epic body before changing any of it.
10. **Book Nook** is epic #1142 (5 Nov 2026), drawn on the canvas *Book Nook* (claude.ai artifact `Nq31S9bKY3hkymDWgwTdLN`, frames `01 Delta` to `10`, plus `02a`, `05b`, `06b`, `09b`, `09c`). A nook is a painting cut into a room, cut-outs and touches and moved a little by code (`src/lib/bookNook/`, the engine the promo filmer also imports). It is made in Book Nook, a Publish tool (`/book-nook`), and a place shows one (`locations.book_nook_id`, unique) the way a Cartographer map is bound to one. Depth is set in a side view, never typed; motions are named for what moves; shadows belong to the light, never to the viewer; a call to an image model costs what a picture from that model costs. On a phone the full-screen picture is a window you tilt, asked for by the tap that opens it; an optional frame covers the screen's edge in full screen only and **never moves**. The Table screen shows the picture when the place has no map, or when the DM switches *On the table* to Picture (`campaigns.table_shows`). Read the epic body before changing any of it.

**How this went wrong once, so it does not repeat.** Epic #780 shipped the model and reviewed it thoroughly — every pass compared the code **against itself**, none against the canvas — so the primitives landed and none of the composition did. Then a session invented a parallel redesign from screenshots. Do not theorise about a decision that is already drawn; open the frame.

**What "read the design" means in practice.** Every executor spec for quest UI names its frame and quotes its captions; the overseer looks at each surface in the running app against that frame before calling it done. The `frontend-design` skill's rules are part of every such spec (the maintainer's words: "make sure it stays good looking this time").

### The four rules for this work

1. **No legacy.** Never maintain a surpassed path. Update every caller so only the modern flow exists. A "safe" fallback that rebuilds the old shape **is** the legacy path.
2. **Do not design for compatibility.** The shape of the existing data is not an input to the design.
3. **Build the good system first.** Only once it exists do you work out how to migrate the old data into it. Not the other way round, and not both at once.
4. **The system before its neighbours.** Design and build the quest system itself first. Co-DM (#590), the per-campaign lens guard (#847), the consequence matrix (#835) and anything else adjacent waits until the system it hangs off is right — several of them may dissolve or change shape once it is.

## The Overseer Pattern — the default for any significant story

**Any significant story — an issue-sized feature, a multi-file refactor, anything with more than one natural work package — is executed as overseer + executors by default.** The session's model orchestrates and reviews; cheaper subagents type. This is not an optimization to reach for when asked; it is how work runs here unless one of the two exits below applies. The full procedure (story slicing, spec template, waves, gates) is the **`/overseer` skill — invoke it when starting such a story.** Its inversion — a sonnet lead consulting Fable/Opus subagents at isolated judgment moments — is the *advisor pattern*, defined there too.

**The overseer (the session's model) keeps:** recon and audits, architecture and scoping decisions, writing each executor's spec, reviewing every diff, running the gates, migrations and DB writes, git commits, GitHub issue lifecycle, and user communication.

**Discovery runs on sonnet too — and every subagent launch names its model.** Recon that fans out over many files (an `Explore` agent per area) is cheap-model work exactly like execution; the overseer reads the *reports* and keeps the judgment. The trap is the default: an agent launched without `model:` inherits the session's model, so an unannotated `Explore` call under a Fable session is a Fable session reading two thousand files. Pass `model: "sonnet"` explicitly on every `Agent` call that is not a fork; the top model is reserved for orchestration, review, and the isolated judgment calls the advisor pattern names.

**Executors (`model: "sonnet"`; haiku for pure lookups):** one well-specified story each. Every spec includes: the verified facts they should trust (schema locations, API quirks — with file:line), an explicit list of files they own, the conventions that apply, and hard boundaries — no commits, no pushes, no migrations (report needed SQL instead), no GitHub writes, and no touching files another agent or the user has in flight (name those files in the prompt).

**Waves by file overlap:** stories with disjoint files run in parallel in the shared checkout; stories sharing a file run in sequence. Structure work so shared code stabilizes first, then fan out dependents.

**The integration gate is typecheck + `npm run arch:graph` + full vitest + `npm run build`** — vue-tsc and vitest have both missed a malformed .vue SFC that only the vite build caught. Never accept agent-written .vue files without a build run. The overseer re-runs the gates itself; an executor's green report is a claim, not a verification. **The full suite and the build run once per push, by the overseer, and nowhere else** (the maintainer, 26 Nov 2026: 33k tests is too many to run "after every fart"). Per commit the overseer runs `npm run typecheck` and `npx vitest related <the commit's files> --run`; a branch with several commits gets the full suite and the build once, right before it is pushed, and CI runs them again on the push. An executor verifies with `npx vitest related <its files> --run` plus vue-tsc and oxlint on its own files (the `/overseer` skill has the wording for a spec).

**One heavy job at a time on this machine, through the lock.** Several sessions share one laptop, each in its own checkout or worktree; their gates together have crashed VS Code twice (1.7 TB on 8 Nov 2026, about 4 TB on 26 Nov 2026), with Docker the biggest hog. So the heavy npm scripts (`typecheck`, `build`, `analyze`, `test`, `db:start`, `db:reset`, `verify:db`, `promo:record`, `perf:budgets`) run through `scripts/heavy-lock.mjs`, a lock under `~/.cache` that every checkout shares: one runs, the rest wait and print whose job they are waiting for. Use those scripts, never their tools raw: `npm test`, not `npx vitest run`; `npm run typecheck`, not `npx vue-tsc`. Anything else heavy, such as `supabase test db` or a capped suite (`--maxWorkers=4`), goes through `npm run heavy -- '<command>'`. `vitest related` on a few files and `oxlint` are light and need no lock. Run gate steps as separate commands, never one chained background line, so a crash does not leave later steps starting on their own. Stop dev servers you started.

**The two exits**, both said out loud in one line when taken:

1. The user explicitly says to work solo on this one.
2. The overseer judges delegation inefficient: writing the spec and reviewing the diff would cost more than doing the work. That covers a config line, a doc edit, and anything up to about **one module with its tests** (the maintainer's bar, 16 Nov 2026). State the judgment; don't silently default to solo.

   The bar was a one-file fix until the #1021 session measured it: executors earned their keep on parallel, file-disjoint stories and on test-heavy rebuilds (1.5 to 3 minutes each, back with mutation-proven tests), while four one-module changes (hearing rules, the say/do choice, a model-family fix, a speed change) were quicker done directly, because the spec and the review are most of the work either way. So delegate when stories can run side by side or when the typing is long; do it yourself when one module is the whole change. The test discipline and the full gate apply the same either way.

Model choice for the *overseer* follows the judgment load, not habit: a spec-executable story (the ticket already contains the decisions) runs fine with Opus at the helm; judgment-heavy work — UX design, security-sensitive review, architecture — warrants the top model. Session model is the user's call; this paragraph is for recommending one when asked.

## One Fact, One Place — before you add a table or a column

**A fact is stored once. A new table is the last resort, not the first.** The schema passed 200 tables in eight months, each one reasonable on the day it was added, and nobody was counting (the maintainer, 29 Nov 2026: "I don't want the same data stored on two tables, that's bad software design"). Every table costs an RLS policy set, grants, ring triggers, a registry entry, a demo-copy verdict and a place in every campaign copy, hand-over and erasure, for as long as it exists.

**Before a migration creates a table or a column, answer these in the migration's header comment:**

1. **Where does this fact live today?** Search the schema, not your memory. If it already exists anywhere, read it from there; do not copy it.
2. **Why can no existing table hold it?** A column on the row it describes, or a row in a table of the same shape, beats a new table. The reasons that do justify one: a different audience (RLS is per row, so a field only some readers of a row may see cannot share that row; this is why `party_member_backstories` exists, #1290), a different cardinality (many per parent), or a different lifetime.
3. **What does it replace?** If the new shape supersedes an old one, the old column or table is dropped in the same change, with its readers moved. "Keep both for now" is how the duplicates below came to be.

**Never store what can be derived.** No mirror columns, no denormalised copies, no cached totals kept in step by a trigger or, worse, by the client. `party_members.class` and `subclass` mirrored the primary `character_classes` row through three triggers, and `party_members.level` duplicated the sum of the class levels with nothing syncing it at all; a multiclass character then read as its primary class on some thirty-five screens, because each one had picked the nearer column (#1284, #1291). If a read is too slow, that is a measurement to show first, and then an index or a view, before a second copy of the data.

**The one copy that is not a duplicate is a snapshot:** a record of what something was at a moment, which must not change when its source does. `character_memorials.class_name` freezes a fallen hero; an invoice line keeps the price it was sold at. Say so in a comment on the column, so the next reader does not "fix" it into a join or mistake it for precedent.

**A table nothing reads is deleted, not kept in case.** The same holds for a column. Leave the Plate Clean applies to the schema too.

#1292 is the audit of what had already grown by the time this was written.

## Supabase Migration Rules

**CRITICAL — updated_at trigger pattern:**

Every new table needs an `updated_at` trigger. Always use this exact form:

```sql
create trigger <table>_updated_at
  before update on <table>
  for each row execute procedure update_updated_at();
```

- Function name: `update_updated_at()` — defined in the initial schema migration
- Keyword: `execute procedure` (not `execute function`)
- Wrong (DO NOT USE): `update_updated_at_column()`, `set_updated_at()`, `moddatetime()`

**RLS pattern** — every table also needs RLS enabled + four policies:

```sql
alter table <table> enable row level security;

create policy "<table>_select" on <table> for select using ((select auth.uid()) = user_id);
create policy "<table>_insert" on <table> for insert with check ((select auth.uid()) = user_id);
create policy "<table>_update" on <table> for update using ((select auth.uid()) = user_id);
create policy "<table>_delete" on <table> for delete using ((select auth.uid()) = user_id);
```

**Grants are explicit — a new table gets none by default.** Supabase stopped auto-granting new `public` tables to the Data API roles on 30 Oct 2026, and `20261020192508` revoked our own default so every environment matches production. Without a grant, RLS never even runs: the API answers "permission denied". Grant in the same migration that creates the table, only to the roles that reach it (`anon` only for tables meant to be public; leave `authenticated` out of a deny-all table read through a definer):

```sql
grant select, insert, update, delete on public.<table> to authenticated, service_role;
```

Views need the same. `supabase/tests/explicit_table_grants.test.sql` fails if a table with a read policy for `authenticated` lacks the grant, or `service_role` cannot read a relation.

**One permissive policy per table and command.** Postgres evaluates every permissive policy that applies and ORs them, per row, so a second `select` policy doubles the cost of every read. To widen access (a DM read, an admin read, a player read), OR the new condition into the existing `<table>_<cmd>` policy; never add a sibling. A `for all` policy counts toward all four commands, so pairing one with a `for select` policy is the same overlap. `supabase/tests/permissive_policy_merge.test.sql` fails on any overlap in `public`. Write `(select auth.uid())`, not bare `auth.uid()`: the wrapped form is evaluated once per statement instead of once per row (the one deliberate exception, `campaign_tile_packs_select`, is explained in `20261006230038`). #999 merged 60 overlaps on 26 tables; to prove a policy rewrite changes nobody's access, run `scripts/db/rls-differential.ts`.

Migration files live in `supabase/migrations/` with the Supabase CLI's own prefix, `YYYYMMDDHHMMSS_name.sql` (14-digit UTC timestamp to the second).

**CRITICAL — `SECURITY DEFINER` functions (avoid re-introducing the security-advisor warnings):**

A `SECURITY DEFINER` function in the `public` schema is auto-published by PostgREST as an `/rest/v1/rpc/<name>` endpoint callable by `anon`/`authenticated`. Two recurring mistakes, both flagged by `mcp__supabase__get_advisors({ type: "security" })`:

1. **RLS-helper predicates must NOT live in `public`.** Any function used inside an RLS policy (an `is_*`/`can_*`/`owns_*`-style boolean, or anything called from a `USING`/`WITH CHECK`) goes in the **`private`** schema and is referenced as `private.is_campaign_member(...)`. PostgREST does not expose `private`, but `authenticated`/`anon` keep `USAGE` + `EXECUTE` so RLS still resolves it. Do NOT try to revoke `EXECUTE` from `authenticated` to "hide" a public helper — that breaks every policy that references it (`permission denied for function`). Relocation is the only correct fix. See migration `20260629000002` and [private-schema memory] for the mechanical relocation pattern.

2. **Every client-callable `SECURITY DEFINER` RPC must authorize internally, as its first act.** Because it runs with the definer's privileges (bypassing RLS), it must re-derive identity from `auth.uid()` — never trust a caller-supplied `p_user_id`/`p_claimer_id` — and gate on `is_app_admin()` / `private.is_campaign_member(cid)` / explicit ownership before doing any work. The `grab_item_drop` bug (fixed in `20260629000002`) shipped without this and let any user act in any campaign. Mirror the sibling RPC's check; if no sibling exists, add the `auth.uid()`/membership/admin guard explicitly.

3. **An authorization predicate must be total — true or false, never NULL.** A guard can be present, correct-looking, and do nothing. `private.is_app_admin()` was `select (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'`, and an ordinary user's JWT has no `role` key, so it returned **NULL**. `not NULL` is NULL, `if NULL then` does not fire, and `if not private.is_app_admin() then raise exception 'Not authorized'; end if;` fell straight through into the privileged body — in five functions at once, including `get_user_ledger`, which handed any authenticated user another account's billing history. Fixed in `20260809144926` with `coalesce(..., false)`; regression cover in `supabase/tests/admin_authorization_guards.test.sql`.

   Note *why* this hid for so long: used affirmatively, NULL is safe. `USING (private.is_app_admin())` denies on NULL exactly as it denies on false, so every RLS policy built on the helper always behaved correctly and the advisor read clean. Only the negated form breaks. So when you write a boolean helper for authorization, `coalesce` it at the source rather than at each call site, and when you read one, do not stop at "the comparison looks right" — ask what it returns when the key, claim or row is **absent**, which is the case an attacker is in.

4. **`private.is_app_admin()` is the only thing allowed to read `app_metadata ->> 'role'`. Never inline the comparison.** Fixing a helper only reaches the call sites that go through it, which is the sting in the tail of item 3: `20260809144926` coalesced the helper, but `get_admin_users` and `get_credit_calibration_hints` had each copied the claim comparison inline instead of calling it, so both kept the NULL bypass and neither appeared on that migration's list of five. `get_admin_users` was handing every account's email, plan, credit balance and ban state to any logged-in user for as long as it existed — the same leak as `get_user_ledger`, surviving the fix for it. Closed by `20260809222131` (#640), which also converted the two affirmative inline copies (`check_quota`, `check_all_quotas`) and the last 18 RLS policies, so the claim now has exactly one reader.

   Two structural assertions at the bottom of `supabase/tests/admin_authorization_guards.test.sql` fail if any function or policy in `public` compares the claim inline again — deliberately body-based, because an outcome test only covers a guard someone remembered to write, and what went wrong here was a call site that never routed through the helper at all. Three functions read a role legitimately and are excluded by construction: `is_user_pro` (reads `raw_app_meta_data` for an *arbitrary* user id — the helper only knows the caller), `prepare_user_erasure` (reads the top-level `service_role` claim, a different claim), and `consume_app_invite` (which *writes* the role — that is the grant, not a gate).

Also: trigger functions never need an `EXECUTE` grant (the trigger system bypasses the check), so `revoke execute on function public.<trigger_fn>() from public, anon, authenticated;` to keep them off the RPC surface. Login-only RPCs should `revoke execute ... from public, anon;` then `grant execute ... to authenticated, service_role;` (anon's access comes via the `PUBLIC` grant, so revoking from `anon` alone is a no-op).

**Always run `get_advisors({ type: "security" })` after any migration that adds/changes a function or policy**, and resolve new findings before pushing.

**CRITICAL — migration workflow (prevents timestamp mismatch):**

NEVER use `mcp__supabase__apply_migration` for schema changes. It auto-generates its own timestamp that will never match the local file's timestamp, causing `supabase db push` to diverge every time.

**CRITICAL — never pick a migration version by hand:**

Use `/new-migration <name>`, or `supabase migration new <name>` directly. Both stamp a UTC `YYYYMMDDHHMMSS`. A timestamp to the second is not *chosen*, so two sessions cannot land on the same one — which a hand-picked counter did twice in a week, because choosing it means reading the state of a repo that several sessions are writing to at once.

Two things go wrong with versions, and CI now catches both (`node scripts/migration-rebase/cli.mjs --check`, run in the `database` job):

1. **Two files, one version** → `duplicate key value violates unique constraint "schema_migrations_pkey"`, and every migration queued behind it is stranded.
2. **A version at or below the newest already applied** → `db push` refuses it: *"Found local migration files to be inserted before the last migration on remote database."* This is the nastier one, because Vercel deploys the frontend off the same push through a different pipeline, so the app ships against a schema that never got the change. It killed the #649 release on 9 Aug 2026.

Mode 2 is why a migration that has sat on a branch while other work merged must be **renamed forward before it merges**. Run the script yourself before opening the PR — it is instant, and it is far cheaper than a red release. If you do rename one, grep the repo for the old version string first: migrations, feature docs and function comments all cite version numbers.

Workflow:

1. Invoke `/new-migration <name>`
2. Write the SQL body into the created file
3. Push to main — **migrations auto-apply from CI**. Do NOT run `supabase db push` by hand: it applies every pending migration in your working tree, including other sessions' unmerged ones.

## Client Reads — scope to the caller in the query, and read the error

**RLS is a ceiling, not a filter.** It bounds what a caller *may* see, not what a query *will* return. A read meant to fetch "my row" must say so itself (`.eq("user_id", auth.user.id)`), never leave it to the `auth.uid() = user_id` policy. The moment any wider policy exists on that table (an admin read, a DM read over campaign members, a shared-content read), the same unfiltered query returns more than one row for exactly the accounts that policy covers, and `.single()` / `.maybeSingle()` fails for them and only them.

**Never destructure `data` alone.** `const { data } = await supabase...` turns every failure into "no row", which is indistinguishable from a legitimate absence. Take `error` too and throw it, so TanStack Query reports it and Sentry sees it.

Both together are what locked the admin out of the whole app on 28 Sep 2026. `useSubscription` read `user_subscriptions` with no `user_id` filter (since April) and dropped the error; `user_subscriptions_select_admin` (May) made that read return all 31 rows for the admin, so the admin's subscription had silently been `null` for five months. Nothing depended on the row for an admin until the #919 Terms gate, which correctly fails closed on a missing `terms_version`: `accept_terms` succeeded, the refetch still read `null`, and the gate never closed. Fixed in `54877bcf`. A bug that only exists under a wider policy is invisible from every narrower account, so no ordinary test run finds it.

**A gate that blocks the whole app must be exercised as every kind of account it can meet**: an ordinary user, the admin, and (for #919) a parent and a child. Failing closed is right for a consent or safety gate, which is exactly why a wrong input to it costs the whole site rather than one widget.

## Live Data — push through the campaign channel, never poll

**Data another client can change reaches the screen through the campaign doorbell (`useCampaignLiveSync`), never a `refetchInterval`.** There is one channel per campaign, one registry of what it carries, and one way to extend it. A poll is not a simpler version of that; it is a second sync mechanism that nothing else knows about, costs a request every few seconds per open tab whether anything changed or not, and hides a subscription that is missing.

This is written down because it went wrong at scale. The quest runtime (#755, #850) never joined the channel, and four queries polled at 5s instead. Because they fired out of step, a DM with the app open sent a runtime request about every second, around the clock, visible in devtools as a wall of calls "initiated by Sentry" (Sentry wraps `fetch`, so it is named as the initiator of *every* request; that attribution means nothing). Fixed in `20260928225909`.

**There is one route: the table rings its campaign, and the client refetches.** A change rings once per transaction, at commit, as a Realtime Broadcast message on the private topic `doorbell:<campaign id>` that names what changed and never carries the row (the "thin event", or notify-then-fetch, pattern). Every client then re-reads through its own RLS, so a player is told *that* something changed and only ever reads what they may see. Only campaign members can join the topic (`private.can_hear_realtime_topic`).

To make a table live: give it insert, update and delete ring triggers through `public.signal_campaign_change()` (rows with `campaign_id`) or `signal_parent_change(...)` (rows that hang off a character, place, quest, faction, recipe or playlist), map its signal to the query keys that read it in `SIGNAL_KEYS` (`src/lib/campaignLiveSync/registry.ts`), and add it to `supabase/tests/live_sync_registry.test.sql`, which holds every campaign-reachable table to "rings, or exempt with a written reason" and which `campaignSyncTables.test.ts` holds equal to the client registry. State kept outside TanStack Query (the chat list, the audio stream, the encounter runner) listens through `onCampaignRing` / `onCampaignReconcile` (`src/lib/campaignLiveSync/rings.ts`) instead of opening a channel of its own.

**Never subscribe to `postgres_changes`, and never add a table to the `supabase_realtime` publication.** That was the old second route, and it is gone on purpose (#999 4.2, `20261009233206`): any `postgres_changes` subscription keeps Realtime polling the database's replication slot about once a second, decoding the whole write-ahead log and checking every change against every subscriber's RLS, whatever changed. On 9 Oct 2026 that loop was 91% of all database execution time, against about a thousand writes to live tables in two days. Broadcast is read by a streaming replication connection with no polling.

**Every tab hears every ring, its own included.** The tab whose write caused a ring refreshes from it like everyone else, so a write's side effects (a craft that also fills the party inventory, a purchase that moves a player projection) reach the writer without the mutation knowing about them. A mutation may still write or invalidate what it changed for immediacy, but it does not have to enumerate every root a trigger touches. This replaced a per-tab origin header that let a tab skip its own rings: it cost every side effect the mutation forgot, it let a stale refresh drop a chat message the sender had just posted, and supabase-js sends global headers to Edge Functions too, whose CORS refused it. State that holds local edits a re-read could overwrite (the encounter runner) guards that itself, per member, rather than by ignoring rings. A writer that declines to refetch on purpose (the dashboard layout, saved on every drag) stays exempt from ringing, with its reason in the registry test.

**Moments travel on the table topic, and nothing else does.** A ping, a measure line held across the battle map and a stroke drawn on it are not records: they last seconds or a turn and nothing keeps them. They go as Broadcast messages on two private topics: pings on `table:<campaign id>` (#1125, `20261103093426`), which members of that campaign (DM and players) may send on and hear, and the DM's measures, drawings and clears on `table-dm:<campaign id>` (`20261103093434`), which only the DM may send on. Realtime authorizes a sender when it joins a topic, never per message, so a mark only the DM may make is taken only from the topic only the DM may send on; `useTableChannel` validates every payload as untrusted. This is not a second sync route: nothing on it is ever stored, refetched or registered in `SIGNAL_KEYS`. Data that outlives the moment still rings the doorbell, which stays receive-only.

**The sanctioned polls.** A poll is right only when there is no ring to listen for, or none this client may hear, and each must say why at the call site:

- **Progress of a server job the user started** (document-import extraction, tile-pack generation runs). `refetchInterval` must be a *function* that returns `false` once the job settles, so an idle screen sends nothing. A bare number here is the bug.
- **State outside any campaign channel**: an account-level wait, such as a child account waiting on a parent's emailed consent.

Anything else with a `refetchInterval` is a missing subscription. Add the subscription; do not tune the interval.

## Post-Mutation Navigation

After a create or a delete, navigate back to the list view — this confirms the action succeeded.

- **Create** → `router.push('/resource-list')`
- **Delete** → `router.push('/resource-list')`
- **Save (edit), in a Save/Cancel form** → `router.push('/resource-list')`

Never stay on the detail/editor page after one of those, or navigate to the newly created resource's detail page. The list view is the success feedback. In the case of nested resources (e.g. locations), navigate to the parent resource's detail page instead unless its the top of the hierarchy.

**Editors are moving to autosave, and an autosaving editor has no save to navigate after** (the maintainer's direction, 3 Oct 2026: "given the chaotic nature of a dnd game perhaps self-saving fields are the better solution for all forms"). A form converts when work touches it, never in a sweep, and through `useAutosave` + `AutosaveStatus` rather than a hand-rolled debounce. In such a form the status line ("Saving…", "Saved") is the success feedback, so editing stays put; the action bar's Cancel becomes **Done**, which leaves the editor without navigating anywhere new. Create keeps one explicit first save (there is no row to autosave into until the record exists) and still navigates as above; delete still navigates as above. In the Atlas the list *is* the tree, so a created place landing on `/locations?at=<id>` is landing on the list with the new place selected, not on a detail page. The place's Details form (#958) is the first conversion; the quest beat and quest overview forms already saved themselves.

## Git Conventions

Conventional-commit subject (`feat(npcs): …`, `fix(atlas): …`), and one trailer:

```text
Co-Authored-By: <Model Name> <noreply@anthropic.com>
```

**Model name only — no parenthetical session details.** `Claude Opus 5`, not `Claude Opus 5 (1M context)`. Git keys a co-author on the whole name, so the suffix forks one model into two contributors: across the history so far `Claude Opus 5` splits 123/19, `Claude Opus 4.8` 203/18. A context window is a property of the session that produced the commit, not of the change or of who wrote it, and nobody reading the log later can act on it.

Recording *which* model wrote a commit is deliberate and worth keeping — fifteen have contributed here. It is only the session configuration that does not belong.

**This overrides the trailer template in your own instructions.** Several harnesses ship a fixed example that includes the suffix, which is where every one of those 366 commits came from — an agent following its default rather than disobeying anything. Follow the form above instead; that is what this section is for.

Existing history stays as it is; a `filter-repo` pass over 1,700 commits would invalidate every hash already cited from a closed issue.

## Tests — each one names the bug it fails on

Writing, reviewing or trimming a test means invoking **`/test-discipline`** first. The 27 Oct 2026 audit (#1116) found the suite wide and shallow: about 16% of tests would let no bug through if deleted, and planted one-line bugs in guard clauses (a cancelled confirm that still deleted, an age check off by a day, a portrait gated on the wrong field) were caught only 56% of the time. A test count is not a measure of safety. A test earns its place by failing on a bug no other test catches, and every guard you add needs a test you have watched go red with the guard removed.

## Work Tracking

GitHub issues on `irongollem/grimoire` are the single source of truth for open work. When you finish something, close the corresponding issue with `mcp__github__update_issue` (`state: closed`).

There is no change log to update. The record of what shipped is the git history, and the record of *why* is a comment at the point of the decision — put it in the code, the migration, or the relevant `context/features/` doc, where the next person to touch that line will actually be standing.

## Feature Docs Never Say What Is No Longer True

**The docs in `context/features/` are written mostly for AI, to find its way around the app quickly. So their detail stays:** an issue number, a date or a line of history is often how an AI finds the decision behind a piece of code, and why the obvious alternative was already tried. Do not strip it.

**What a doc must never do is state something that is no longer true.** When a change makes a sentence false, fix or delete that sentence in the same change; do not append the new truth under the old one, so the reader meets two answers and has to guess which is current. History that is marked as history ("until #1291 the class was also on `party_members`") is fine; an old description left standing as if it were current is the bug.

A rewrite of the existing docs to strip their history was tried on `combat-encounters.md` (#1295, #1303, 29 Nov 2026) and dropped: it saved no lines and 2% of the words, and what it removed was the detail an AI uses.

## Don't Do This — things that already went wrong once

**When a session does something avoidably wrong, it adds a line here before it ends.** One line each: what not to do, what it cost, what to do instead. This list is for mistakes no check catches. **If a test, a lint rule or a CI step can catch it, build that and leave the line out**; a line here is the fallback, because it only works when it is read. A line whose check now exists is deleted.

- **Don't `git add -A <dir>` or `git add .` in a checkout.** Several sessions share one worktree; on 29 Nov 2026 a sweep of `src` put another session's two finished files into a commit about something else. Stage the paths you changed, by name.
- **Don't recognise a rule by matching a name.** Powerful Build was found by five species names, so the library's own Loxodon ("Heavy Frame") and every homebrew species missed it (#1288). Read the trait, the tag or the flag; if the data cannot say it, make it able to.
- **Don't work out on the client what the server enforces.** The level-up wizard derived its pick counts from a cached table while `apply_level_up` enforced the live one, and a data fix left every open tab refused (#1287). Ask the function that enforces.
- **Don't tell a reporter a thing does not exist before searching for it by what it does.** A customer wrote "ChatGPT" and the triage answered that there is no ChatGPT integration, then fixed the in-app generator. They meant the MCP server (`supabase/functions/mcp`), which was the path with the bug (#1285). An outside tool acting on Grimoire is the MCP until shown otherwise.
- **Don't date an announcement in the future.** Every account created before `publishedAt` reads its dismissals at boot, so a date one day ahead cost each fresh account a request and failed four performance budgets. Date it the day it ships.
- **Don't push without `npm run arch:graph`.** `oxlint` passing is not the lint job passing: the same CI job runs the import-graph rules (`lib` below `composables` and `stores`), and a `lib/` file importing a composable failed it. It takes seconds and needs no lock.
- **Don't call `supabase migration new` with stdin open in a script.** It reads stdin into the new file and waits forever. `supabase migration new <name> </dev/null`.
- **Don't answer "is it already there?" from other files doing the same.** Seventeen `lib` files imported from `composables` and the eighteenth was still an error, because the seventeen were type imports or exempted. Run the check; precedent in the tree is not the rule.

## The Knowledge Graph — query it before you grep for structure

There is a graphify knowledge graph of this repo, built per checkout (it is gitignored). **First run `npm run graph -- --check`** (exit 0 fresh, 2 missing, 3 stale; instant). Missing or stale: `npm run graph` rebuilds the code graph in about a minute, or use ripgrep; never answer from a graph the check calls stale. **When it is fresh, reach for it before ripgrep for any question about structure or consequence** — "what depends on X", "what breaks if I change Y", "how does the level-up flow hang together", "what connects the encounter runner to the quest runtime". One traversal beats a dozen greps across 2,500 files, and it answers the question greps cannot: *why*. The doc extraction stores design rationale as node attributes, so the graph remembers things like why `guard_item_entry_anchors` exists (a `WITH CHECK` policy cannot see `OLD`) or why the disguise rule withholds the true name from the model rather than instructing it to hide one.

```bash
graphify query "how does a player claim a character?"   # BFS traversal, broad context
graphify query "..." --dfs                              # trace one specific path
graphify affected "useCampaignLiveSync"                 # reverse traversal: what breaks if I change this
graphify path "EncounterRunner" "quest_runtime"         # shortest path between two things
graphify explain "useCampaignLiveSync"                  # plain-language node explanation
graphify god-nodes                                      # the architectural hubs, most-connected first
```

`affected` is the one to reach for before a refactor — it walks edges backwards, so it answers "who depends on me", which is the question a forward search keeps failing to answer.

Ripgrep is still right for a literal string, a single known symbol, or anything where you already know the file. The graph is for breadth and for consequence.

**It does not know the database.** This is the limit that matters here, and it is not a small one. The graph contains the `.sql` *files*; production runs the *applied* schema, and those diverge — see the schema-drift rule in the migration section. Every bug found in the 28 Aug 2026 security pass lived in `pg_policies`, `pg_proc` and `reloptions`: a policy whose `WITH CHECK` never consulted `campaign_id`, a view that lost `security_invoker` because a later `create or replace view` silently reset it. No source-level tool can see any of that. **For RLS, grants, policies and function bodies, query the live database, not the graph.** Treating the graph as authoritative there is how you conclude a boundary is sound when it is not.

**Rebuild it, don't trust it blindly.** `graphify-out/` is gitignored — derived, per-checkout, and full of absolute paths that have no business in a public repo. It also starts drifting the moment anyone commits, which is why `npm run graph` stamps the commit it was built at (`graphify-out/BUILT_AT.json`) and `--check` counts the files changed since. `npm run graph` re-extracts code only, with no model call. The design rationale in the doc extraction comes from the `/graphify . --update` skill pass, which needs a model; run it when docs changed, then `npm run graph`, because only the script writes the stamp. It is strongest for a named symbol (`affected`, `path`, `explain`); a plain-English `query` starts from keyword matches and can wander.

**The SQL parser is required, and `npm run graph` refuses to build without it.** Without `tree_sitter_sql`, graphify skips every `.sql` file and mentions it once in a warning you will scroll past: the entire `supabase/` layer, silently absent from a graph that otherwise looks complete. `uv tool install --upgrade "graphifyy[sql]"`. With it, about 11,000 of the graph's nodes come from `supabase/` (30 Nov 2026).

## Seeing the App — local sign-in

You can look at the running app. Do it before reporting UI work as done; a green build says nothing about layout, density, or whether a control reads as chrome.

```bash
npm run db:start     # local Supabase (skip if already up)
npm run dev:auth     # ensure local accounts + known password
npm run dev:buckets  # create the storage buckets a fresh local stack lacks
npm run dev          # already --mode localdb
```

**Run `dev:buckets` before testing anything that uploads.** `src/lib/storage/buckets.ts`
declares fifteen buckets; only five were ever created by a migration, and the rest were
made by hand in the dashboard — so they exist in production and in nobody's local stack.
Their RLS policies are present in the squashed schema, which is why this never failed in
CI: a policy on a bucket that does not exist is inert. The symptom is an upload that dies
at the storage call while every gate stays green, and it silently makes NPC portraits,
monster and item art, location maps, spell/trap/puzzle images, soundboard audio and the
Chronicle and Scriptorium embeds untestable locally.

This is a script rather than a migration on purpose. Object writes now go to Cloudflare R2
(#577); the Supabase buckets survive only while the stored bytes may still be needed and
are slated for removal once R2 is proven. A migration runs everywhere, so provisioning
this way would create buckets in production — adding to the set being torn down, including
`puzzle-images`, which production does not have at all. Like `dev-auth.ts`, the script
reads the running stack's own keys and refuses to address anything but loopback, so
"cannot touch production" is a property rather than a promise.

`scripts/dev-buckets.data.ts` restates the registry because a node script cannot import
`buckets.ts` (it reads `import.meta.env` at module scope). `src/lib/storage/bucketRegistryMirror.test.ts`
holds the two equal, so adding a bucket to the registry fails the suite until the script
learns about it.

`dev:auth` (`scripts/dev-auth.ts`) sets `grimoire-local-dev` as the password on three **local** accounts and prints them. It reads the running stack's own keys from `supabase status` and **refuses to run against anything but loopback**, so it cannot address the hosted project. Remote work still needs a real token, via the Supabase MCP as usual. Player-portal surfaces specifically need the player fixture: `/play` is lens- and role-guarded away from DM accounts, so no amount of DM-fixture testing reaches them.

**It needs no seed and no host `psql`.** With no `seed.sql` it makes a synthetic admin and a campaign of the fixture's own (four places, six people), and every fixture step builds on that; without `psql` on the machine the scripts run the one inside the stack's database container. A machine that must not hold a dump of real data runs `db:start` and `dev:auth` and nothing else that reads production (`dev:library`, `dev:demo`, `dev:campaigns`).

**Sign in as `dm-fixture@example.invalid`, not the admin.** `seed.sql` is a dump of real data, so every row belongs to whoever pulled it — the admin — which leaves the admin as the only account with anything in it. That is precisely the fixture that hid #736: an RLS-scoped read path tested clean as admin and broke every real user. `dev:auth` clones a campaign and its locations onto a plain non-admin user for this reason. Use the admin login only when you are specifically exercising an admin path.

The inverse also holds, so "not the admin" is a default and not a rule: an admin-only bug is invisible from `dm-fixture`. Anything every signed-in account passes through (a sign-in gate, the layout shell, a subscription or plan read) is an admin path too, and needs one pass as the admin as well. See [Client Reads](#client-reads--scope-to-the-caller-in-the-query-and-read-the-error) for the case that proved it.

Do **not** add an `import.meta.env.DEV` auto-login to `src/` instead. The repo is public, so auth-bypass-shaped code is readable whether or not it ships; and because every read is RLS-scoped on `auth.uid()`, a faked client session renders zero rows — you would be checking layouts against an empty world.

**`npm run dev:import-fixture` gives the DM fixture a document import already sitting in review**, so the paste-a-page and settings-wizard review screens have something to look at without spending a real AI extraction call. It seeds one `document_imports` row (a wholly invented flooded-mine adventure) exercising every review state at once — library and campaign name matches, a full-stat-block monster, a stats-free one, a plural that resolves to a singular library entry, and a branching quest spine — plus three campaign-owned "Goblin" monsters so the candidate picker is a real A/B/C choice. Costs nothing; run it again to replace its own row, or `-- --clear` to remove just what it made.

**`npm run dev:library` brings the local shared library in line with production** (#953). `seed.sql` loads *after* the migrations, so an old dump undoes every data migration since it was pulled: one from before `20260722000002` files the SRD under `wotc-srd` with no 2024 edition, and a fixture campaign enabling `srd-2014` / `srd-2024` reads no SRD content at all, which makes a local repro of a monster or spell bug fail for an unrelated reason. The script upserts every `library_*` content table plus `content_sources` and the canonical art from production (filtered GETs only, like `dev:demo`), keeps local-only rows an older dump's data may still reference, and moves campaigns off `wotc-srd`. `-- --check` compares row counts. Run it after any `db:reset` from an older seed.

**`npm run stat-blocks:structure -- --write` after any `db:reset`, after `dev:library`.** Stat blocks carry a `structured` payload per action and a typed `defenses` (#1017), and `seed.sql` loads after the migrations, so an older dump puts prose-only stat blocks back into `library_monsters`, `monsters`, `npcs`, `companions` and `hall_of_heroes` (the dump loads underneath the write guard `private.guard_stat_block_shape`, which only sees later writes). The client reads only the structured shape, so those monsters render with no defenses and nothing to roll until the script has run. It is loopback-only unless given `--production`, which also needs `--yes-production` to write, and it never prints a row.

**`npm run dev:demo` puts the published demo campaign in the local stack**, which otherwise has none: the template is authored in production and never enters this repo, so locally `get_demo_status()` reports nothing published and the offer never renders. The script reads the template from production (filtered GETs only, with the service-role key from `.env.local`), replaces the local copy of it under the same author, and then signs in as `dm-fixture` and calls the real `load_demo_campaign()`, so the fixture holds what a new user gets. It then seats `player-fixture` at that copy with a pre-made character claimed, which is the only public campaign the player portal can be looked at in. It also reads the shared library rows the template points at (spells, items, sounds) where the local library lacks them. Run it again to refresh; `-- --check` reports state and changes nothing. It is also the campaign to have on screen for a screenshot: everything in it is public by design.

**`npm run dev:campaigns` puts the maintainer's commercial campaign, Late in the Kind Country, on the DM fixture, for testing lists at real volume.** Production has campaigns with hundreds of NPCs, locations and recipes; the synthetic fixture has a handful, so virtualisation, long scrolls and search speed were only ever judged on empty-ish lists. It copies that one campaign and no other (maintainer, 14 Nov 2026): it is marketing and demo material, so anything on the fixture may go into a promo film, while the maintainer's other campaigns hold real players or published adventures. A copy an earlier run made of another campaign is removed. The script finds the source account as the one local account with the admin role (the author `seed.sql` was dumped from; nothing identifying it is in the repo), finds its production campaign by that name (never the demo template or a demo copy), imports it locally with ids unchanged, then copies it onto `dm-fixture` with `private.copy_demo_template` and no version, so the copy is an ordinary campaign. Earlier copies are recognised as fixture-owned campaigns with no demo source, named like a source campaign, and purged only after the replacement import succeeds, so a failed import preserves the earlier copies. It does not copy the Hall of Heroes, a shared library the fixture already reads (its names are unique across accounts, so a copy could only collide). It seats `player-fixture` in the copy with a claimed character, and invents what only players write: about 40 journal entries, 40 discovered monsters, and 30 recipes shared with the character, all generic text. **The ownership rule is the point:** those campaigns have other people's rows in them (real players), and this stack is a laptop and the repo is public, so only the maintainer's own rows leave production. Every copied table with `user_id` is read with `user_id` equal to the source account, and `created_by` equal to it, in the GET itself; null creators are allowed only for `quest_beats`, `quest_beat_edges`, `quest_beat_attachments`, `quest_clocks` and `loot_placements`, while `quest_threads` requires an exact source-account match; tier-2 tables are read only for kept parents; then rows whose foreign keys point at a row that was not kept are pruned until stable, from the local schema's own foreign-key metadata. A column pointing at another account, or at campaign state the copy leaves out, is emptied instead. The summary counts what each step kept out, per table, and never prints a row; the campaign row's API keys and calendar feed token are dropped before the local write. Like `dev:demo` it is read-only towards production (filtered GETs and count requests, through `remoteRows` / `remoteCount`) and every write is behind the loopback guard. `-- --check` reports counts only and changes nothing.

**`npm run dev:showcase` puts one map that shows everything the Map Table plays on the DM fixture.** Run it after `dev:auth` and `dev:library` (it needs the fixture campaign, the published tile sets and the library monsters) with the app running (`npm run dev`, or `-- --app http://localhost:<port>`). It creates "Showcase: the Drowned Shrine" in the fixture's first campaign: a dungeon site with eight rooms, lattice and angled walls, closed, open, locked and secret doors and a grate, a rounded room from the brushed area layer, an invisible wall, flowing water, swaying trees, torches, braziers, a campfire and a placed light, in dim darkness. It is published the way a DM does it: the script signs in as dm-fixture in a headless Chrome and presses Publish in the Cartographer, so the transparent bake, the calibration and the v3 live snapshot are the app's own, and its Plan (rooms, ways, a locked and a secret door, a difficult-terrain zone) comes from that publish. It also creates "Showcase: the shrine guardians" (a Tiny, Medium, Large and Huge monster and a Huge NPC, with the party, in the round chapel) and "Showcase: Battlefield (picture only)", a place with a still and a grid. That still does not move: a moving picture lives in the browser's OPFS, which a script cannot seed. It recognises its own rows by name and replaces them, so run it again to refresh; `-- --check` reports state and changes nothing. It addresses loopback only and touches no other fixture row.

## Sanctioned Exceptions

Deliberate departures from the rules above and in the feature docs. They look like oversights, get "fixed", and regress — so they are written down.

- **Native `<textarea>` for AI-prompt fields.** The model-prompt boxes stay native rather than becoming `RichTextEditor`: the Familiar's composer, a generator card's concept box (`AskConceptBox`, or its `MentionTextarea` where the card takes @ mentions), a card's multi-line field (`AskFormField` with `multiline`), and `AdminPromptsTab`. Rich text in a prompt box is wrong: the model receives markup as content. Since #1270 every generator's inputs are a card in the Familiar's pane, so a new generator adds no prompt box of its own.
- **px is kept** for borders and outlines, box/text/drop shadows, `@media` / `@container` breakpoints, `9999px` pills, hairline dividers, and SVG user-space `<text>`. Everything else is rem. These are the cases where a rem value scales into a visual bug.
- **Crafting has no toast, on purpose.** The workbench already surfaces errors inline via `useCraftAttempt`'s `attemptError` (shown in `WorkbenchLedger`); a toast would double up. An absence cannot self-document, hence this line.
- **Four packages are denied install scripts and one is allowed — `npm approve-scripts --all` undoes the review.** The `allowScripts` field in `package.json` is a set of verdicts, not a warning to silence, and `"fsevents": false` / `"vue-demi": false` in particular read as oversights. They are not: fsevents ships a prebuilt `.node` with no `binding.gyp`, and vue-demi's `switchVersion(3)` copies files that already ship byte-identical to `lib/v3/*` on a Vue 3 project. Only `esbuild` executes anything real, and it is pinned so the pin expires with the version. The field is JSON and cannot hold comments, so the evidence for each verdict lives in `docs/npm-install-scripts.md` — read it before changing a line. Note the trap: `allowScripts` is advisory in npm 11.x, so a wrong verdict is invisible until npm starts blocking. A green build never validates a denial. See #707.
- **Native `<select>` is kept for small fixed option sets** — sort order, 3–5 choices that never change. It is not a styling oversight: one unlayered `select:not([multiple]):not([size])` rule in `main.css` sets `appearance: none` and draws the caret, because `appearance` governs only the *closed* control, so mobile still opens the native OS picker. That, plus free keyboard typeahead and accessibility, is why it beats a custom listbox here. Reach for `EntityCombobox` when the options are dynamic, numerous, or need search — not because a `<select>` looked wrong on macOS. See #561/#620.
- **The security advisor's findings are not a backlog, and its count is not the proof (#936, 30 Sep 2026).** This entry used to be a per-function ledger that rose by a line with every feature (87, 92, 102, 107, 112, 115). It proved each function had been *noticed*, never that its check *worked*: on 29 Sep 2026 only 33 of the 98 client-callable definer functions had a test showing they refuse the wrong caller. The advisor, meanwhile, saw none of the real holes. What each category means, and where its proof lives:
  - **`*_security_definer_function_executable`**, one per function a client can reach (#936 made every definer that RLS already covers `SECURITY INVOKER`; the header of migration `20260930224550` records why each survivor stays a definer). Expected in an app whose writes are RPCs, and *proven* by `supabase/tests/definer_refusal_registry.test.sql`: every such function is classified `refuses` / `self` / `public` and held equal to `pg_proc`, a `self` function must take no `uuid` (so it cannot name anyone else), and `src/lib/definerRefusalRegistry.test.ts` fails any `refuses` entry that no `throws_ok` / `is_empty` in `supabase/tests/` calls. **Adding a definer RPC means adding it to the registry and writing its refusal test with a positive control, in the same change; the suite fails until you do.** Do not count or write it up here. The one anon-reachable definer, `validate_app_invite`, is pinned by `anon_rpc_surface.test.sql`.
  - **`rls_enabled_no_policy`** (18): deny-all tables read only through definers or edge functions (the ten `*_embeddings`, `quest_embeddings` the ninth since #599 and `canon_embeddings` the tenth since #1226, `session_proposal_invites`, `campaign_text_screenings` (the AI table's screening verdict cache, read only by the server, #1021), `fight_sheet_spends` (the ledger that makes a fight's spend from a sheet land once, written only by `spend_from_sheet`, #1264), `parental_consent_requests`, `account_activity` (an own-row write would let an account opt out of the retention period), `private.demo_campaign_tables`, and `stored_objects` and `storage_usage` since #1182 (the storage ceiling is never shown, so no client reads them; an own-row write would let an account lower its own total)). A policy would *widen* access. This lint reads `private` too, unlike the definer lint.
  - **`extension_in_public`** (1): `pg_net`. Relocating it is a real migration, not a tidy-up.
  - **Any other category is a regression until explained.** Two have each shipped once unnoticed: `function_search_path_mutable` (now `function_search_path.test.sql`, every function in `public` and `private`) and `security_definer_view`, a view without `security_invoker` that ran as `postgres` and handed `ai_credit_ledger` to `anon` (now `view_security_invoker.test.sql`).

  The lessons that outlive the ledger:
  - **Compare the composition, not the total.** Both misses above hid inside a total that looked about right.
  - **A guard that is present is not a guard that works.** The 9 Aug 2026 audit checked that an authorization idiom was present, and every function passed, while `private.is_app_admin()` answered NULL and five "guarded" functions let everyone through. Ask what a predicate returns when the key or row is absent. That is why the registry demands a test that *calls* the function as the wrong person.
  - **The advisor cannot see policies or triggers.** #927 found `campaign_members_dm_all` letting any DM seat any account by writing a member row; no advisor category covers that. Read policies with the same suspicion as function bodies, against `pg_policies`, not migration text.
  - **Grep finds authorization badly.** The codebase uses four idioms (`auth.uid()`, `auth.jwt()`, `private.*`, `is_app_admin()`), and a body with none visible may be gated inside a `private.*` helper. Read the body before reporting a hole.
  - **Prefer `SECURITY INVOKER` where RLS already authorizes.** Every definer is a place where one bug bypasses RLS; a function that does not need to be one should not be.

- **Transient searches stay out of the UI stores, and that is not a Filter State Pattern violation.** The pattern governs filters *over the list on the page*. Two shapes are exempt and must not be "fixed" into the store: **dialog-scoped searches** (`NpcSetEditorModal`, `WorldBundleTab`), where a modal reopening with a stale query is the bug rather than the feature; and **add-pickers that empty themselves on select** — `StoreInventory`'s "Add item to inventory…" box filters a dropdown of items to *add*, and `addItem()` clears it, so persisting it would reopen the panel with a stale query and a poised dropdown. Same for the picker primitives (`EntityCombobox`, `TagPickerInput`, `GlobalSearch`) and the Scriptorium book kit's campaign search, which lists entries to add to the page, not the page's own list.

  The test is what the box filters: **the list already on screen → store; a popup of candidates → local `ref`.** A variable named `search` proves nothing either way — #723 listed `StoreInventory` as a violation on the strength of the name, and it was the one entry on that list that turned out not to be a list filter at all.

- **Saving an NPC, monster or spell lands on the bare list at every width, never back on `/npcs/:id`, `/monsters/:id` or `/spells/:id`.** Those paths are child routes of their list, so on tablet and up they draw the grid with the sheet as a modal over it, and for a while that was a recorded exception: "landing there *is* landing on the list". The maintainer found it weird in use (19 Oct 2026): the sheet you opened before editing reopens, which reads as being sent back into the record rather than out of it. Do not reinstate it on the strength of the nesting. Creating one still lands on the new record's sheet; the nesting argument was never made for that, and it has not been revisited.

  The test is the nesting, not the URL shape: a detail route may target its own id after a mutation **only** when it is nested under its list and the list stays mounted underneath. A standalone detail route must still go to the list. Delete still goes to the list at every width — there is no record left to confirm. See `context/features/npcs.md`, `context/features/combat-encounters.md`, `context/features/items-spells-crafting.md` and `useDetailModal`.

- **Creating a Scriptorium book or handout opens it, and that is not a Post-Mutation Navigation violation.** New handout is one click on a paper and New book one click on a template; both land in the editor (#1115). An empty new document in a list confirms nothing, and the editor saves itself, so there is no form to leave. Deleting a book still goes to the list.
- **Creating a nook opens it, and that is not a Post-Mutation Navigation violation.** *New nook* in Book Nook and *Bring it to life* on a place create the nook and land in its studio (`useStartNook`, #1142), as *New handout* does in the Scriptorium: a nook is nothing until its room has something on it, so an empty one in the list would confirm nothing, and the studio saves itself. Deleting a nook still goes to the list.
- **Starting a blank sheet or a painting on the page opens it in the Illuminator, and that is not a Post-Mutation Navigation violation.** *Blank sheet* and *Paint on this page* in the Scriptorium panel's Add to this page (#1181) put the paper, or a transparent page-sized picture, on the page and open the Illuminator on it with the Brush armed, as *New handout* opens its editor. An empty paper on the page confirms nothing, and the painting saves itself, so there is no form to leave. Cancel straight after starting takes the empty sheet or painting away again, so it never holds the free canvas; Done keeps it.
- **Starting a fight opens it, and that is not a Post-Mutation Navigation violation.** The Ready check's **Start the fight** with "a new encounter", and **Start a fight** while exploring a site, create an encounter anchored where the party is and land on its Play screen (`useStartFight`, #1125). Starting is the point of the action: an empty encounter in the list would confirm nothing, and the DM would have to find it and open it to begin. Creating an encounter from the Encounters list still lands on the list.
- **Starting a quest from a secret or a force opens it, and that is not a Post-Mutation Navigation violation.** *Start a quest from this* (#1279 item 32, `useStartQuestFrom`) creates the quest, ties it to the entry and lands on `/quests/:id`, because the DM's next act is to build its story; the quest list would confirm nothing they can act on. Creating a quest from the Quests list still lands on the list.
- **New NPC from this backstory stays on the backstory, and that is not a Post-Mutation Navigation violation.** On a backstory in the Canon page a small form (a name, an optional relationship) creates a hidden NPC tied to the character (a contact unless the DM picks another relationship) and leaves the DM where they are (`useNewBackstoryNpc`, #1226 story 10, #1258 item 25, #1279 item 12). The new person appears in the character's Connections block on the backstory, which is the list here and so the confirmation. It used to land on the new sheet, which lost the DM's place in the backstory.
- **Write lore about this person opens the lore it creates, and that is not a Post-Mutation Navigation violation.** On an NPC's sheet the button creates a lore entry tied `about` the NPC and lands on it in the Canon (`useNpcLore`, #1258 item 26), because the entry is made empty and the DM's next act is to write its passages; the NPC's sheet lists it under "Told of in", one click back.
- **"Copy to campaign…" does not navigate after it succeeds, and that is not a Post-Mutation Navigation violation.** The rule sends a create back to the list because the list *is* the confirmation. A copy-to-campaign (#598) creates its row in **another campaign**, which neither the page the DM is standing on nor its list can show — navigating to either would confirm nothing and would abandon the record they are still working on. The toast naming the destination ("Copied \"Ashen Warden\" to Curse of Strahd.") is the only confirmation available, which is why `CopyToCampaignDialog` emits the target's name alongside the count rather than just the count. The same-scope duplicate actions beside it — `ItemDetail`'s `cloneItem()`, `MonsterDetail`'s `duplicate()`, `ClassList`'s `duplicate()` — do land in this scope and keep their navigation exactly as the rule requires. The test is where the new row lands, not that a row was created.

- **`private.campaign_sync_pending` has no `updated_at` trigger and no RLS, and that is not a migration-rule violation.** It is the doorbell's per-transaction queue (`20261008234009`): every row is inserted and deleted inside one transaction and never updated, so there is no update to stamp, and it lives in `private`, which PostgREST does not publish, with every grant revoked; only `private.ring_campaigns` and the commit-time send (`private.send_campaign_rings`) touch it. It is not precedent: a table in `public`, or one whose rows outlive a transaction, follows the rules above.
- **`public.reveals` has no `updated_at` and no trigger for it, on purpose.** It is a log whose moment is `revealed_at`; its rows are never edited except `session_id` when the DM files one under a session, and a column nothing reads is a fact stored for nobody. It is not precedent for a table whose rows change.
- **Supabase "unused index" advisor hits are a known false positive here.** The stats window spans ~7.5 months and 16.1M scans, and the largest table holding a zero-scan index is small enough that Postgres prefers a sequential scan regardless. Do not drop indexes on the advisor's say-so — check the table size and query shape first.

## Brand Marks — third-party logos are not glyphs

A logo is not an icon. `src/lib/icons.ts` routes everything through `glyph()`,
which repaints the art in `currentColor` so it tints with the surrounding text.
Do that to someone else's mark and you have recoloured it, which its guidelines
almost certainly forbid — Spotify's ask for their green specifically. That is a
legal question, not a styling one.

So brand marks live apart:

- **Source of truth:** the vendor's official SVG, dropped into
  `src/assets/brands/<name>.svg` and **never edited** — not recoloured, not
  re-viewBoxed, not "optimized".
- **Rendered by:** `src/components/brand/BrandIcon.vue`, as an `<img>`. The
  browser draws the file exactly as shipped, so no stylesheet can reach inside
  and repaint a path. Each file is well under Vite's 4KB inline limit, so it
  still becomes a build-time data URI — no extra request.
- **Never `v-html`.** It was the first thing tried here and it is the wrong tool:
  a permanent injection vector bought nothing an `<img>` does not already give.

Scaling is fine and expected — a logo has to sit at the same weight as the label
beside it. Size it with utility classes (`h-4 w-4`) like any other icon. What is
not fine is recolouring it, distorting it, or scaling the axes independently.

Because `BrandIcon` takes a `name` prop it cannot go through `AppButton`'s
`:icon`; use the `#icon` slot. That is one of the documented legitimate slot
cases, not a workaround.

## Motion — panels animate through `src/lib/motion.ts`

Every animation that opens or closes a panel goes through this module. Not a
style preference: the same twelve-line transform had been hand-written into
`AppModal` and `ImageLightbox`, and `prefersReducedMotion` into four components,
each identical and each free to drift. A set of animations meant to read as one
system is exactly the thing that must not be re-derived per call site.

| You want                                    | Use                                                        |
| ------------------------------------------- | ---------------------------------------------------------- |
| A panel to grow out of the thing clicked    | `originTransform(origin, panelRect)` → `REST_TRANSFORM`     |
| A block to open to its content's height     | `<Transition v-bind="drawerTransition()">` over a `v-show`  |
| To honour the OS reduce-motion setting      | `prefersReducedMotion()` / `canAnimate(el)`                 |
| To tell Vue a JS transition finished        | `whenSettled(animation, done)`                              |

Three things that are easy to get wrong and are already handled:

- **`whenSettled` is not optional.** A cancelled animation *rejects*; uncaught,
  Vue never hears the transition ended and leaves the element mid-flight.
- **A drawer collapses its padding and borders, not just its height.** Left at
  rest, a padded drawer shuts onto a stub of empty card and an accordion's header
  rule hangs over nothing. `scrollHeight` also excludes borders, so a bordered
  drawer measured naively opens a hairline short and clips its own last row.
- **Distance wants duration.** A short hop is 260ms (`AppModal`); the soundboard
  widget crosses ~640px and needed 340ms, and `ImageLightbox` 380ms — below that
  the eye registers that something changed without seeing it travel, which
  defeats the point of animating it at all.

Reach for `canAnimate` before `el.animate`: Web Animations is absent in the test
DOM, so an unguarded animation makes a component untestable rather than merely
unanimated.

## Shared-Content Naming — say `library`, never `srd`

The shared/admin-provided content tables are `library_monsters`, `library_spells`, `library_items`, `library_species`, `library_rules`, plus the art tables `library_monster_art{,_canonical}`, `library_spell_art{,_canonical}`, `library_art_staging` and `library_art_defaults`.

**Do not call any of this "SRD."** Only ~660 of 3,541 `library_monsters` rows are WotC SRD. The rest is Kobold Press (OGL 1.0a; Black Flag under ORC) and EN Publishing. Labelling another publisher's book "SRD" misdescribes its licence — that is what #567 and #583 fixed. Name new shared-content tables, columns, RPCs, composables and types `library_*` / `Library*`. Per-source truth (title, publisher, licence) lives in `content_sources`, never in a name.

Three things still legitimately say "srd", and none of them is a mistake to fix:

- **Row ids** — `srd_owlbear`, `srd_srd_2024_owlbear`, minted by `stableSrdId()`. #583 left these alone on purpose; re-keying them means remapping twelve referrer columns, five of them jsonb.
- **The `srd/` storage prefix** and the storage policies keyed on it (see below).
- **Genuine SRD references** — the `'srd-2014'` / `'srd-2024'` `content_sources` keys, `srdConditions2014/2024`, and Open5e's own upstream keys in `source_document_key` / `source_record_key` / `library_rules.slug`. Those are foreign identifiers; rewriting them corrupts the join to Open5e.

**On screen, a row's source is its book's name, and nothing else.** "Library" is a word for code, not for the UI. A badge, a list-row tag, a sheet header, a read-only banner and a filter option all name the book through one rule, `useSourceTitles().labelFor(source, source_title)` (`src/lib/library/sourceLabel.ts`): the `content_sources` title by key, else the source a DM typed on their own row, else nothing. Never a generic marker ("Library", "Reference", "Official"): those had grown five different ways across the Bestiary, Vault, Codex and Dungeon Craft until the maintainer asked why one screen said "Library" and another "Grimoire Bestiary" (14 Oct 2026). On a card, `SourceBadge` sits on the title row beside the name, inside a wrapper `div` (Vellum lays `h3 + div` labels onto the picture), and never over the artwork, whose corners belong to the AI label and the entity's own chips. Our own books are titled "Grimoire `<Area>`" with the publisher "Dungeon Grimoire" and no "(homebrew)" in the title (`20261014100306`); a new one follows suit.

**Adding a text-id reference to shared content?** It cannot be an FK (shared ids are text, user ids are uuid), so add a check for it to `supabase/checks/content_integrity.sql` in the same migration. That file gates production deploys, and it is the only thing standing between an id transition and another silent "Unknown creature" outage.

## Storage Path Convention — Shared vs. Private Entities

Images for entities that are **shared/canonical** (SRD content managed by admin) and **private** (user-created content) live under different prefixes in the same bucket. Mixing them up risks wiping all canonical art when clearing a user's files, or exposing a user's private art to everyone.

| Entity type                         | Storage prefix | `is_canonical` | Example path                          |
| ----------------------------------- | -------------- | -------------- | ------------------------------------- |
| Canonical/SRD (admin-managed)       | `srd/`         | `true`         | `monster-images/srd/{uuid}.webp`      |
| DM personal override of SRD content | `{userId}/`    | `false`        | `monster-images/{userId}/{uuid}.webp` |
| User-created private entity         | `{userId}/`    | n/a            | `monster-images/{userId}/{uuid}.webp` |

A DM can replace a canonical SRD image with their own — that override lives in `library_monster_art` / `library_spell_art` under their `user_id` with `is_canonical: false`. It does **not** touch the `srd/` canonical file and does not affect other users.

**Note on the `srd/` storage prefix.** #583 renamed the shared-content tables from `srd_*` to `library_*` but deliberately left this storage prefix — and the storage policies keyed on it — alone: 1,193 objects across three buckets, 1,073 art-row `image_url`s, and public URLs already handed out. The mismatch between `library_*` tables and `srd/` folders is intentional. Do not "align" them without a migration that also moves the objects and rewrites the URLs.

**Rules:**

- Admin canonical uploads → `folderPrefix: "srd"`, `is_canonical: true`. Use the admin panel only.
- DM overrides of SRD content → default `{userId}/` folder, `is_canonical: false`. Never write to `srd/`.
- User-created entities → default `{userId}/` folder, no art table override needed.
- Every bucket that holds canonical art needs a storage policy for the `srd/` prefix gated on `is_app_admin()`. See migrations `20260514000003` (monster-images) and `20260514000004` (spell-images) as the reference pattern.
- Never store canonical art under a user UUID — if that account changes, every canonical URL in the DB breaks.
- When adding a new entity type that will have SRD defaults and user overrides, add the `srd/` storage policy to its bucket in the same migration that creates the entity table.

## Module Placement — where a new logic module goes

`src/lib/` is for genuinely cross-cutting infrastructure: `supabase`, `storage`, `utils`, `nav`, `icons`, `themes`, `hotkeys`, `sanitizeHtml`, `pricing`. If a module serves **one** feature, it does not go there.

| What it is                                            | Where it goes        |
| ----------------------------------------------------- | -------------------- |
| 5e rules computation (AC, HP, DCs, slots, attacks)    | `src/rules/` (moving into `src/systems/dnd5e/`, see below) |
| The 5e half of a system that is otherwise neutral     | `src/systems/dnd5e/<system>/` |
| Logic owned by one feature                            | `src/lib/<feature>/` |
| A multi-module subsystem, however many callers it has | `src/lib/<name>/`    |
| Static data tables with no logic                      | `src/data/`          |
| A lone utility used by three or more features         | `src/lib/` root      |
| A test-only helper shared across features (the Supabase fake) | `src/test/`  |

**Game-system logic lives under `src/systems/<system>/`, never inside a neutral module** (#934). The epic makes Grimoire's systems neutral one at a time: each keeps its neutral core where it was and its D&D 5e half moves to `src/systems/dnd5e/<system>/`. Dice went first: `lib/dice/` parses and rolls any expression, while advantage/disadvantage, the d20 crit and fumble rule and damage-type parsing live in `systems/dnd5e/dice/`. Currency went second, and went further: coins are not a system's rules but a campaign's config (`campaigns.currency`, `lib/currency/`), with the 5e set only a default in `systems/dnd5e/currency/` (`defaultCurrencyFor()` in the registry); see items-spells-crafting.md → Currency. Neutral code never names a system: the core defines a contract (for dice, `DiceRules` in `lib/dice/diceRules.ts`: the roll options a system offers, how it scores faces, how options combine), each system fills it, and `src/systems/registry.ts` is the one place that knows what each system offers and picks the active campaign's (`campaigns.game_system`; `activeDiceRules()`, `systemOffers()`, `useGameSystem().offers(feature)`). `src/systems/systemBoundary.test.ts` fails if a neutral folder or file imports from `@/systems/` other than through the registry, and the core itself not even that; a surface joins its list when it is made neutral. Features that are 5e by nature (spell mechanics, attacks, the character sheet) import `systems/dnd5e/` directly; they are shown only where the campaign's system offers their `GameFeature`. The nav, the player tabs, the dashboard catalogue, Settings and the route fence (`src/router/systemFeatures.ts`) all ask `offers()`, so a new 5e-only surface takes a `feature` tag rather than a check of its own. `src/rules/` and `src/levelup/` are all 5e and move under `systems/dnd5e/` as their systems come up.

Existing folders: `lib/audio/` (+ `audio/providers/`), `lib/battlemap/`, `lib/campaignLiveSync/`, `lib/canvasControls/` (the Photoshop/Figma wheel, zoom-key and Space rules every design canvas shares), `lib/dice/`, `lib/downtime/`, `lib/library/` (Open5e import + shared-content identity), `lib/tiptap/`. The Scriptorium (book editor) and its Illuminator are their own module, `src/scriptorium/`: a standalone section that reads other features' data through their composables (see its README). The AI table is the first vertical slice, `src/aiTable/` (its views, components, composables and lib live there; other code imports only `src/aiTable/public/`, and `npm run arch:graph` enforces it; see its README). Top-level `src/cartographer/` is the tile-pack **authoring** tool and is separate from `lib/battlemap/`, which is the live **encounter runner** — do not merge them.

**Consumer count decides root vs folder only for single modules.** `dice/` has a folder despite `dice.ts` having 45+ consumers, because `dice` + `roller` + `diceAudio` wire into each other and form a subsystem with its own boundary — same as `tiptap/`. `supabase`, `storage` and `utils` stay in root because each is one module with no internal structure that everything happens to call. Popularity is not the test; internal cohesion is.

**Name the folder after the consumer, not the vocabulary.** `lib/` grew to 136 flat modules because each one looked cross-cutting in isolation. Several were misfiled by name alone: `edgeTreatment` is photo edges (Illuminate), not map edges; `sceneGenerators` is an ambient soundscape, not a map scene; `staleChunkRecovery` is a service worker, not audio; `npcEncounterSync` is a pure encounter-state function, not realtime transport. Before placing a module, check who actually imports it (`rg "lib/<name>\"" src/`) rather than what it sounds like.

**Never group by shape.** `senses`, `movement`, `damageIcons`, `monsterDisplay`, `npcDisplay` and `partyMemberDisplay` are all "presentation parsers" and all stayed in root (`classChoices` was one too, until #999 5.2.2 filed it under `lib/player/`, the one feature that imports it). They serve several different features; a `lib/statblock/` holding them would be a folder named after what they resemble rather than who uses them, which is the same error as the misnamed modules above.

**Root must not import from a feature folder.** The crafting glyphs show the rule both ways. They used to sit in root as `craftingGlyphs.generated`, re-exported through `icons.ts`, because moving them under `lib/crafting/` while `icons.ts` still re-exported them would have made a 378-consumer root module depend on a feature folder. #999 resolved it the other way round: `icons.ts` stopped exporting them, and the Workshop imports `lib/crafting/craftingIcons.ts` (beside its data) directly, so the dependency points from feature to root and the path data left the startup bundle. When ownership and dependency direction disagree, dependency direction wins; when you can change who imports what, fix the direction instead.

### Composables — the folder is the domain the composable is *about*

`src/composables/` is subdivided the same way, into 30 domain folders mirroring the
names already used by `src/components/`. But the placement test is **not** the one
above, and reaching for the `lib/` rule here gives the wrong answer:

> A composable lives in the folder of the **domain it is about**. If it is about no
> domain — a UI or platform primitive — it stays at the root.

The difference matters because most composables are entity data-access wrappers
(113 of 196 wrap TanStack Query), and those are read by *everything*: `useParty` has
79 references across 22 areas, `useNpcs` 53 across 16. "Name it after the consumer"
therefore returns "the consumer is everyone" and pushes every entity composable back
to the root — which is precisely the 225-file flat bucket this replaced. `useQuests`
belongs in `quests/` because it is *about* quests, however many features read it.
Popularity is not the test here either; it is just a different non-test.

The 34 modules that stay at the root are the ones with genuinely no domain:
`useConfirm`, `useToast`, `useBreakpoint`, `useHotkeys`,
`useServerInfiniteScroll` (its server-paged sibling: the sentinel under the catalogue lists),
`useScrollRestore`, `useLazyMount`, `useDetailModal`, `useAnchoredPopover`,
`useModeSwitch`, `useTheme`, `useGlobalSearch`, `useScreenShake`, `useLocalePrefs`,
`useBulkSelection`, `useGridColumns` (column counts for `VirtualGrid`, mirroring a CSS grid's breakpoints or auto-fill),
`useListLayout` (a list's rows-or-grid choice, persisted per list, behind `ListLayoutToggle` and `EntityCollection`),
`useUnsavedGuard`, `useAutosave`, `useBarCreate` (a page's create action lent to the DM bottom bar's "+", behind `ListCreateButton`), `useLowArt` (the viewer's low-art switch, #1179: a display preference about every record's picture, so about no one domain), `useVisibleLoop` (a frame loop that runs only while its element is on screen, the tab is visible and motion is allowed, #1142), `useCanvasHand` (Space-as-hand and the zoom keys for a design canvas, with `lib/canvasControls/`), `useRecordDraft` (an editor's draft merged against the server copy, #946),
`usePrefetchOnIntent` (the `v-prefetch` directive: a link's route chunk and first read on hover, #999), the PWA trio (`useAppUpdate`, `usePwaInstall`,
`usePullToRefresh`) and the image trio (`useImageUpload`, `usePendingImageResolver`,
`useArtTabs`), and `useRowsByIds` (the shell of the by-ids readers: order-independent key, kept rows while a grown set loads, nothing requested for no ids), and `usePasteFiles` (Ctrl-V into a drop zone: the zone under the pointer, else the focused one, never a text field), and `useKeyboardSheet` (where a phone's on-screen keyboard leaves room, so a bottom sheet with a text box reaches from the status bar to the keyboard instead of leaving the bottom bar between them). Adding a 35th is a claim that the thing has no domain — check that
claim before you make it. (This list read 19 until 27 Sep 2026 while the folder held
21: count the folder when you add one, not the list. On 3 Oct 2026 it held 24 against
this list's 23, because `useAnnouncements` had been left at the root; it is about
announcements, so it moved to `announcements/`.)

A small folder is fine. `locations/`, `deities/` and `crafting/` hold one module each,
because a first-class domain having a home is worth more than the folder count; the
next one that arrives has an obvious place to go. Do **not** add `index.ts` barrels —
the repo has 7 of them on purpose (8 until #999 5.2.6 folded `src/calendars/` into `src/settings/`) and this directory has none.

Tests are colocated next to the module they cover — never a `__tests__/` directory.

## Component Granularity

**The shared control primitives are catalogued at `/dev/components`** (dev-only route, stripped from production). It renders every variant and size of `AppButton`, `SegmentedControl`, `AppSelect`, `AppInput` and the two action-row wrappers, in any theme via `?theme=<id>`.

Add a variant or size and you must add it to `BUTTON_VARIANTS` / `BUTTON_SIZES` in `appButtonVariants.ts` — a compile-time assertion there fails otherwise, so the catalogue cannot silently omit it. Check the page at a narrow width too: label collapse is invisible to lint, typecheck and unit tests, and has regressed twice.

**CRITICAL — reach for the primitive, never hand-roll the control:**

A new `<button class="px-2 py-0.5 border rounded …">` or `<input class="bg-muted border border-border rounded-md …">` is not a small local styling choice — it is a 263rd copy of a recipe that `AppButton` / `AppInput` / `AppSelect` already own, and it will drift. This keeps regressing because each site looks harmless on its own; #561 and #621 exist precisely because 410 buttons and ~34 fields had each made that call independently.

| You are about to write                                | Use instead                                 |
| ----------------------------------------------------- | ------------------------------------------- |
| `<button>` with any padding/border/radius/hover class | `AppButton` — variant + size, never classes |
| `<input>` with the field recipe                       | `AppInput` — tone + size                    |
| `<select>` with chrome (small fixed option set)       | `AppSelect`; dynamic/searchable → `EntityCombobox` |
| `<input type="checkbox">` — any, labelled or not      | `AppCheckbox` — size + labelRole + accent (#751) |
| A coloured pill whose colour means something          | `AppButton variant="tinted"` + `tone` + `emphasis` |
| A toggle/segmented picker                             | `AppButton :active` or `SegmentedControl`   |
| Any sort on a list                                    | `SortControl`, at the right end of the list's toolbar (on a phone, first in its "Sort and filter" sheet where it has one). Options are `SortOption`s (`lib/sortOptions.ts`): a plain noun ("Title", never "Title A–Z") and an `order` (`date` / `text` / `number`, or `fixed` for an order with no reverse), which words the direction ("Newest first", "A to Z"). Never segmented buttons (they read as the view toggles and filters beside them), never a chevron for direction, never ⇕ (the maintainer, 14 Nov 2026: one sort language everywhere) |
| A spinner: `animate-spin`, a ring, a lucide loader    | `BannerLoader` (sized by height); in a button, `AppButton :loading`; for a whole block, `LoadingSpinner` |
| A list body whose data has not arrived yet            | `ListSkeleton` in the variant the real items use (`rows` / `gallery` / `grid` / `text` / `tiles` / `stack`, with `columns` matching the list's track); a one-off shape no variant fits (a tree, a kanban) is composed from `SkeletonBlock` |
| A list that can grow without bound (a catalogue, a campaign's entities) | `VirtualGrid`, with `useBreakpointColumns` / `useAutoFillColumns` mirroring the CSS grid it replaces. Every card stays mounted otherwise: ~1,000 bestiary cards froze an iPhone (8 Oct 2026). Measure the row estimate on a real page |

The waving bookmark flag is the app's only loading indicator, at every size from a 12px button glyph to the loading screen; `loadingIndicator.test.ts` fails the suite if anything spins again, and holds the static boot splash in `index.html` equal to the component.

A skeleton is not a second loading indicator: it stands in for *content*, where the flag stands for *work*. The maintainer's direction (8 Oct 2026) is that a list shows its frame at once with shimmer rows shaped like what will land, never a blank page or a lone spinner, because on a phone a page that waits for its data reads as a tap that failed. `navigationPending` (`src/router/navigationPending.ts`) does the same one step earlier: a navigation whose route chunk takes longer than 100 ms shows `RouteSkeleton` instead of leaving the old page on screen, and keeps the old page mounted so a cancelled navigation loses nothing.

Every variant is rendered at `/dev/components` — open it rather than guessing which one matches. If none does, add a variant to `appButtonVariants.ts` / `fieldVariants.ts` / `checkboxVariants.ts` (the compile-time assertion forces it into the catalogue); do **not** fall back to a class string. A raw `<button>`/`<input>` is fine only when it carries *no* chrome — a bare word of clickable text, or a radio/file input. Checkboxes are **not** in that exception: the original carve-out assumed a checkbox carries no chrome, and measurement (#751, 21 Aug 2026) found 100 of them in twelve visual states — they route through `AppCheckbox`, whose one deliberate raw survivor (the `sr-only` travel chip in `EventModalTravelFields`) is named in its docstring.

`cn()` registers the #552 typography roles in tailwind-merge's `font-size` group, so a call-site `class="text-caption"` genuinely overrides a variant's `text-label-lg`. Overriding one token on a primitive is expected; re-declaring the whole box is not.

**CRITICAL — extract shared UI, never duplicate it:**

If two pieces of UI share structure and differ only in a few values, the structure becomes a component and the diff becomes props. Identify this *before* writing a second copy, not after.

- A list row with an image and action buttons → component
- A staging card with preview + search + checkboxes → component
- A collapsible panel with tabs → component

**Hard rules:**

- Template >300 lines is a signal to split, not a sign of completeness
- **Soft file max: 600 lines total.** If a file exceeds 600 lines, evaluate whether splitting is warranted before adding more code. If the file is already over 600 lines and you are about to add non-trivial code, propose a split first. Exceptions: pure data files (`src/data/*.ts`), generated types, and files where the size is intrinsic to the domain (e.g. a canvas renderer that cannot be meaningfully split). Always call out the exception explicitly.

  **It is a guardrail against 2000-line files, not a threshold that generates work — the maintainer's words, 14 Sep 2026.** A few tens of lines over is fine and needs no ticket. "Evaluate whether splitting is warranted" means exercise judgement, and for a CRUD editor that has honestly accumulated features the judgement is usually "leave it". The #598 session read it the other way and filed #883 against four detail editors at 631–696 lines; that issue was closed unactioned. So: do not open an issue, propose a refactor, or hold up a feature over a file in the 600–800 range whose size is ordinary accumulation. Act when a file is genuinely unmanageable, or when you are about to make a big file much bigger — which is what the number is there to catch.
- If two files share >30% of their markup, the shared part belongs in a component
- The parent (page/panel) wires data and config; the child owns layout and interaction
- Never create two half-baked copies that will silently diverge — one component with props beats two files every time
- Extract the shared part now, not "when we do the next one" — see [Leave the Plate Clean](#leave-the-plate-clean--read-this-before-you-report-anything-as-done)

## Filter State Pattern

Any list view with filters **must** store its state in its domain's UI store under `src/stores/ui/` (`useNpcsUiStore` in `npcs.ts`, `useQuestsUiStore` in `quests.ts`, …) — not in local `ref`s, not in `useLocalStorage`. This ensures filters survive navigation within a session without permanently polluting localStorage.

One store per domain, named for the domain folder the list belongs to, not one store for the app: until #999 5.2.5 every list's filters shared a single 1,500-line `useUiStore` imported by 179 modules: every domain's filter code rode in the boot bundle whichever page loaded, and a list's state sat among 284 unrelated members. (Re-renders were never the cost: Pinia tracks each member separately, so a component only reacts to what it reads.) App-wide shell state that is not a filter (the chat panel, DM/player mode, session state) lives in `useAppUiStore` (`app.ts`); who the DM is playing at the AI table lives in the table's own store (`table.ts`). A new domain gets a new file; a store reads another store's state through its hook, as `soundboard.ts` reads `dmMode` from `app.ts`. Keep `useStorage` keys stable when moving state between stores: the key, not the store, is what a user's saved state hangs on.

**Required for every filter set:**

1. Add state refs + a `hasActiveFilters` computed + a `reset*Filters()` function to the domain's UI store (`src/stores/ui/<domain>.ts`)
2. Wire the view/component to the store via writable `computed` getters/setters
3. Show a **Clear** button (visible only when `hasActiveFilters` is true) that calls `reset*Filters()`
