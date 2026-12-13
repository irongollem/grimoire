# Browser performance harness (epic #999)

Drives the **production build** in headless Chromium through five journeys under
a fixed CPU and network profile, and records the median of every metric over N
runs. Committed so every story in the epic reports numbers before and after the
same way. Local only: it talks to the local Supabase stack and never to
production. It measures a small **synthetic fixture** that is committed as code
(see below), so the numbers mean the same on every machine.

## The fixture

`npm run perf:fixture` (`scripts/perf/fixture.ts`) builds the world the journeys
load. It replaces `npm run dev:auth` for the harness: `dev:auth` clones data out
of `supabase/seed.sql`, a gitignored dump of real data that CI does not have and
that differs from machine to machine.

It creates, with fixed names and no randomness or clock-dependent content:

- `perf-dm@example.invalid` and `perf-player@example.invalid`, password
  `grimoire-local-dev`, the same local-only password as `dev:auth` (but
  different accounts, so it never disturbs your dev fixtures);
- one campaign owned by the DM, three party members (the player claims
  `Perf Rogue`, so `/play` works), one location, three NPCs, two notes (one
  pinned), one quest with three beats, one encounter, and no dashboard layout
  row, so the dashboard renders its default widgets.

Accounts go through the GoTrue admin API; everything else is plain inserts, so
the app's own triggers do the implicit work (DM membership, default content
sources, the quest's Main thread, the character claim). The campaign's
`ai_enabled` is set to `false` on purpose: left `null` the app opens the "Bring
AI to this campaign?" dialog over every page and the navigation journey cannot
click through it. Running it twice leaves the same state: it deletes the two
fixture accounts (matched by email, which clears what they own) and recreates
them. It needs `psql` on the path, like the other `dev:*` scripts.

Safety, mirroring `dev-auth.ts`; it refuses before touching anything unless:

- the keys come from `supabase status` (never `.env.local` or an environment
  variable that could hold a hosted key);
- both the API and the database address are loopback (`assertLoopbackStack`,
  unit-tested in `scripts/lib/dev-stack.test.ts`);
- the service-role key is the Supabase CLI's universal development key (JWT
  issuer `supabase-demo`; `assertDemoKey`).

Every delete is scoped to the two fixture accounts' ids; no other account's rows
are addressed. If the fixture is absent the DM sign-in fails and the harness
stops; if only the player cannot sign in, `player-cold` is reported skipped.

## Run it end to end

**Before a push, `npm run perf:budgets` does all of this in one command**
(`scripts/perf/ship-budgets.sh`): the fixture, a build into `dist-perf/`, a
preview on 127.0.0.1:4173, three runs of every journey and `check-budgets.ts`,
the same check CI's performance job runs after the push. `/ship` runs it
whenever `src/` changed. The steps below are the same thing by hand, for when
you want other flags or a comparison.

```bash
supabase status                      # local stack up (do not reset it)
npm run perf:fixture                 # once (idempotent): perf-dm / perf-player, password grimoire-local-dev
npx playwright install chromium      # once

# 1. build. The empty token is REQUIRED: without it the build uploads source
#    maps to Sentry using the token in .env.local.
SENTRY_AUTH_TOKEN= npx vite build --mode localdb

# 2. serve (127.0.0.1 explicitly: the default binds localhost, which the
#    harness's http://127.0.0.1:4173 cannot reach on some machines)
npx vite preview --mode localdb --host 127.0.0.1 --port 4173 --strictPort

# 3. measure (another shell)
npx tsx scripts/perf/run.ts --runs 3
npx tsx scripts/perf/run.ts --journey dm-cold --journey resume --runs 5 --out /tmp/after.json

# 4. compare two result files
npx tsx scripts/perf/compare.ts perf-results/<before>.json perf-results/<after>.json
```

Flags of `run.ts`: `--base <url>` (default `http://127.0.0.1:4173`), `--journey <name>`
(repeatable, default all), `--runs <n>` (default 3), `--out <file>` (default
`perf-results/<timestamp>.json`, gitignored), `--cpu <rate>` (default 4),
`--delay <ms>` (default 400). The profile is written into the JSON; `compare.ts`
warns when two files used different profiles.

Skip `vue-tsc` for harness builds; only the bundle matters.

## Profile

- **CPU**: `Emulation.setCPUThrottlingRate` 4x on every measured page.
- **Network**: every request to `127.0.0.1:54321` is held 400 ms (Playwright
  route, the #945 method). Localhost round trips are ~2 ms, which hides serial
  waits; with the delay a request that waits on another shows as a wave.
  The hold must outlast the main thread's stalls during the first render, or
  serial depth measures the runner's CPU instead of the page's waits. At 150 ms
  (until 24 Nov 2026) it did not: the campaign row was answered at 900 ms but
  handled at 1818 ms, so the locations count keyed on it, and the deck, started
  after other replies had landed and were counted a link deeper. dm-cold read 4
  to 6 on one commit (#1269), and locally at 14x CPU it read 6, 6, 5 at 150 ms
  and 4, 4, 4 at 400 ms. At 4x, 400 ms measures dm-cold's real chain, 2.
  Static assets are not delayed, so their cost is bytes and CPU only.
- Sign-in (setup) runs unthrottled. Viewport 1440x900.

## Journeys

| name | what it measures |
| --- | --- |
| `dm-cold` | `/dashboard` in a **new context holding only the stored session** (Playwright `storageState` = cookies + localStorage; no HTTP cache, no service worker, no IndexedDB). A returning user with empty caches. |
| `dm-warm` | Same, but the page first loads once (discarded), waits for the service worker to be active and the query persister to flush (3 s), then **reloads**. A returning user's next visit. |
| `dm-nav` | From a settled dashboard, clicks the real sidebar links to `/npcs`, `/encounters`, `/quests`. One measurement window per click. No FCP/LCP/TBT (client-side navigation paints nothing new). |
| `dm-npc-detail` | From a settled `/npcs` grid: rests on a card for 150 ms, clicks it, measures until the sheet's prose block is visible. The hover is what `v-prefetch` reacts to, so this journey is the one that shows the intent prefetch working. |
| `player-cold` | `/play` as the player fixture in a stored-session-only context. Reported as **skipped** if `/play` redirects (a stack without the fixture: the player is not seated at a campaign). |
| `resume` | Settled dashboard, tab hidden, then visible after more than the app's 60 s wake threshold (`hiddenReconcileMs` in `App.vue`). Measures what refetches. |

**How `resume` avoids waiting 60 s.** `createRealtimeHeal` measures the hidden
window with `Date.now()` and listens to `visibilitychange`. An init script
(`browser.ts`) shifts `Date.now()` forward by 61 s and flips
`document.visibilityState`, then fires `visibilitychange`. The app sees exactly
what a real minute away produces. (Playwright's clock API was not used: it
replaces timers too, which would stall the app's own timers and the Supabase
client.)

## Metrics

| metric | meaning |
| --- | --- |
| api reqs | requests to the Supabase origin, **excluding** `OPTIONS` |
| options | CORS preflights, counted apart (see traps) |
| serial depth | longest chain of API requests where each starts at or after the previous one finished. Parallel requests do not add to it. `depth x delay` is the floor of the load that parallelism cannot remove. Leaves out `BACKGROUND_REQUESTS` (`summarize.ts`): reads the app itself defers until after paint and idle, which nobody waits on. Pure function in `serialDepth.ts`. |
| api / js / css bytes | encoded bytes over the wire (CDP `encodedDataLength`); 0 for cache and service-worker hits. `vite preview` serves what the build emits, so JS bytes are not the production CDN's compressed figure: compare runs, not against the boot budget. |
| code reqs | code chunks and stylesheets (`.js`, `.mjs`, `.css`, or a Script/Stylesheet resource): what rises when the chunk graph fragments (#999 2.14). Gated. |
| total reqs | every real request in the window, preflights excluded: code, the document, fonts, images. Reported, not gated (see Budgets). |
| FCP / LCP | PerformanceObserver paint entries, ms from navigation start. **The app boots behind a static splash in `index.html`, so these mostly time the splash** (about 90 ms), not the dashboard. Use app ready and content ready instead. |
| app ready | ms until the static splash (`#boot-splash`, removed when Vue mounts) **and** the Vue loading screen (`.loading-screen`, shown by `App.vue` while auth and the campaign resolve) are both gone. Page loads only. Recorded by a MutationObserver in the init script (`browser.ts`). |
| content ready | ms until a journey-specific piece of real content is visible (`CONTENT` table in `journeys.ts`): a dashboard widget heading, an NPC card link, the quest groups, the Hearth title. For `dm-nav` it is measured from the click. `n/a` for `resume`. The weakest selector is `/encounters` (the page heading: the view has no list hook). A `data-perf="content"` attribute on each view's main data region would make all of these independent of markup; until it exists, a redesign of those elements means updating the table. |
| TBT | sum of the part beyond 50 ms of every long task starting after FCP |
| settled | ms from the window opening until the network was idle for 500 ms (the time of the last activity before that quiet gap; later requests are ignored) |

Also in the JSON, per step: all runs (each with `apiWaves`, every API request's
place in its serial chain), `representativeApiPaths` (method + path + query of
the run closest to the median settled time, no headers) and
`representativeAssetPaths` (that run's chunks, stylesheets, fonts and images,
path only), so you can see what was fetched and diff two result files request by
request. CI keeps its file as the `perf-journeys` artifact for 14 days.

Only API and code request counts repeat exactly run to run. Serial depth
varies with timing (see Budgets), bytes with compression and caches, and paint,
TBT and settled time with machine load.

## Traps

1. **CORS preflight looks like a duplicate request.** Supabase is cross-origin,
   so Chromium sends an `OPTIONS` before each real call. The harness records
   through CDP (`Network.requestWillBeSent` has `type: "Preflight"`) and counts
   them in `options`, never in `api reqs`. If `options == api reqs` that is
   normal, not a double fetch.
2. **Only `127.0.0.1:54321` is API.** Static assets are counted separately.
3. **Playwright disables the HTTP cache while a route is installed.** The
   harness re-enables it over CDP (`Network.setCacheDisabled false`) so the warm
   journey measures a real cache (`dm-warm` js bytes should be ~0).
4. **A fresh context is a true cold start; reusing one is a returning user.**
   The service worker and the persisted library cache (IndexedDB) live in the
   context, so `dm-cold` builds a new one per run.
5. **Sign in once, through the real `/login`.** The stored session is reused for
   every run (the access token outlives the harness). Use the fixture DM, never
   the admin.
6. **`vite preview` needs `--host 127.0.0.1`**, and the build needs
   `SENTRY_AUTH_TOKEN=` (see above).
7. Median over few runs is still noisy for timings; raise `--runs` before
   believing a 10% change in settled time.

## Budgets (story 0.4)

`budgets.json` holds a ceiling per journey step for three counts:
`apiRequests`, `codeRequests` and `serialDepth`. They were measured on the
committed fixture (`npm run perf:fixture`), so a laptop and CI read the same
rows. Times and bytes are never gated: they move with the machine.

**Only what the code decides is gated (#1146).** `totalRequests` used to be,
and it went red on commits that changed nothing it measured: a web font
(`crimson-pro-latin-400-normal-*.woff2` on `dm-cold`) or the loading flag's
image (`/brand/bookmark-cloth.webp` on `dm-npc-detail`) loads or not depending
on what is painted while the window is open. Fonts and images are still in
`total reqs` and in `representativeAssetPaths`; `codeRequests` is the count
that catches a fragmenting chunk graph.

**Serial depth is judged on the shallowest run, against a ceiling with
headroom.** Under the 4x CPU throttle the page issues one burst of parallel
requests over a few hundred milliseconds, so a late member can start after an
early one has been answered and is counted a wave deeper. `dm-cold` read 4, 5,
6 and 7 on the same commit, with the boot burst (`campaign_sessions` to
`notes`) split across waves 3 to 5. Timing only ever adds links that way, never
removes a real one: a request that waits on another always starts after it. The deepest of those requests were ones the app defers on purpose (the
placeholder focal points and the background indexing audit, started from an
idle callback), so whether the callback fired just before or just after a wave
was answered moved the whole journey by one; since #1226 they are left out of
the depth (`BACKGROUND_REQUESTS`) while every count still includes them. So
the minimum over runs is the closest to the real chain, and a real new wave
deepens every run, the minimum included. Even the minimum of three runs read 4
to 6 on `dm-cold` across main, so a depth ceiling is the deepest main has
measured, and the check asks for it to be lowered only when a step lands more
than two waves below it (`GATES` in `budgets.ts`). That is also why every CI
run, pull requests included, measures three times.

```bash
npx tsx scripts/perf/check-budgets.ts perf-results/<run>.json
```

**A breach fails the job, and the job does not block a release.** It runs on
every pull request and push, reports the journeys in the job summary, records
the history on main and runs the budget check. Over budget, the job fails and
the run is red; nothing in the release `needs` it, so the deploy still goes out.
Promote the job into the release jobs' `needs` once it has run stably for a
while. The budget step was `continue-on-error` until #1138, and that is how the
budgets sat over for a month behind green runs: a breach must be seen. The
boot-bundle budget inside `npm run build` (`bootBudgetPlugin`) is a hard gate
either way.

Rules for the check itself:

- Over budget exits 1 and prints an OVER BUDGET table with every run's value.
  Exactly at budget passes.
- **Below budget passes but prints a hint: lower the budget in the same change.**
  A story that removes requests or waves edits `budgets.json` to the new
  numbers in its own commit; otherwise the slack lets the next story give the
  win back unnoticed. The hint names the new budget: the measured count, or for
  serial depth the shallowest run plus its headroom.
- **`codeRequests` has a tolerance of +3 files (`CODE_REQUESTS_TOLERANCE` in
  `budgets.ts`, read by `perf:code` too).** Over budget by 1 to 3 prints a
  WARNING naming the step and passes; 4 or more fails. A new file is often only
  a shared chunk crossing the 8 kB inline threshold, and over HTTP/2 a few small
  files cost little next to bytes and API round trips. Bytes, API requests and
  serial depth have none: one over fails.
- **Lowering leaves ~2% headroom on bytes.** The "new budget" for `jsBytes` is
  the measured value plus 2%, rounded up to a kilobyte (`suggestedCeiling`), so
  the next harmless change does not trip it. Counts take the measured value.
- A journey that was skipped or was not run is "no data", never a failure.
- A budgeted step that a journey which ran no longer produces fails (the
  journey changed shape), and a step with no budget is listed so it gets one.
- **The boot-bundle size is not in `budgets.json`.** One budget, one place:
  `bootBudgetPlugin` in `vite.config.ts` fails `npm run build` when the scripts
  and modulepreloads in `index.html` exceed `BOOT_BUDGET_GZIP_BYTES`. A story
  that shrinks the boot payload lowers that constant.
- Changing the fixture changes the counts. If you add rows the journeys load,
  re-measure and update `budgets.json` in the same change.

### Checking codeRequests before a push

```bash
npm run build && npm run perf:code      # /ship runs this after npm run verify
```

`scripts/perf/bundle/journey-code.ts` predicts each step's `codeRequests` from
`dist/` alone and checks it against `budgets.json`, so a chunk breach fails
`/ship` instead of the CI run after it. The build already says what a page
fetches: `index.html` lists the boot files, and each lazy `import()` carries
Vite's preload list (`__vite__mapDeps`) of every JS and CSS file it needs. A
step's count is the boot files plus the preload lists of the lazy chunks it
opens, less what earlier steps loaded, plus Vercel's two analytics scripts.
Built from e172531's CI run it reproduced all eight steps exactly, and with
`dm-cold` at its old budget of 82 it failed on `encounterCombatLogic`, the
chunk #1149 pushed past the 8 kB inline threshold.

Which lazy chunks a step opens (its roots) cannot be read from the build, so
`journey-code.json` records them from a real run, with each step's file names
so a breach can name what is new. When a journey starts opening a new lazy
chunk, the model undercounts; CI's performance job compares the model with
what it measured and leaves a warning saying so. Refresh from that run's
`perf-journeys` artifact, against a build of the same commit:

```bash
npx tsx scripts/perf/bundle/journey-code.ts dist --roots-from ci.json
```

`PRIMED_BY` in the script mirrors which journeys open the dashboard (and
`/npcs`) before they measure; change it with `journeys.ts`.

## History over time

On pushes to `main` the `performance` job in `.github/workflows/release.yml`
writes one JSON line and hands it as an artifact to `performance-history`, which
appends it to `history.jsonl` on the orphan `perf-history` branch
(`publish-history.sh`: creates the branch the first time, retries a rejected
push after refetching, never forces). The split is deliberate: the job that runs
`npm ci`, the build and the harness executes third-party code and stays
read-only; only the small job with nothing but git and `sh` can push. A line
holds the commit, date, profile,
every non-skipped journey's median metrics and the critical-path sizes from
`bundle/critical-path.ts --json` (recorded as data, not gated).

```bash
git fetch origin perf-history
git show origin/perf-history:history.jsonl > /tmp/history.jsonl
npx tsx scripts/perf/history.ts summarize /tmp/history.jsonl --last 20
```

A failed history push never blocks a release (`continue-on-error`): it loses one
data point. Nothing in the release needs the `performance` job (see Budgets), so
neither a budget breach nor a failed run holds a release back; a breach does turn
the run red.

Dry-run of the CI steps locally: build and serve as above, then
`run.ts --runs 3 --out perf-results/ci.json`, `bundle/critical-path.ts dist --json
perf-results/critical-path.json`, `check-budgets.ts`, and `history.ts entry`.
