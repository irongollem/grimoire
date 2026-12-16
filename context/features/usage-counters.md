# Usage counters (#1437 d1, "Measure the paths")

Anonymous weekly counts of which screens and named actions are used, and on which screens clicks rage or go dead, so the UX audit can be rerun on data instead of counted by hand. **Anonymous means anonymous:** no account, campaign, entity, IP, device or timestamp finer than a week is stored.

## What is counted

| kind | name | where it comes from |
| ---- | ---- | ------------------- |
| `route` | the vue-router route *name* (`npc-detail`), never the path or query | `router.afterEach` in `src/composables/usage/startUsageCounting.ts` |
| `action` | one of fourteen fixed names: `fight_setup`, `fight_start`, `fight_end`, `fight_abandon`, `turn_taken`, `damage`, `heal`, `sheet_damage`, `sheet_heal`, `rest_short`, `rest_long`, `search_pick`, `search_command`, `quick_create` | one `count("action", …)` after the action succeeded, at the single place it happens |
| `rage_click`, `dead_click` | the route name where it happened | `src/lib/usage/clickSignals.ts` |

Each count carries `lens`: `dm` or `player`. Nothing else (no edition, plan or device: every extra dimension makes small cells easier to single out).

The action list lives in three places held equal by tests: `src/lib/usage/usageEvents.ts`, the `check` constraint and `record_usage` in migration `20261215145538_usage_counters.sql`. `usageEvents.test.ts` reads the migration.

## Why not Sentry Replay

The brief was "turn on Sentry's dead and rage click detection in replays". Those are Replay features, and Replay records the DOM, which for a DM is secrets and unrevealed plot. `sentryClient.ts` and `legitimate-interests.md` §3 and §5 say replay stays off. So the detectors are our own (`clickSignals.ts`): three clicks inside a second and 24 px is rage; a click on a button, link or field with no DOM change, navigation, focus move, scroll or input within a second is dead. They emit the kind and nothing else (no text, id, class, selector or position), and a `data-usage-quiet` attribute opts a control out (copy buttons, audio play, canvas tools, where "nothing visible happens" is the point). The finest grain is therefore the route: nobody can say *which control* was dead.

## Pipeline

1. `count()` (`usageBuffer.ts`, synchronous, imports nothing heavy) adds to an in-memory map. Nothing is persisted: a closed tab loses what it had not flushed.
2. The one gate is `configureUsage`'s `send`, set in `startUsageCounting.ts`. It fails closed: signed out, child link not yet loaded, a child account, the app admin, or an unknown lens means nothing is counted.
3. `usageFlush.ts` and `clickSignals.ts` load in one dynamic import **a minute after first paint** (`USAGE_SIGNALS_DELAY_MS`): the two chunks and a flush on a tab hiding would otherwise land in the first seconds that `player-cold` code requests and `resume` API requests are budgeted on. A visit under a minute is counted in memory and never sent. Flushing happens when the tab is hidden and every five minutes (never at boot), in calls of at most 60 items, through `record_usage(p_items jsonb)`. A failed flush puts the counts back for the next one.
4. `record_usage` (definer, registry kind `self`) takes identity from `auth.uid()` only to refuse signed-out callers, to no-op for child accounts and to rate limit through `check_rate_limit` (30 calls an hour; `rate_limit_events` therefore holds "this account flushed" for 25 hours, and never what). It refuses the whole call on one malformed item, clamps a cell to 200 per call, and mints new cells only within two ceilings: the week (4,000 cells) and the account (60 new cells per rolling 24 hours, its own `usage_new_cell` bucket in `rate_limit_events`, kept 25 hours, so a hostile account cannot fill the week and blind everyone). Over either ceiling the new cells are dropped and the existing ones still count.
5. `public.usage_counters (week, kind, name, lens, n)`: a Monday, deny-all RLS, no client grant, deleted after 26 weeks by `private.purge_expired_retention()`.

## Reading the numbers

- `npm run usage:report -- --weeks 8` (`scripts/usage-report.ts`, service role, read only): screens and actions by count, and rage and dead clicks per 1,000 views of the same route. Cells under 5 are never printed: the floor is per (week, kind, name, lens) cell, applied before anything is summed, as the RPC does, so a split such as `dm 1 player 4` cannot appear.
- `public.get_usage_counters(p_from, p_to)`: the same rows for the admin (`private.is_app_admin()`), also with cells under 5 hidden. Not shown in any UI.

Dead-click rates are a relative signal per route, not an absolute: a button that works through a canvas or an audio element looks dead. Mark those with `data-usage-quiet`.

## The privacy text this changes

The privacy policy lives in the marketing repo and needs this sentence (and `legitimate-interests.md` §8 is its register entry):

> When you are signed in, the app counts how often each screen and a short fixed list of actions (such as starting a fight or taking a rest) are used, and how often a click appears to do nothing. These are weekly totals with no account, campaign, content, IP address or device identifier attached; nothing is stored on your device, and children's accounts send nothing.

## Known limits

- `damage`, `heal` and `turn_taken` count what a person did at the UI entry point, once per action: a group hit or heal on six creatures is one, and automatic resolution, the autopilot and the AI table's solo host (`store.nextTurn()` and `adjustHp` called from code) count nothing. `store.passTurn()` is the button's call and counts only when the turn moved.
- The dead-click detector watches the whole body for a change within a second, so on a busy screen (animations, live rings) an unrelated change cancels pending dead clicks: dead clicks are undercounted there. Read the rate as a relative signal between screens, never as an absolute.
- The admin account is never counted, so the maintainer's own use is invisible.
- A cell of one to four is invisible by design, so a rarely used screen shows nothing until it is used five times in the window.
