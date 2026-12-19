---
name: epic-manager
description: Run a large epic as a manager session that delegates each round to a child Kepler session (Sonnet orchestrator with a Fable architect, running /overseer), sends an independent reviewer, and alone owns pushes and GitHub. Use when the maintainer says "manager pattern", or hands you an epic with several stories to drive across rounds.
user-invocable: true
---

# The Epic Manager Pattern

The pattern one level above [/overseer](../overseer/SKILL.md). `/overseer` runs **one
story** inside one session: the session's model specs and reviews, Sonnet subagents
type. The manager runs **an epic** across several sessions: each round is a child
Kepler session that runs `/overseer` itself, and the manager's own context holds only
the epic, the reports and the decisions. First used on #1437 (12 Dec 2026).

**Why it exists:** a single session driving a whole epic reads every diff of every
story and its context fills with code it no longer needs; and with several sessions
pushing, nobody owns the branch or the issue state. The manager keeps each round's
context fresh and is the one owner of pushes and GitHub.

## Roles

| Role | Runs as | Keeps | Never does |
| --- | --- | --- | --- |
| **Manager** (you) | the session the maintainer opened | the epic plan, round slicing, briefs, verifying fixes, the pre-push gate, pushes, every GitHub write, talking to the maintainer | write feature code, read whole diffs line by line (that is the reviewer's job) |
| **Orchestrator** | child session, `modelId: "sonnet"`, `role: "delegate"` | one round: consults a Fable subagent to architect it, then runs `/overseer` (Sonnet executors), commits per story on the epic branch | push, GitHub writes, migrations on a hosted DB, touching another round's files in flight |
| **Architect** | the orchestrator's own `Agent` subagent, `model: "fable"` | the plan for the round: module boundaries, data shapes, the hard calls | type the code |
| **Reviewer** | child session, `modelId: "sonnet"`, `role: "reviewer"`, `taskContext: false` | an independent read of the round's diff against the spec and the design | see the orchestrator's summary, edit files |

Cost setup (approved after a trial on #1437 round 4): orchestrator and reviewer on
Sonnet; Fable only as the architect subagent, and as a second reviewer of **only the
dangerous DB part** of a round (RLS, definers, destructive DDL), never the whole
review. No separate re-check session: the manager verifies the fixes itself.

## Before round 1

1. **Read the epic and its design record** (the AGENTS.md design table names the
   feature doc). Every round's brief names its frame.
2. **The branch.** The epic lives on its own worktree and branch until done; main
   stays clean. If the worktree has no `node_modules`, or its `package-lock.json`
   differs from the main checkout's, give it its own `npm ci` (a symlink then serves
   stale versions). Copy `.env.local`.
3. **The canvas on disk.** Some child sessions cannot open claude.ai artifacts. The
   design canvas's files go to `~/Repositories/grimoire-designs/<topic>/` (outside the
   repo, never committed) with a `README.md` of each frame's decisions, and the epic
   body names that path. If you cannot read the canvas either, ask the maintainer to
   export it there; rounds that do not depend on the look can start meanwhile.
4. **A running log.** One Kepler task note ("Epic log"), appended after every event:
   round started, reported, reviewed, fixed, pushed. It is what a later manager (or
   you after a context summary) resumes from.

## A round

### 1. Slice

A round is one story of the epic, or overlapping stories combined so nothing is done
twice. Slice by file overlap: two rounds touching the same files run in sequence. Do
not open GitHub issues per round (the epic body is the tracker).

### 2. Brief the orchestrator

`session_start` with `modelId: "sonnet"`, `role: "delegate"`, `mode: "auto"`, the
epic's worktree as `place`, and a `name` like `Mapwright r2: town generator`. The
brief contains:

- **The goal and the story's rows** from the epic, quoted, and the frame(s) to match.
- **Where to read**: the design record, the canvas path on disk, the owning feature
  doc, the files and idioms you already verified (`file:line`).
- **What earlier rounds built** and what they decided, in a few lines, so it builds on
  them instead of re-deriving them.
- **How to run it**: "Consult a Fable subagent (`Agent`, `model: \"fable\"`) to
  architect the round before any code, then run `/overseer` with Sonnet executors."
- **Files in flight elsewhere**: what another round still has open, by name.
- **Hard boundaries**: commit per story on this branch with `git commit <paths>`; no
  push, no GitHub writes, no `supabase db push`, no hosted-DB writes; a migration is
  made with `/new-migration` and applied to the local stack only.
- **Its gate**: typecheck, `npm run arch:graph`, `npx vitest related` on its files,
  and `npm run build` once at the end (it is a `.vue`-touching round's only proof of a
  sound SFC). Heavy scripts go through the lock. Not the full suite: that is yours.
- **How to report**: `session_send to:"parent" status:"done"` with the commits, what
  it decided and why, what it left open, and how to see it working.

### 3. Review

On the orchestrator's done report, start a reviewer: `role: "reviewer"`,
`taskContext: false`, `modelId: "sonnet"` (a stronger model only for a DB/security
round), `mode: "plan"` or `edit` with "change no files". Its brief is **the spec and
the commit range, not the orchestrator's summary** (an agent handed a conclusion tends
to confirm it). It reads the design record and the frame, checks the diff against
them and against AGENTS.md, and runs `/test-discipline review` on the tests. It
reports findings ranked, each with file:line and a failure scenario.

**Nothing disappears unasked.** A redesign's board keeps a "Removed or merged" table:
every control, section or piece of information that exists today and the design drops.
Before the first building round, the manager asks the maintainer whether each removal
is right (17 Dec 2026). A frame that merely does not draw something is not a decision
to remove it: the thing stays. Every review also lists what its diff removed, moved or
hid, with the extra taps, and the manager takes that list to the maintainer before the
push, because a missing detail is the one thing they will not spot themselves.

### 4. Fix and verify

Send the findings to the orchestrator (`session_send` as a prompt). When it reports
them fixed, **you** verify: read the fix commits for the findings that mattered, run
`npm run typecheck` and `npx vitest related` on the touched files. Then archive the
reviewer session; leave the orchestrator open until the epic ends (it is the best
place to ask about its round later).

### 5. Overlap the next round

Start round N+1 as soon as round N is in wrap-up (fixing findings), and tell it which
files round N still has in flight.

### 6. Push (manager only)

Push per reviewed section, never an unreviewed one, and only when the maintainer has
said pushes are fine for this epic. The pre-push gate, each step its own command,
heavy ones through the lock:

```bash
npm run typecheck
npm run arch:graph
npm test
npm run build
npm run perf:budgets   # CI does not run on a worktree epic branch: on #1437 rounds 4-9
                       # piled up +93 kB of DM first-paint JS unseen until this ran
node scripts/migration-rebase/cli.mjs --check   # when the round added a migration
```

A red step is fixed before the push (Leave the Plate Clean), by you or sent back to
the round's orchestrator.

### 7. GitHub (manager only)

After each round: tick its rows in the epic body (`gh issue edit` with the edited
body), and comment what landed, the commits, and anything the maintainer must decide.
Close the epic when the whole thing has been looked at in the running app against
its frames.

## Watching children without burning the window

- `notify: true` (the default for a delegate) wakes you on a child's report; you do
  not poll. `inbox_read` when a result shows unread items.
- Waiting is not a task. When every child is working and nothing is yours to do, end
  the turn and say what is running.
- No `send_later`, cron or PR subscriptions on your own initiative (the maintainer's
  global rule).

## Handing questions to the maintainer

A child that hits a decision the design does not settle reports `blocked` with the
question. Answer it from the design record if it is there; otherwise ask the
maintainer and do not let the child guess. Never re-open an approved decision;
correct only what the maintainer names.

**Every question goes through the `AskUserQuestion` tool, never as prose at the end of
a report** (the maintainer, 16 Dec 2026). Name the feature in the question itself (the
dialog may be all they see), give two to four options with what each costs or
changes, recommended one first, and batch the open questions into one call. Then
record each answer where later rounds read it: the design record in the feature doc,
a comment on the epic, and the brief of the round it affects.
