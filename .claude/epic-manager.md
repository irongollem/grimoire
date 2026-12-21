# Epic manager: Grimoire's rules

Read by the global `epic-manager` and `overseer` skills (`~/.claude/skills/`). They hold the pattern; this file holds what is specific to Grimoire, and wins where they differ. CLAUDE.md still applies, above all "The Overseer Pattern".

## For the manager

- **Branch:** an epic lives on its own worktree and branch until it is done, and all its rounds commit there. Main stays clean. If the worktree has no `node_modules`, or its `package-lock.json` differs from the main checkout's, give it its own `npm ci` (a symlink then serves stale versions). Copy `.env.local`.
- **A round** is one story of the epic, or overlapping stories combined. No GitHub issue per round: the epic body is the tracker.
- **Design:** read the epic and its design record first (the CLAUDE.md design table names the feature doc). Every brief names its frame. Some child sessions cannot open claude.ai artifacts, so the canvas files go to `~/Repositories/grimoire-designs/<topic>/` (never committed) with a `README.md` of each frame's decisions, and the epic body names that path. If you cannot read the canvas either, ask the maintainer to export it.
- **Running log:** one Kepler task note, "Epic log", appended after every event.
- **Model choice:** orchestrator and reviewer on Sonnet; Fable only as architect, and as a second reviewer of **only the dangerous DB part** of a round (RLS, definers, destructive DDL). Approved after a trial on #1437 round 4. No separate re-check session: the manager verifies the fixes.
- **Boundaries in every brief:** `git commit <paths>` per story, no push, no GitHub writes, no `supabase db push`, no hosted-DB writes. A migration is made with `/new-migration` and applied to the local stack only.
- **The orchestrator's gate:** typecheck, `npm run arch:graph`, `npx vitest related` on its files, and `npm run build` once at the end.
- **The reviewer** also checks the diff against the design record, the frame and CLAUDE.md, and runs `/test-discipline review` on the tests.
- **Nothing disappears unasked.** A redesign's board keeps a "Removed or merged" table: every control, section or piece of information that exists today and the design drops. Before the first building round, ask the maintainer whether each removal is right (17 Dec 2026). A frame that merely does not draw something is not a decision to remove it. Every review lists what its diff removed, moved or hid, with the extra taps, and that list goes to the maintainer before the push.
- **Orchestrator sessions** stay open until the epic ends: they are the best place to ask about their round later. Archive reviewers once their findings are verified.
- **Push:** only when the maintainer has said pushes are fine for this epic. The gate, each step its own command:

  ```bash
  npm run typecheck
  npm run arch:graph
  npm test
  npm run build
  npm run perf:budgets   # CI does not run on a worktree epic branch: on #1437 rounds 4-9
                         # piled up +93 kB of DM first-paint JS unseen until this ran
  npm run test:maps      # when the push changes src/mapwright/
  node scripts/migration-rebase/cli.mjs --check   # when the round added a migration
  ```

- **GitHub (manager only):** after each round, tick its rows in the epic body (`gh issue edit`), and comment what landed, the commits, and anything the maintainer must decide. Close the epic when the whole thing has been looked at in the running app against its frames.
- **Answers** are recorded in the design record, in a comment on the epic, and in the brief of the round they affect.

## For the overseer

- **Conventions to quote in a spec:** no `any`, no `?? ""` coercion, Vue 3.5 props, tests colocated, primitives not hand-rolled chrome, rem not px. A story that writes tests gets the `/test-discipline` rules pasted in: each test names the bug it fails on, and each guard has a test proven to go red when the guard is removed.
- **Boundaries:** executors report needed SQL and never touch the DB.
- **Executor checks:** `npx vitest related <every file changed or created> --run`, vue-tsc, and `rtk proxy npx oxlint --config oxlint.json <files>`, reporting errors only for its own files. Never the full `npm test` or `npm run build` (Map Table, 1 Nov 2026: a session spent most of its time re-proving untouched code).
- **The overseer's gate:** `npm run typecheck` and `npx vitest related <the commit's files> --run` per commit; the full suite and `npm run build` once per push. The build is non-negotiable when any `.vue` file changed: vue-tsc and vitest have both missed a malformed SFC that only the build caught.
- **Conventions review:** the `conventions-reviewer` agent, scoped to exactly the story's files.
- **UI changed:** look at it running (`dm-fixture@example.invalid`, never the admin). **Schema changed:** `/ship`'s security audit path applies.
- **Landing:** commit by explicit path, so in-flight foreign work stays out. Get the maintainer's sign-off before committing a completed feature ("I think we're done, do you agree?").
