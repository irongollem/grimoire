# Quests: Story Beats, Objectives and the One Quest Screen

A quest is the thread that connects everything else on the page — NPCs, locations,
encounters, loot, notes and handouts — into something a party is _doing_. It is
prepared in advance, played at the table, and corrected afterwards, and all three
have to be cheap.

This doc has two halves and they must not be confused:

- **The model** is the agreed end state. It is what new work builds toward.
- **Today** is what the code actually does. Some of it contradicts the model.

Where they differ, the difference is named. Do not read a "today" paragraph as a
design decision to preserve, and do not read a "model" paragraph as a description
of shipped behaviour.

---

## The model

> **A beat is an event. An objective is state.**

- An **objective** is what the party is trying to achieve — future tense, the
  players' side, persists across scenes, satisfiable in an order nobody planned.
  It has a life: unknown → known → achieved / failed.
- A **beat** is what _happened_ — past tense, the story's side, a moment that
  changed the situation.

A beat does exactly three things to the ledger: it **raises** (the party learns
of it), **achieves** or **fails** objectives.

A beat is not itself a fork. The fork is the set of beats that _could_ follow, and
what decides between them is the objective ledger. "The princess dies" is one beat
that **fails** `Save the princess` and **raises** `Carry the news home` — a
transaction, not an unticked box. That case is the reason a checklist model is not
enough: an objective can end badly _and_ spawn a successor in the same moment.

Four consequences worth stating, because each one is a rule about where things go:

- The quest's **opening beat** is the one that raises the first objectives.
- **A route's identity is the beat it leads to, not a caption on the edge.**
  "Killed Ravishin" and "Came to terms with Ravishin" are two beats, not one
  edge wearing two labels — the beat is already the model's own sentence for
  what the fork did (#795).
- **A route's gate and a route's consequence are different facts, and neither
  implies the other.** The gate (`quest_beat_edge_gates`) says whether the
  road is open right now; `quest_consequences.on_edge_id` (#794) says what
  happens if you take it. A route can have either, both, or neither.
- Objectives have **one home**, owned by the quest. Beats _wire_ to it.
- **A dungeon needs no beats inside it.** Walking into room four changes nothing;
  finding the ledger changes everything. Rooms are places, not events.

### Threads, parallel routes and payoff (#850)

A quest held exactly one cursor for as long as generation two existed, and a
route could only ever mean "go here instead of there." The Quest Manager
Redesign (`Quest Manager Redesign.html`, frame `01 Delta`) names the three
places that broke down at the table: a quest can only hold one cursor, a route
cannot say "and also," and a payoff is split across two panels that don't know
about each other. This is additive to the model above — a beat is still an
event, an objective is still state — the fix is that a story can now run more
than one cursor through that same ledger at once.

- **A quest holds N live cursors.** Each is a **thread** (`quest_threads`) —
  its own `quest_runtime_state` row, its own place in the story. A quest is
  born with one, "Main"; a parallel route or the thread bar's "Open a thread"
  opens another. Nothing closes a thread silently: the DM does it, from the
  Threads panel or the thread bar.
- **A route's `route_kind` says whether it forks or forks off.** `choice`
  moves the cursor and strands every sibling choice, the same as before.
  `parallel` spawns a new thread at its target and leaves the current thread's
  cursor exactly where it was — the layer appears without abandoning the tree.
  Gates apply to both kinds alike. The invariant the composer enforces: **a
  parallel route may never be the only way out of a beat** — a beat needs a
  choice route before it can afford to spend one on a parallel. **A parallel
  route stays open after the party has left its source** (11 Dec 2026): it
  never moved that cursor, so leaving by a choice does not close it. Its beat
  and what follows read as ahead, not cut off (`deriveQuestBeatPresentations`,
  and the board through `get_quest_board`'s `route_kind`), and **Take** opens its
  thread with no way to fill in (`routeTakeState` kind `open`). It is taken once
  a thread names it in `opened_by_edge_id`, because the arrival belongs to the
  new thread and the taking thread's own standing cannot see it. One that leaves
  a beat the party never reached is cut off like any other route.
- **A beat's `converge_mode` says how it receives several threads.** `any`
  (the default, and every beat's behaviour before this epic) lets every
  arriving thread proceed on its own. `all` parks each arriving thread
  (`waiting`) for as long as another open thread of the quest could still
  reach the beat by some route (#1011), then merges them into the earliest
  arrival and fires the beat's arrival rules exactly once. It no longer waits
  on every _authored_ incoming route: an alternative ending (one route will
  never be walked because its sibling was) needs no funnel beat, and a thread
  that was never opened, has ended, or stands somewhere the join is
  unreachable from never strands it.
- **An outcome matrix is threads, a join and gated exits, not a compound
  consequence (#835).** A chapter that runs two independent decision axes and
  resolves on their cross-product ("kobold leader resolved AND the monster
  still loose → the quest giver is killed") is written as: a parallel route
  that opens one thread per axis, each axis tracked by its own objective; a
  `converge_mode = all` beat both threads end at; and one choice route out of
  that beat per cell of the matrix, each gated `all` over the axis objectives'
  status sets (the compound gate, #1011). Each cell's ending beat holds that
  cell's payoffs, with `after_days` for the delayed ones. So a
  `quest_consequences` row keeps exactly one condition: the conjunction lives
  once, on the gate, and the DM at the join sees only the route the ledger
  opened. #835 asked for a conjunction on the consequence row and was closed
  on 7 Dec 2026 because this composition already says it; adding one would
  store the same rule in two places.
- **A payoff can be held instead of fired.** The Advance dialog lets the DM
  untick a consequence before submitting; a held rule still logs its event
  (`held_at` set) but performs nothing, and sits in the beat's Held payoff
  panel and the quest card's "Held payoff — not yet fired" until the DM fires
  it from the log.
- **Three verbs the system had no word for, so knowledge, favours and
  milestones stopped living as prose in `outcomes`:** `grant_knowledge` writes
  a shared `player_journal_entries` row (category `discovery`) — the party
  journal the players already read; `owe_favor` writes `npc_favors`, pinned to
  the NPC; `award_milestone` writes `party_milestones`, on the party screen,
  announced to the table by the same broadcast the engine already fires. Same
  table (`quest_consequences`), same delay, same event log, same undo as every
  other verb.
- **Three more world verbs (#1011)**: `move_npc` (an NPC to another place),
  `add_companion` (an NPC joins the party as a companion) and
  `shift_faction_standing` (the party's standing with a faction, on the NPC
  ladder). Each records what `previous` needs to undo it.
- **Timers come in two kinds, and they are separate on purpose (#1011).** A
  **progress clock** (`quest_clocks`: N segments, 2 to 12) is ticked by the DM
  or by a `tick_clock` rule and, when it fills, fires the rules watching it. A
  clock never ticks by itself. A **deadline** is an objective's due date: when
  the campaign's in-world date moves forward past it, a still-pending
  objective of an active quest fails. See `quest_clocks` and "Objective due
  dates" under the data model.
- **A route's gate is a set of conditions, not one (#1011).** Any number of
  conditions, combined by the route's `gate_mode` (`all` | `any`); each
  condition is an objective plus the _set_ of statuses that satisfy it, and
  `dormant` is nameable at last ("unless her trust is broken" is
  `{dormant, pending, complete}`).
- **Settled is final for rules (#1011).** `complete` and `fail` move only an
  open objective (`dormant` or `pending`), and the consequence cascade is
  seeded only by an objective that actually changed. The DM's own assert and
  `previous` are the two things that may still move a settled one.
- **The quest is never closed by the engine (#1011).** When the ledger
  settles the Objectives section of the quest panel asks the DM ("Every objective is
  resolved."); the server never writes `quests.status` itself.

### The site

A dungeon is a place in the **Atlas**, not part of a story. What is explored,
cleared, looted and unlocked is a fact about the world and outlives any quest.

The constraint that decides this: a party is in **one** place and on **many**
quests at once, and two open chains routinely converge on the same location. Site
state therefore cannot live on a beat — a beat belongs to one quest, and the two
chains would hold contradictory ideas of the same rooms.

Precedent, not invention: `store`/`tavern`/`inn` already unlock their own panel
keyed on `location_type`. `dungeon` unlocks rooms and the flow between them, and
rooms are ordinary `room` child locations the hierarchy already allows.

Rejected, and worth not re-proposing: rooms as beats in a nested sub-graph. It is
the cheapest schema change, but a graph says "then" and a dungeon says "next door
along" — five rooms becomes nine nodes once the corridors joining them must exist,
and every one lands in the player's journal.

---

## Today: two generations, now meeting at a computed root

Nothing here is broken code. It is two coherent designs built four months apart
that were never asked to fully agree — though the seam between them lost its
sharpest special case in #793.

|        | Generation one — the quest sheet           | Generation two — the story flow                                                                              |
| ------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Shape  | a record with a checklist                  | a graph you run a cursor through                                                                             |
| Tables | `quests`, `quest_objectives`, `quest_refs` | `quest_beats`, `quest_beat_edges`, `quest_beat_attachments`, `quest_runtime_state`, `quest_beat_transitions` |

`quest_consequences` / `quest_consequence_events` (#794) belong to neither generation — they are the one rule engine both now share, see below.

**The opening beat, not a bridge.** Every quest used to own exactly one
`is_overview` beat, minted by an `after insert on quests` trigger and pinned by a
partial unique index, existing only to give generation one's quest-wide material
somewhere to live inside generation two. #793 deleted the whole apparatus: the
insert trigger, `private.protect_quest_overview_beat()`, the partial unique
index, and its exclusions from the jump picker's search and
disconnected-staging prep gaps in `deriveQuestBeatPresentations` alike.

The opening beat is now an ordinary beat — **a graph root, computed rather than
stored.** `rootBeatIds()` in `lib/quests/graph.ts` returns every non-archived
beat with no incoming edge. A quest may legitimately open from more than one
place (the party can pick the thread up at the tavern or the docks) or from
none yet (no beats authored, or a pure cycle) — both are honest answers, not a
bug to paper over with an invented winner.

**A quest also _declares_ its entry (#871, `20260909194207`).** The computed
roots answer "where could the party come in"; they do not answer "where does
the story begin," which the DM knows at prep time and has forgotten by the
table — a dropdown of every beat to start from was the maintainer's
own complaint ("instantly confuses me when I prepped a while ago and forgot
the names"). `quests.entry_beat_id` is that answer: a composite FK onto the
quest's own beats, **defaulted by the database** — `private.settle_quest_entry_beat()`
sets it to the first beat written and reassigns it when the entry is archived
or deleted (roots first, oldest first, the oldest beat when the graph is a
pure cycle), so the generator, the paste import, the hook path and the starter
all get it without being taught. `private.guard_quest_entry_beat()` refuses a
tombstone. It is null only while the quest has no beats at all — legacy data:
`QuestFlowStarter` now writes the rumor beat together with the quest — titled
"The rumor", `visibility: rumored`, because "rumor" is a visibility state and
not a `kind`: the player journal already says a rumour is circulating before
`rumor_text` is written (`hasSomethingToShow`, `playerThreads.ts`). The DM moves it with the **Entry** checkbox on a beat's panel (**One entry per
quest**, #1183: checking it on another beat moves it, and it cannot be unchecked,
only moved); the story flow marks the entry beat's fill green. The roots stay as
the fallback. Other ways in are an unlock rule's own entry (#871, below) or
**Party here**, which places the party wherever the DM says.

**A bridge names where the party comes in.** An `unlock_quest` rule carries
`quest_consequences.entry_beat_id`, a composite FK onto the _target_ quest's
beats (null = the target's own entry) — "Enters at" on both authoring
surfaces, preselected to the target's entry. A sequel entered sideways through
a bridge starts at the beat the bridge lands on, not at its own rumor. A
starting thread reads it from the event log rather than from new state on the quest:
the most recent performed, un-undone `unlock_quest` event targeting the quest
names the rule, and the rule names the beat (`useQuestUnlockEntry`). The start order
is the unlock entry, then `entry_beat_id`, then the sole computed root
(`resolveStartBeatId`, `lib/quests/entry.ts`). Neither column is nesting: `parent_quest_id`
stays what it was.

**Where the two still overlap.** Each of these is a fact with two writable homes
and no rule about which wins:

| Generation one holds                         | Generation two also holds                                  | Reconciled by                                                                                                                                                            |
| -------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `quests.reward_*` (coins, pools, items, art) | `loot_placements` rows with `source_type = 'quest_reward'` | **resolved by #799** — the quest-level columns are dropped; `loot_placements` (renamed from `quest_beat_loot` by #830, when rooms gained the same verb) is the only home |
| `quest_refs`                                 | `quest_beat_attachments`                                   | a trigger syncs attachment → ref; nothing syncs back, and removing a placement leaves the ref                                                                            |

`quest_triggers` (fired _from_ an objective) and `quest_objective_effects` (fired _to_ one)
were this table's third row until #794: two ends of one idea, reconciled by merging both into
`quest_consequences` — see "one rule engine" in the data model below.

`quests.summary` is the one quest-wide field the model keeps on the quest row on
purpose: a premise is identity, like title and tags, and no beat field means
"premise." #793 gave it its own editor, alongside
title/status/giver/location/parent/tags (the Details section of the quest panel, `QuestDetailsSection`); it was write-once at creation
before that. `quests.description`/`.notes` are gone outright; the same prose is
now the opening beat's `dm_content`/`how_it_plays`, moved once by #793's
migration and never duplicated again. What belongs to no scene (premise, goals,
themes, prep) is the quest's own `dm_content` (#1194), which partly reverses
\#793: a session plan's premise has no single beat to live on.

**Dead residue — all of it swept by #799.** `quests.flow_enabled_at` was
`NOT NULL DEFAULT now()`, so it was always set: a dead opt-in flag, non-null on
20 of 20 production rows, and the epic's own worked example of a parallel period
with no expiry. `quest_beats.conversion_source_type` / `_id` and their partial
unique index outlived `convert_quest_to_flow`, `preview_quest_flow_conversion`
and `rollback_quest_flow_conversion` (shipped in `20260810000016`, dropped the
same day by `20260810202052`); dropping them lost provenance on 37 beats, which
is a real if small cost taken deliberately. `quest_ref` — a beat pointing at a
pointer, admitted by the CHECK and offered by no UI — went too, at zero rows.
`supabase/tests/quest_flow_conversion.test.sql` survives, trimmed to the three
`hasnt_function` assertions that pin those RPCs staying gone.

### An objective appears in two surfaces that once disagreed, and a third that used to

| Surface              | Component                                                                                                                                                                                                                     | What it says an objective is                                                                                                                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A checklist you tick | `QuestObjectivesFoot.vue` (the quest column's Objectives)                                                                                                                                                           | a to-do the DM asserts via `assert_quest_objective_status` — the mark cycles dormant → pending → complete → failed                                                                                                      |
| A rule you author    | `QuestPayoffPanel.vue`'s quick-adds (beat scope, the beat's payoffs in the wide drawer) and `QuestRulesPanel.vue` (quest scope, shown as **Payoffs** in the wide quest part; this row's component was `QuestConsequencesPanel.vue` before the Quest Manager Redesign split it in two) | one `quest_consequences` row: a beat/edge condition (beat scope) or an objective-became/quest-settled/location-fact condition (quest scope), doing one of the three ledger verbs or one of the eleven world actions alike |

Until #794 the second row showed only _reveal / complete / fail_ and no status at all —
`quest_objective_effects` couldn't raise a dormant objective or watch one settle. One
table now backs both surfaces' writes, so a beat and the objectives checklist can no
longer disagree about what "complete" means, only about _when_ it fires.

A third surface used to exist: `attachment_type = 'objective'` on
`quest_beat_attachments` was a live, addable pointer meaning only "relevant
here," backfilled onto every opening beat once and never synced since. #793
dropped `'objective'` from the attachment CHECK and from the player
projection along with the overview beat it was backfilled onto — one fewer
place an objective's meaning could disagree with itself.

---

## Data model

### The ledger was written by hand, not extracted (#834, 9 Sep 2026)

Issues #821 and #832 asked for an AI pass that proposes objectives, rules and gates
from a quest's prose — split in two, since 14 of 19 production quests had no
routes at all. Re-measuring one day after epic #850 deployed gave the same
shape: 44 routes in five quests, one rule in the whole database, no gates.
Two facts closed the ticket instead of building it: **every multi-beat quest
belongs to the owner** (the three from any other account have one beat and no
objectives each), and **nothing was AI-generated or imported** — the unwired
seven-beat quest is an artefact of the checklist era, not a shape a quest born
under #850 takes. So the ledger was written in one session, quest by quest,
with the DM pre-approving the batch: 10 routes to give the four spineless
quests a spine, 4 objectives the prose implied, 89 rules, and 0 gates. That
pass is also the re-measurement #834 asked for — and it found the dedupe
defect above. The feature is reopened only if a non-owner DM arrives after
launch with unwired multi-beat prose quests; if the manual surfaces make that
rare, the gap does not exist.

### `quests`

`title`, `status` (`quest_status_enum`: `undiscovered`, `active`,
`completed`, `failed` — **`rumor` was retired by #874**; a rumour is a beat's
`visibility`, see `quest_beats`), `summary`, `giver_npc_id`, `location_id`,
`parent_quest_id` (sub-quests, no depth limit), `tags`,
`started_at` / `resolved_at`
(**`started_at` is never written by anything**), `ai_provenance`.

`description`/`notes` are gone (#793) and the whole `reward_*` family with
`flow_enabled_at` went in #799 — loot is an event, so it belongs to the beat
that grants it.

**`summary` stays, and is now constrained rather than merely intended.** A
premise is quest-level identity: it is the blurb that tells you what a quest is
without opening it, and it appears on the DM quest card, the kanban board, the
player's quest-log card, the player's quest page, and quest search. No beat field
means "premise", and a list card cannot render a graph.

It survived the manifest's deletion line on evidence: 19 of 20 production quests
have one, and the two DMs other than the owner filled it on **every** quest they
made, at 59 and 32 characters — one sentence each. It is the one field every DM
fills, including the two who never authored a beat.

But the intent lived only in a placeholder, a prompt row and a comment, and it
had already regressed — one row held five sentences, because the importer capped
it at the same 600 characters it uses for a character backstory. So #799 added
`quests_summary_is_one_line CHECK (char_length(summary) <= 280 and summary !~
E'[\n\r]')`, with `QUEST_SUMMARY_MAX` shared by the CHECK, the inputs and the
importer. **It is player-facing and rendered raw** — never put a DM secret in it.

`entry_beat_id` (#871) — the beat the story begins at; see "A quest also
declares its entry" above. DB-defaulted, so `QuestInsert` omits it and only
`QuestUpdate` carries it. Restore from a campaign backup nulls it, since the
backup format has never carried the beat graph.

Carries `unique (id, campaign_id)` — the composite every beat-side FK targets.

**`campaign_id` is nullable on the column but not in practice, and #596 leaves
it that way.** `useCreateQuest()` already stamped the active campaign before
that story (`campaign.activeCampaignId!`, no caller opt-out) and still does —
so unlike items/spells/species/locations, there was no accidental-global
default to flip here. #596 also asked for a `CampaignScopeField` "available in
every campaign" control on quests, and that part was **not** added: a quest's
entire beat graph — `quest_beats`, `quest_beat_edges`, `quest_runtime_state`,
`loot_placements` — is keyed through composite `(…, campaign_id)` FKs back to
this row, and `get_player_visible_quests` (migration `20260906225258`)
explicitly filters `where q.campaign_id is not null` before every other
predicate — a quest with no campaign can never reach a player, deliberately,
not as an oversight. `fetchQuests` (`useQuests.ts`) matches with a plain
`.eq("campaign_id", campaignId)`, so it would be invisible DM-side too. Adding
a scope toggle here would let a DM pick an option that quietly breaks the
quest for everyone; the fix that made global visible again for locations does
not apply, because here the invisibility is policy, not a missed filter. A
"quest template reusable across campaigns" is a real, different feature — it
would need its own copy-on-attach mechanism, not a shared row with a null
campaign_id — and is out of scope for #596.

### `quest_objectives`

`description`, `sort_order`, `status` (`dormant` |
`pending` | `complete` | `failed` — `dormant` added by `20260905101454`, #792:
a branch the party has not been sent down yet). **An objective has no visibility
of its own (#1194):** players see it once it is raised, that is once its status
is no longer `dormant`, so it follows its beat; `is_player_visible` is gone.
`is_done` was dropped in `20260818212305` after
backfilling `status`; the cycle lives in `lib/quests/objectives.ts`.

**`status` has exactly one writer since #794:** `assert_quest_objective_status`.
A column-level grant revokes it from a plain client `UPDATE` (`description` and
`sort_order` still go straight through PostgREST) —
`transition_quest_runtime` is the only other writer, and both funnel through
`private.apply_quest_consequences` so a status change can never bypass the
consequence engine watching it.

**Settled is final for rules (#1011).** `complete` and `fail` (as rule verbs)
move only an objective whose status is `dormant` or `pending`; `raise` was
already guarded the other way. The cascade (a rule firing
because an objective changed, which changes another) is seeded only by an
objective that actually moved, so a rule aimed at an
already-settled objective is a no-op that cannot re-trigger the rules
watching it. Both are decisions with reasons: see **Do not "fix" these**.
`assert_quest_objective_status` and `previous` are unchanged and still move
anything, because they are the DM's own hand.

**Objective due dates (#1011).** `due_year`, `due_month`, `due_day` (migration
`20261007214426`): all three set or all three null (`quest_objectives_due_all_or_none`),
writable by a plain client update like `description`. A trigger on
`campaigns` (`private.fail_overdue_objectives`, after update of
`current_year/month/day`) runs when the in-world date moves **forward** (the
new tuple is greater than the old; a null on either side does nothing): every
`pending` objective of an `active` quest of that campaign whose due date is
strictly earlier than the new date fails, **one `assert` transition per quest**
with reason "Deadline passed" and provenance `{deadline: true, objective_ids, date}`,
and `apply_quest_consequences` cascades from the failed ids. Inclusive: due on
the 14th fails when the date becomes the 15th. Dates compare as
(year, month, day) tuples, which holds for any calendar, so no calendar maths
lives in the database. A backward move undoes nothing (the DM can, by hand);
`dormant`, settled and non-active-quest objectives are left alone. The client
side: `lib/quests/deadlines.ts` (`objectiveDueDate`, `describeDeadline`,
`formatDueDate`), `QuestObjectiveDueDate.vue` (the "Set due date" link on each
objective row in the quest panel; months come from the calendar adapter), and a due
caption on `QuestRunObjectivesLedger` rows, shown only while the objective is
pending.

### `quest_clocks`: progress clocks (#1011)

`id`, `campaign_id`, `quest_id` (composite FK onto `quests (id, campaign_id)`,
cascade), `label` (1-80), `segments` (2-12, `QUEST_CLOCK_MIN/MAX_SEGMENTS`),
`filled` (0 to `segments`, `quest_clocks_filled_in_range`), `sort_order`,
`unique (id, quest_id)` (the composite `quest_consequences` targets). RLS is
DM-only on all four verbs (`private.is_campaign_dm`): a player never reads a
clock, and the rows ring the campaign doorbell, which never carries a row (registry entry `quest_clocks`, `CLOCKS_KEY`). Demo copies carry
clocks.

**`filled` has exactly two writers**, like `quest_objectives.status`: a column
grant leaves a client only `label`, `segments` and `sort_order` to write (and
`insert` of the same plus ids), and `filled` moves through
`tick_quest_clock(clock, step, reason?)` (DM-gated RPC, signed non-zero step)
or a `tick_clock` rule. The RPC and a held rule fired late go through
`private.tick_quest_clock_by`, which locks the row and applies the step
relative to it (an absolute value computed before the lock lost one of two
concurrent ticks); a `tick_clock` rule inside a transition locks the row the
same way. A tick clamps to `0..segments`; a tick that **fills** the clock (reaches
`segments` from below) writes an `assert` transition ("‹label› filled",
provenance `{clock_id}`) and runs `apply_quest_consequences` with the clock as
the seed, so every rule with `on_clock_id` set fires, cascading like any other
condition. Ticking down, or ticking a clock that was already full, fires
nothing. **A clock cannot be shortened to its fill**
(`quest_clocks_guard_resize`, 23514): that would make it full without a tick,
so its rules would never fire and the Tick, disabled on a full
clock, could not fire them either. Untick it first. **Clocks never tick on their own** and deadlines are not clocks: the
database can compare two in-world dates but cannot count days across a custom
calendar's months (that maths lives in `src/lib/calendar/dayMath.ts`), so a
calendar deadline is an objective's due date, and a clock is for things that
advance by events.

Client: `useQuestClocks` / `useCreateQuestClock` / `useUpdateQuestClock` /
`useDeleteQuestClock` / `useTickQuestClock` (`composables/quests/useQuestClocks.ts`),
`QuestClocksPanel.vue` (authoring, a "Clocks" section of the quest panel between
Objectives and Payoffs), `QuestRunClocks.vue` (the Clocks
card, in its side column: dial, "n of N", Tick and Untick; a fill toasts "‹label› filled. Its
rules fired."), `QuestClockDial.vue` (display only; `lib/quests/clockDial.ts`).

A clock can also **move a force** (`moves_force_id`, set in `QuestClockEditRow.vue`): the database then ticks that
force's canon clock whenever this one's fill changes (see canon.md, "What is moving"); `QuestRunClocks.vue` names the force
and the client never writes the force tick, and `useCampaignQuestClocks` (`[CLOCKS_KEY, "campaign", id]`) feeds the force's list.

**Backup (`useCampaignBackup`).** A backup carries `quest_clocks` (absent from
older backups, read as empty). Restore inserts only the authored columns
(`filled` and `created_by` have no client grant), so a restored clock starts
empty, and it inserts clocks _before_ the rules that watch or tick them. The
rule columns `on_clock_id`, `target_clock_id`, `target_location_id` and
`target_faction_id` are remapped like every other FK. Objective rows
(`due_*`), edges (`gate_mode`) and factions (`party_standing`) are carried
whole.

### `quest_beats`

`title` (non-blank, enforced), `dm_content`, `rumor_text`, `reveal_text` (both Tiptap
JSON since #1115, like `dm_content`; a quest's `summary` stays plain text),
`visibility` (`hidden` | `rumored` | `revealed`), `kind` (**open text, not an
enum** — conventionally `combat` / `social` / `explore` / `discovery` / `neutral`,
plus the tombstone `archived`), `presentation_hint`, `canvas_x/y`,
`is_improvised`, `improv_reviewed_at`, `read_aloud`, `how_it_plays`,
`converge_mode` (`any` | `all`, #850, semantics reworked by #1011: `all`
waits for every other open thread that could still reach the beat, see
"Threads, parallel routes and payoff" above). (`conversion_source_type/_id` were here until #799 dropped them
— see **Dead residue** above.)

**`outcomes` and `consequences` are gone (#850).** Both existed because the
system had no verb for knowledge, favours or milestones; it has the verbs now
(`grant_knowledge`, `owe_favor`, `award_milestone` on `quest_consequences`),
so a free-text column that used to carry that prose is no longer needed. The
migration folded each non-blank value into trailing paragraphs of
`how_it_plays`, under a bold "Outcomes" or "Consequences" label, before
dropping the columns — nothing a DM had written was lost, it just moved into
the one prose field a beat still has.

`kind` still does two jobs at once: a presentation hint, and an `archived`
tombstone every runtime query has to filter out. It used to do a third — an
`overview` marker redundant with the `is_overview` boolean — until #793 retired
both: `kind = 'overview'` rows became `neutral`, and the opening beat is a
computed graph root instead of a stored marker (see "The opening beat, not a
bridge" above).

**Beats have no ordering column.** Author order is `canvas_x/y`; player order is
`story_order`, the longest path from a root, computed in a recursive CTE inside
`get_player_visible_quest_beats`.

### `quest_beat_edges`

`source_beat_id`, `target_beat_id`. Self-links forbidden; unique on
`(quest_id, source_beat_id, target_beat_id)` since `20260906083403` (#795) — one
route per pair, full stop, now that there is no label left for a second edge to
differ on. "Killed him" and "spared him" are two different target beats, not
two labels on one pair. Cycles are valid, and `lib/quests/graph.ts` is
cycle-safe. Also carries `unique (id, quest_id, campaign_id)`, the composite
`quest_beat_edge_gates` targets.

`label` (DM-only free text) was dropped by the same migration. Production had
44 edges and only 5 labels, none of which named an outcome — they named how a
fork got decided at the table ("1-5 on a d6," "Agree"). The five were carried
onto the source beat's `outcomes` field at the time; that field is itself gone
now (#850, folded into `how_it_plays` — see `quest_beats` above), so the five
strings live in the beat's read-aloud/prose today rather than in a dedicated
field. The other 39 forks needed no text because the target beat's title
already was the outcome.

**`route_kind` (#850), `label`, `note` (#1194) and `gate_mode` (#1011).** `route_kind` is `choice` (default)
or `parallel` — see "Threads, parallel routes and payoff" in the model above.
`label` is what the party does to take the route and `note` is one line on
what it leads to or costs; both show in the beat's **Where it can go** and on the
route's column. `label` replaced `thread_label` (#1194): a `parallel` route's
label already names the thread it opens, so it is one field, not two. Neither column reopens the
one-route-per-pair question #795 closed: a parallel route is still a single
edge from source to target, it just spawns a thread instead of moving the
existing one.

### `quest_beat_edge_gates`: whether a route is open (#795, compound by #1011)

**Any number of rows per edge**, combined by `quest_beat_edges.gate_mode`
(`all` default | `any`; meaningless with fewer than two conditions). Each row
is one condition: `id` (the primary key is no longer `edge_id`),
`objective_id` and `statuses text[]`, the SET of objective statuses that
satisfies it (`quest_beat_edge_gates_statuses_check`: a subset of `dormant`,
`pending`, `complete`, `failed`, between one and **three** elements, since all
four would be no condition at all); `unique (edge_id, objective_id)`, one
condition per objective per route. The single `status` column was folded into
`statuses` (`array[status]`) and dropped. #795 excluded `dormant` because a
route gated on an objective the party has never been given would never open;
with a set that argument inverts, since "open unless it has failed" is
`{dormant, pending, complete}` and a route that can say it should. The UI words
the four as "Not yet raised", "Open", "Completed" and "Failed".
The route is open when `all` conditions hold (every row's objective stands in
one of its statuses) or, for `any`, when one does. **No rows means always
open**: a real state rather than a coerced default, and still the shape most
production routes have, since the hand-wiring pass of 9 Sep 2026 (#834,
below) read every fork's prose and gated none of them, because every one is
decided at the table, not by the ledger.

A child table rather than two columns on the edge, so that removing the
objective can drop the gate and keep the route via a plain FK cascade — a
`set null` on two columns would need a trigger to do the same thing without
leaving `status` dangling. RLS is a single `private.is_campaign_dm(campaign_id)`
policy, `for all`, so the client reads and writes it directly with no RPC.

**Enforced inside `transition_quest_runtime`'s `advance` branch, not only drawn
in the drawer.** A closed route raises `23514`, naming the objectives, the
statuses they need, and the current ones, so a route the ledger says is shut
genuinely cannot be advanced through. Marking is the deliberate override
(`mark_quest_move`, below): it records what the table already did and does not
consult the gate.

`private.edge_gate_state(edge)` evaluates a gate once for both consumers:
`assert_edge_gate_open` (the enforcement) and the runtime context (the
display), so they cannot disagree. `get_quest_runtime_context(campaign, quest,
thread)`'s `outgoing` entries carry `gate` (`null`, or `{mode, is_open,
conditions: [{objective_id, objective, statuses, current_status, met}]}`), `effects`
(`quest_consequences` rows keyed by `on_edge_id`, read rather than duplicated
— see #794 above), and, since #850, `route_kind`, `label`, `note`,
`converge_mode`, `site` and `payoff`/`loot` — see **The runtime** below for the
full shape. Build mode joins the gate shape client-side, in
`lib/quests/gates.ts#deriveQuestRouteGates`, against `useQuestObjectives` —
`QuestBeatEdge.gate`/`QuestRuntimeChoice.gate` are typed identically
(`QuestRouteGate`) so both surfaces read the same fields. The sentences the
panels and the outcome strip show come from the same module
(`describeQuestRouteGate` / `describeQuestRouteNeeds` / `describeQuestRouteHeld`,
statuses sorted into ladder order), and the route editor's draft/diff logic
(`draftRouteGate`, `validateGateDrafts`, a write plan of remove/update/add)
lives there too.

### `quest_beat_attachments`

Typed placements: `encounter`, `npc`, `faction`, `item`, `monster`, `check`,
`sound`, `audio_scene`, `playlist`, `note`, `handout` — eleven, and the CHECK
admits exactly those.
Polymorphic `ref_id text`, validated by
`private.validate_quest_beat_attachment()` rather than an FK. `'objective'` was
a member of this CHECK until #793 dropped it along with the overview beat it
was backfilled onto (see above).

**`check` (#850) carries its own data instead of pointing at a row.** A skill
check ("Insight DC 15 · Contested by Deception") is prepared on a beat and
rolled at the table (the beat's `Roll Insight` action, first among its
attachments). Its `ref_id` is the literal string `'check'` — there is no
row to reference — and the actual content lives in `metadata`: `skill`
(required, non-blank), `dc` (required, a numeric string), `contested_by` and
`note` (both optional). `private.validate_quest_beat_attachment()` validates
the shape directly rather than casting `ref_id` to a uuid, because the cast
handler's error message ("must be a valid UUID") would mislead for a DC.

`'location_set'` was a member of this CHECK until #797 replaced it with
`quest_beats.staged_at_location_id` (below). It carried `metadata.room_ids`, a
jsonb array of descendant ids with no ordering, no per-room state and no
per-room material binding — and the validator only checked that each room
_existed_, never that it sat inside the root. Production held **zero** non-empty
`room_ids` arrays across every attachment type for the whole life of the
feature.

`quest_ref` was allowed by the CHECK and offered by no UI — a beat pointing at a
pointer. #799 removed it at zero rows; see **Dead residue** above.

### `quest_beats.staged_at_location_id` — where a beat happens

A beat is an event, and an event happens somewhere. That "somewhere" is a
nullable uuid column with an FK to `locations` and `on delete set null`, so
losing a place unstages its beats instead of taking them with it (#797).

**Singular on purpose.** A beat is one event in one place; a scene spanning two
places is two beats. The evidence: of the ten `location_set` rows production
ever held, nine were written by `backfill_quest_story_flows` at one identical
microsecond onto overview beats, and exactly one was authored by a person — one
beat, one place. Every apparently-plural beat was a former `— overview` beat,
which stood for a whole quest and so accumulated everything the quest touched.

**Not restricted to sites**, despite the story's title. Production stages beats
at two towns and a lake as well as at dungeons, buildings and a store. Being a
site is what unlocks the run surface — a capability of the place, not a
precondition for naming it; `bindableSpaces()` draws that line.

**Since epic #868 (S12), the column also accepts a room directly — no new
column, because `staged_at_location_id` already took any location and a room
_is_ one.** `QuestBeatSitePanel`'s "Opens at" row is what this actually buys:
staging a beat at a specific room inside a site names the party's entry point,
not merely the dungeon. Every reader that used to assume "staged at a site
means staged at a site-tier location" now resolves the site itself first —
the location if it is already site-tier, else its `parent_id` — before doing
anything with rooms, doors or the map: `QuestBeatSitePanel.vue`,
`QuestGraphDesigner.vue`'s `site · N rooms` fact, `useBeatStagedSite.ts` (which
the beat's handoff gate and staged-site caption share), and
`QuestSiteHandoff.vue` itself all repeat this same one-line resolution rather
than sharing a helper, because each already had its own staged-location read
and the fix is the same three lines everywhere.

`private.guard_beat_staging()` enforces campaign scope on insert and update,
with the same predicate every arm of the attachment validator uses: the location
is campaign-scoped to this campaign, or it is personal content belonging to the
writer or to the campaign's owner. A foreign key proves a location exists, not
that this campaign may see it.

`transfer_campaign_ownership` follows staging when a campaign changes hands, and
clones **the staged place and everything beneath it** — the old attachment only
cloned rooms that happened to be listed in `room_ids`, so a room the DM forgot
to list stayed behind with the previous owner.

### `quest_threads` — one live cursor of a quest (#850)

`id`, `campaign_id`, `quest_id`, `label` (1-80 chars, e.g. "Main", "The
petition"), `status` (`live` | `waiting` | `closed` | `merged`),
`opened_by_edge_id` (the parallel route that opened it, null for Main or a
manually-opened thread), `parent_thread_id`, `merged_into_thread_id`,
`created_by`, `created_at`, `closed_at`. `unique (id, quest_id, campaign_id)`
is the composite `quest_runtime_state` targets.

A quest is born with one thread, "Main" — an `after insert on quests` trigger
(`private.create_quest_main_thread`, mirroring the precedent
`create_quest_overview_beat` set) — so `start` always has a thread to point
at, and every quest that predates this migration was backfilled the same way.
`status` progresses `live` → `waiting` (parked at a `converge_mode: 'all'`
beat while another open thread could still reach it) → `live` again on merge, or → `closed`/`merged`
when the DM ends it or a converge folds it into another. Nothing here closes
on its own; RLS is a single `private.is_campaign_dm` policy.

`src/lib/quests/threads.ts` is where every surface's letter and tone agreement
lives: `orderThreads` (live/waiting first, then closed, then merged; oldest
first within a group — so the first thread a quest ever had keeps letter A for
as long as it lives), `threadLetter` (A, B, C… wrapping to AA past Z),
`threadTone` (gold/info/arcane by order, wrapping at three), and
`threadBadges`/`threadBadge` that combine them. Every surface that paints a
thread — the story flow's swimlanes and party chips, the thread bar,
the quest card's spines, the player journal's columns — reads through this
module rather than choosing a letter or colour locally.

### `quest_runtime_state` — the cursor

PK `(campaign_id, quest_id, thread_id)` since `20260908210320` (#850,
superseding the `(campaign_id, quest_id)` PK #755 gave it): **one cursor per
thread**, because a quest now holds as many live cursors as the story has
open at once — there is no thread-less cursor left. Holds `current_beat_id`,
`visit_stack` (undo semantics — moving forward from a rewound position
truncates), `visit_index`, `return_stack`, `status`
(`idle`/`running`/`waiting`/`ended` — `waiting` added by #850 for a
thread parked at a converge-all beat: the story stopped it, and it resumes on
its own when the last sibling arrives. There is no paused status: ending a
session leaves every thread as it is, see `20261030230228`) and `version` for optimistic concurrency.

The cursor tracks **narrative position in a chain, not where the party is
standing** — its own migration header says so. Clients have no insert/update/delete
grant; it moves only through the RPCs.

### `quest_beat_transitions` — append-only

`transition_kind`: `enter`, `forward`, `previous`, `jump`, `return`, `improv`,
`end`, and `assert` (#794 — the DM saying "this already
happened" via `assert_quest_objective_status`, with no cursor movement: a
quest and no beat, the one shape that kind of row is allowed). Since #1183
(`20261113010129`) an `assert` row is also what **marking** writes
(`mark_quest_move`), and a transition can carry `outcome = 'failed'`: a beat the
party did not get past. `thread_id`
(#850) names which thread walked — nullable, because an `assert` row and a
handful of pre-#850 rows carry none. `seq`, a `generated always as identity`
column (#850), is the arrival tiebreak a converge-all merge needs:
`created_at` is the transaction's start time, so two threads that each write
their own arrival transition inside the same wall-clock transaction can share
one exactly (#787 hit the identical shape for `quest_consequence_events` and
fixed it the same way). `private.settle_thread_arrival` orders by `seq`, never
by `created_at`, when it picks which waiting thread survives a merge.
Denormalised
title snapshots so history survives edits. No UPDATE/DELETE policies, and both
are revoked from `authenticated`/`anon`.

### `loot_placements` — what a beat or a room _holds_ (#830)

Renamed from `quest_beat_loot` when a site room gained the same verb. Keyed by
**where**: `beat_id` + `quest_id` (set together) **or** `location_id`, exactly
one, enforced by `num_nonnulls(beat_id, location_id) = 1`. A room-homed row
carries no quest at all.

**What** an item row holds is exactly one of `item_id` (a vault uuid) or
`library_item_id` (a shared library id, FK `on delete restrict`), enforced by
`quest_beat_loot_item_shape` (#954). A picked library item is referenced, never
cloned into the vault. `get_loot_placements` returns both columns and labels
the row with whichever item it names; `dispatch_loot` puts the same reference
in the `item_drop` metadata, which `claim_item_drop` / `grab_item_drop` already
write into the claimant's inventory. Beat attachments of type `monster` /
`item` likewise hold a library id in `ref_id` when that is what the DM picked;
`fetchAttachmentTargets` splits ids by shape so a library id never reaches the
uuid `monsters` / `items` query.

**Do not merge this table into `quest_consequences`.** They are the same shape
at a glance and three measurable things apart:

|                   | `loot_placements`                                     | `quest_consequences`              |
| ----------------- | ----------------------------------------------------- | --------------------------------- |
| fires from        | a **human**, at a moment the graph cannot see         | the **engine**, on a condition    |
| how often         | **once ever** (`dispatched_at`, immutability trigger) | **once per transition**           |
| needs the runtime | no — `dispatch_loot` checks only `is_campaign_dm`     | yes — `transition_id` is NOT NULL |

The tell that the split is real rather than arbitrary: those axes put a _room's_
loot on the loot side without being asked. The verbs are **holds** and **does** —
a beat _holds_ loot the way a chest does, and _does_ consequences.

**The Quest Manager Redesign overturned the surface half of that guidance, not
the data-model half.** This doc used to say "do not build a combined Outcomes
surface over the two" — and the design built exactly that: `QuestPayoffPanel.vue`
(the beat's payoffs) is one list rendering both a beat's
`quest_consequences` rows and its `loot_placements` rows, because at the table
"what this beat gives" is one question a DM asks once, not two panels to check
separately. What the old warning got right, and what still holds, is the
_tables_: they stay two mechanisms with the three axes above, `derivePayoffRows`
(`src/lib/quests/payoff.ts`) merely reads both and renders one list — nothing
was added to either table's action enum to make this work, and a `drop_loot`
action on `quest_consequences` would still be the wrong fix for the same
reason it always was. See **The beat in the drawer** under DM surfaces below.

Dropping a room's loot **is** looting the room — `dispatch_loot` appends the
`looted` fact itself. One way only: a drop implies looted, never the reverse,
since a DM narrating an empty room may still mark it looted by hand.

**Client side.** `useLootPlacements({ questId?, locationId? })` in
`useQuestFlow.ts` is the one read composable for both homes — an optional
filter object, not a positional quest id, since #830 gave it a second
independent dimension to narrow on; pass neither for the whole campaign
(`useQuestBoardSummaries`). `useCreateLootPlacement` / `useDeleteLootPlacement`
/ `useDispatchLoot` are likewise home-agnostic: every mutation carries its own
`campaign_id`, so nothing in the data layer needs to know which home it is
looking at.

The **entries list** (status, claim detail, Drop/Remove, "Open chat card") is
`LootPlacementList.vue` — extracted out of the beat panel when the room panel
needed the identical list, because every action on a row authorises off that
row's own `campaign_id` rather than a beat or a room, which is what made the
extraction sound rather than a props-driven guess. It emits `dropped` after a
successful dispatch so a location-homed caller can invalidate its own
`location_state` cache; the component itself has no idea what a room is.

What stays **per-surface** is the "prepare a new entry" form, because the two
homes do not offer the same kinds: a beat's loot quick-adds (`item` and
`riches`, inside `QuestPayoffPanel.vue`'s eight quick-adds — see **The beat
page** below) offer item and currency only (a beat's chest loot arrives via
`source_type = 'encounter_loot'` from the encounter resolver, never authored
by hand here); `LocationLootPanel.vue` (world-building.md, "Loot" on a room)
additionally offers rolling a loot table into a held `loot_chest` —
`source_type = 'loot_table'` — reusing `rollLootTable()` and the
`LootChestAtom`/`LootChestMetadata` shapes the direct-to-chat
`LootTableRollPanel` already established, but holding the roll in
`loot_placements.payload` instead of posting it immediately. That is a
difference in kind, not a few prop values, so the two forms stay separate
rather than one control branching on a home type.

### `quest_consequences` and `quest_consequence_events` — one rule engine (#794)

One rule: **when this becomes that, do this.** Replaces `quest_objective_effects`
(beat/edge → ledger verb) and `quest_triggers`/`quest_trigger_scheduled`
(ledger/settled → world action), which never composed — a beat could complete
an objective, but nothing then watched that completion to fire a calendar
event.

`quest_consequences` is the rule: exactly one **condition** (`on_beat_id`,
`on_edge_id`, `on_objective_id` + `on_objective_status` ∈
`pending`/`complete`/`failed`, `on_quest_settled`, since #869
`on_location_id` + `on_location_fact`, or since #1011 `on_clock_id`, a clock
filling), an **`after_days`** delay, and an
**`action`**. An `on_quest_settled` rule applies an engine-state verb (raise,
complete, fail, `tick_clock`) the moment the ledger settles, like any
other condition; until the #1011 review it only ever performed world actions,
so "when the quest settles, raise the epilogue objective" was logged and never
applied. It does not cascade further: settling is the end of the cascade.
The action is one of:

| action                                                       | kind         | needs                                                              |
| ------------------------------------------------------------ | ------------ | ------------------------------------------------------------------ |
| `raise` `complete` `fail`                                    | ledger verb  | `target_objective_id`                                              |
| `create_calendar_event` `send_broadcast`                     | world action | `action_payload`                                                   |
| `shift_npc_relationship` (#831, `to` since `20260908210324`) | world action | `target_npc_id` + `action_payload.step` **or** `action_payload.to` |
| `unlock_quest` (#836, `entry_beat_id` since #871)            | world action | `target_quest_id` + optional `entry_beat_id` of that quest         |
| `grant_knowledge` (#850)                                     | world action | `action_payload.text`                                              |
| `owe_favor` (#850)                                           | world action | `target_npc_id` + `action_payload.text`                            |
| `award_milestone` (#850)                                     | world action | `action_payload.text`                                              |
| `give_handout` (#970, `20261004110516`)                      | world action | `target_document_id` (a Scriptorium document of the quest's campaign) |
| `tick_clock` (#1011)                                         | engine state | `target_clock_id` + `action_payload.step` (signed, non-zero)       |
| `move_npc` (#1011)                                           | world action | `target_npc_id` + `target_location_id`                             |
| `add_companion` (#1011)                                      | world action | `target_npc_id`                                                    |
| `shift_faction_standing` (#1011)                             | world action | `target_faction_id` + `action_payload.step` **or** `.to`           |

**Eleven world actions and four engine-state verbs.** `private.quest_action_is_world`
lists the eleven that `perform_quest_consequence` performs (now or after
`after_days`); the four engine-state verbs (`raise`, `complete`,
`fail` and `tick_clock`) move inline inside the transition and cascade, and
`QUEST_CONSEQUENCE_LEDGER_ACTIONS` lists them. `tick_clock` is the odd one: it
is engine state like the objective verbs but its target is a clock, so
`isObjectiveConsequenceAction` excludes it. A clock it fills fires its own
rules in the same transition.

**The three #1011 world verbs** (all scoped to the event's campaign on every
id, because a definer must not move another campaign's NPC or into another
campaign's place; the write-time trigger `quest_consequences_targets_in_campaign`
refuses a target from another campaign. It replaced `give_handout`'s
single-column document guard and now covers the document, NPC, place and
faction columns):

- `move_npc` sets `npcs.location_id`. It records `previous_location_id` and
  `npc_moved = true` (the old place may legitimately be null, so the flag, not
  the value, says there is something to put back). Quietly does nothing when
  the NPC or the place is not in the campaign.
- `add_companion` inserts the `companions` row `CompanionForm` seeds from an
  NPC: name, portrait and focal point, and the leading integer of the stat
  block's `hit_points`, `armor_class` and `speed` (1, 10 and 30 when the stat
  block says nothing), `companion_type = 'ally'`, `source_type = 'npc'`,
  `source_npc_id`. It joins the party unassigned; the DM gives it an owner on
  the Party page. The row's id is the event's `companion_id`, which undo
  deletes by.
- `shift_faction_standing` moves `factions.party_standing` (new column, type
  `npc_relationship`, default `unknown`) with the same two payload forms as
  `shift_npc_relationship`, `step` and `to`, the same clamp at both ends and
  the same `unknown` skip, and records `previous_standing`. Its payload has
  its own CHECK (`quest_consequences_faction_shift_payload`); `tick_clock`'s
  is `quest_consequences_clock_step_payload` (a non-zero whole number), and
  the NPC shift's step was tightened to a whole number the same way, because
  a bad payload that only fails at fire time can fail inside the deadline
  trigger and block the date change.

Each new column sits on `quest_consequence_events` as its undo record
(`target_clock_id` + `previous_clock_filled`, `target_location_id` +
`previous_location_id` + `npc_moved`, `companion_id`, `target_faction_id` +
`previous_standing`). A rule's identity (the unique indexes) learned the new
targets, so one beat can move two NPCs or tick two clocks.

`give_handout` (#970) hands a Scriptorium handout to the **whole party** and
applies the reveals of every entry the handout links, through the same
`share_handout` path as the Scriptorium's own "Give to players". It is the
first verb with a document target: `target_document_id` is set exactly when
the action is `give_handout` (`CHECK`), and a trigger refuses a document
outside the quest's campaign, so the pickers (`useHandoutPayoff`, shared by
`QuestPayoffPanel` and `QuestRulesPanel`) offer that campaign's own documents
only, unlike the beat attacher, which also offers account-wide ones. `action_payload` is `{}`.
It performs at once when `after_days = 0`, can be delayed or held like any
verb, and undo withdraws only the recipients it added. The beat payoff list
adds it as the "Handout" quick-add; the Advance dialog reads "The party
receives `<title>`". The runtime RPC's payoff and held payloads must carry
`target_document_id` and the title as `target_document` for the Advance dialog
to name it. In the beat's wide part, an attached handout's contained view has a "Give to
players" button, which is the Scriptorium's own `HandoutShareControl`
starting on the whole party (`initialRecipients`), not a second share flow.

The three #850 verbs join the family exactly like `shift_npc_relationship` and
`unlock_quest` did: same table, same `after_days` delay, same event log, same
undo. `owe_favor` shares `shift_npc_relationship`'s NPC-pair constraint
(`quest_consequences_npc_pair`) — `target_npc_id` is required for either
action and forbidden for every other one, extended by #850 from a
single-action check.

**A rule's identity is its condition, its action and every target it can
name (`20260909192146`).** The #794 uniques carried `quest_objective_effects`'
key forward — (condition, action, `target_objective_id`) — which was the whole
identity of a rule when every action either moved an objective or carried a
payload. `unlock_quest` and the two NPC actions added targets the key did not
know about, so a beat could open one sequel and move one NPC at most; the
second `unlock_quest` on a real opening beat raised `23505` during #834.
Ledger verbs still dedupe on the objective, targeted world actions on their
target, and the four payload-only actions (`create_calendar_event`,
`send_broadcast`, `grant_knowledge`, `award_milestone`) do not dedupe at all —
two pieces of knowledge from one beat are two rules, and the payload is not an
identity. `supabase/tests/quest_consequence_dedupe.test.sql` pins all three.

**Authored on two surfaces now, since the beat scope moved.** A beat/edge
condition (`on_beat_id` or `on_edge_id`) is authored from the beat's
payoffs (`QuestPayoffPanel.vue`'s quick-adds — see **The beat in the drawer** under
DM surfaces) rather than a standalone editor. An objective-became or
quest-settled condition (`on_objective_id`/`on_objective_status`, or
`on_quest_settled`) is still authored from the quest panel, in
`QuestRulesPanel.vue` — the component this doc used to call
`QuestConsequencesPanel.vue`, before the Quest Manager Redesign folded its
`scope="beat"` half into the Payoff list and left it with exactly one scope
(so the `scope` prop and its beat-only branches are gone, not kept as dead
code paths). Both surfaces still share the same action half: the ledger verbs, `tick_clock`
and the eleven world actions, plus the delay field. The four targeted verbs of
\#1011 (`tick_clock`, `move_npc`, `add_companion`, `shift_faction_standing`)
share one set of fields, `QuestWorldVerbFields.vue`, fed by
`useWorldVerbTargets` and validated by `worldVerbReady` / `worldVerbInsertFields`
in `lib/quests/consequences.ts`, so the two panels cannot drift. A clock-fills condition
("When a clock fills…") is authored on the same quest panel surface. A location-fact
condition (below) is authored on the same quest panel surface as
objective-became and quest-settled, in `QuestRulesPanel.vue` — a place is not
scoped to one beat, so it has no home on a beat's Payoff list.

**A place's fact is a fourth condition family (#869), closing the frame-15
line #868 deferred: "Cleared can satisfy an objective — a durable Cleared
assertion on a room is a world fact with provenance. An objective may watch
for it, which is the honest version of 'the DM ticks the box twice'."**
`on_location_id` + `on_location_fact` fires the same rule engine, watched by a
trigger on `location_state_events` (`private.fire_location_fact_consequences`,
migration `20260909140236`) rather than authored inline like a beat/edge
condition, because nothing about arriving at a beat or taking a route asserts
a location fact — that only ever happens through the room/door state log
(`mark_arrival_explored`, `dispatch_loot` recording `looted`, or the DM
directly). Three decisions, all in the migration header:

- **Only a `true` assertion fires.** Taking a fact back ("no, not looted after
  all") never un-completes an objective — undo on the ledger is the DM's own
  act, as it is for every other consequence.
- **Only a location fact fires.** A door fact (`unlocked`, `found`) is play
  state of a way out, not of a place, and can never populate this pair.
- **Only the campaign's ACTIVE quests fire.** A fact asserted while a quest is
  undiscovered, a rumour, or already over is not retroactive; when the quest
  later becomes active the rule simply waits for the next assertion, which is
  what "watch" means.

One assert transition per (state event, quest) — the same shape
`assert_quest_objective_status` already uses for a ledger write outside any
beat — gives `quest_consequence_events` its dedupe key and provenance, exactly
as every other condition family does.

**The family is "outcomes", not "rewards", and the word matters.** A reward is
positive by construction; a relationship shift is _signed_ — charm the lady and
it goes up, embarrass yourself trying and it goes down. Framing the family as
rewards quietly excludes half the cases a DM needs (the guild has marked you,
the shrine is now watched). The corollary is the rule of thumb behind both new
actions: **a free-text field is what you reach for when the system has no verb
for the thing.** "This NPC now helps you" only felt like prose because there
was no action for it — and `npc_relationship` was sitting right there. Ask the
same question of the next one (a faction's standing, a shop's stock) before
adding a `notes` column.

**Two decisions inside `shift_npc_relationship` that look arbitrary and are
not.** It clamps at both ends rather than wrapping or raising, so a rule firing
on an already-`helpful` NPC is a no-op. And `unknown` is skipped entirely: it is
a member of `npc_relationship` but **not a rung on the ladder**, so shifting
from "we have not established this" is meaningless and mapping it to
`indifferent` would invent a stance the DM never set. Every path either shifts
and records `previous_relationship`, or does neither — so undo has a value to
restore or nothing to do, and nothing downstream reads a NULL and guesses.

**The absolute form, `to` (`20260908210324`).** The maintainer's example of
the reward a table actually hands out is "indifferent to helpful" — a stance
_stated_, which a signed step cannot say, and which the step form silently
skipped whenever the NPC still sat at the default `unknown`. `action_payload.to`
names one of the five rungs (never `unknown`); it applies from any stance,
`unknown` included, and records the previous value so `previous` restores
it exactly. Both forms stay: two beats that each nudge the same NPC still
compose through `step`, which "set to helpful" cannot do. A CHECK on
`quest_consequences` pins the payload to one shape or the other, coalesced
on both arms because a payload with neither key made each comparison NULL
and a NULL check passes. The one option list both authoring panels offer
(`RELATIONSHIP_SHIFT_OPTIONS`, `src/lib/quests/consequences.ts`) puts the
five stances first and defaults to "Becomes friendly".

**`create_calendar_event` without an `event_type` files under `'quest'` (#1011).**
`calendar_events.event_type` is NOT NULL and the payload's was optional, so a
rule authored without one failed at fire time and rolled the whole transition
back. The performer now defaults a blank type to `quest`.

**`unlock_quest` promotes `undiscovered` → `active` and marks the target's
entry beat `rumored` if it was hidden.** That was the one rung with no
trigger: nothing moved a quest _out_ of `undiscovered` except a DM editing it.
It used to promote to a quest-level `rumor` lane, "because the party has
_caused_ the sequel, not met it" — #874 retired that lane (since the redesign a
quest is undiscovered · active · settled, and rumour is a _beat's_ visibility),
so the same meaning now lives where the model says it does: the quest is
active, and what the party knows of it is the rumoured entry beat the journal
renders as "Rumoured: …". Undo restores `undiscovered` **only if the quest is
still `active`** — one the DM has since settled is not yanked back into hiding
by an unrelated step-back — and does not revert the beat's visibility: a rumour
heard is not unheard, and the DM can hide the beat.

**A quest has no audience of its own (#1194): it is visible when one of its beats is.**
`quests.player_visible_to` and per-member quest sharing are gone. `private.quest_shown_to_players(quest)` is true when
any beat is rumored or revealed (false for a quest with no beats), and `private.is_quest_player_visible` is that plus
"the caller plays in the quest's campaign". `get_player_visible_quests` and `get_player_visible_quest_beats` apply it,
so the client never filters quests by audience. Moving a quest to Active (board, rule, handout) rumors its entry beat in
a trigger, which is what makes it appear, and the first beat that becomes visible posts the "Quest shared" chat message,
also on the server. `private.reveal_quest(campaign, quest)` is what a handout (`apply_handout_reveals`) and a notice
taken from a presented notice board (`take_notice_board_pin`) call: an undiscovered quest becomes active and its entry
beat is rumored. The campaign is a parameter, not a courtesy: the take runs as a definer, so a quest outside the
campaign is left alone. Add a third path through this function, never beside it.

**A beat has an audience, and the quest follows it (#1194).** `quest_beats.audience` (`public.audience`: `nobody` | `party` | `members`) with
`audience_members uuid[]` says who sees the beat once it is rumored or revealed: `party` is every character the campaign
has now or later (a late joiner too), `members` names them, and a check holds the list non-empty exactly for `members`
(until #1292 PR 6a this was `visible_to uuid[]`, null for the party; hidden beats keep their audience for when they are shown). A player sees a quest when they can see one of its beats, so a quest reaches
exactly the union of its shown beats' audiences, and any shown whole-party beat makes it whole-party. The "Quest shared"
announcement is posted only when the beat that shows is a whole-party one. A handout reveals what it names to its
recipients, and a notice pin reaches everyone. Client: `QuestBeatVisibilityControl` writes it through
`useSetBeatAudience` (ticking everyone returns to `party`; the last member cannot be unticked), the flow node chips a
members-only beat ("2 of 4"), and the quest column's standing line reads `questAudienceOf()` in
`src/lib/quests/visibility.ts` ("Shown to the whole party", "Shown to Brannigan and Edda", "Hidden from players").

**`unlock_quest` deliberately leaves `parent_quest_id` alone.** "Unlocked by"
and "child of" are different relations: one trigger can legitimately open both a
sequel _and_ something unrelated, which is exactly what the maintainer's own
campaign does. Merging them would make every unlocked quest a child of its
trigger, and that is very hard to undo once data exists.

`quest_consequence_events` is the append-only log every rule fires into:
`private.apply_quest_consequences` runs it from both `assert_quest_objective_status`
and `transition_quest_runtime`, in the same transaction as the write that made
the condition true — which is what lets `previous` undo a rule's effect by
replaying the event's `previous_status`, and by
handle for a world action: `calendar_event_id`, `message_id`, and, since #850,
`journal_entry_id`, `favor_id`, `milestone_id` for the three new verbs.
Every handle follows the same pattern `calendar_event_id`/`message_id` set:
the row a verb wrote, so undo deletes by handle rather than re-deriving what
to remove.

**`held_at` (#850) is the Advance dialog's "hold this back" tick.** A rule the
DM unticks before submitting still logs an event — the record that this beat
or route carried it — with `held_at` set and nothing performed: no objective
moved, no journal entry written, no calendar event created. The beat's
Held payoff panel (`QuestRunHeldPayoff.vue`) and the quest card's "Held
payoff — not yet fired" read `held_at is not null and performed_at is null`.
A held event that also carries a delay is **never auto-performed when its day
arrives** (#1011): `private.fire_due_consequences` (#1016) reads only
`held_at is null` rows, so a held payoff fires solely from the Fire
button. It used to be
performed on the due date regardless, which is the hold being ignored. Firing
a held event from the log calls the same `perform_quest_consequence`
a due delayed action uses, which clears `held_at` alongside setting
`performed_at` — the one function performs both a due delayed row and a held
one, distinguished only by which column got it there. A held **ledger** verb
is the one case `perform_quest_consequence` records
`previous_status` **at fire time** rather than at
log time (a normal ledger verb moves the objective inline, in
`apply_quest_consequences`, so its previous state is already known when the
event is written) — which is what lets `previous` undo it correctly however
long it sat held.

**A delayed action fires on the server, on the date change (#1016).** A
delayed row (`after_days > 0`) is logged with `fires_on_year/month/day` and left
`performed_at is null` (a world action only: an engine-state verb, ledger or
`tick_clock`, applies inside the transition and is logged performed at once,
so the runner never applies it a second time; #1011 review). The trigger
`quest_consequence_events_due_on` stamps `due_on_year/month/day` =
`fires_on + after_days` on the campaign's own calendar as the row is written,
and `campaigns_fire_due_consequences` runs `private.fire_due_consequences`
whenever `campaigns.current_*` moves: every pending, unheld, un-undone delayed
row due on or before the new today is performed in `seq` order through
`private.perform_quest_consequence`, stamped with **its own due day** (a jump of
a tenday performs "three days later" on the third day, and dates its calendar
event there). It is the same shape as `campaigns_fail_overdue_objectives` and
sorts after it, so a delay an overdue objective's rule just logged is already
on the log.

- **Why the server does the calendar arithmetic.** The issue proposed having
  the client pass the due date in, but the rows are written by
  `apply_quest_consequences`, which eight server paths call (one of them the
  date-change trigger itself), so no client is there to ask. A calendar is plain
  data (`SettingCalendarDef`) plus one of three leap rules, so
  `private.calendar_add_days` over `private.calendar_shape` is one generic port
  of `addDays`, not a port per calendar. The built-in shapes are a copy of
  `src/settings/index.ts`, held equal by `calendar_day_math.test.sql` and
  `src/settings/calendarShapeMirror.test.ts`; custom calendars are read from
  `campaigns.custom_calendar`. A due date the calendar cannot place (or a custom
  definition too malformed to read) is stored as null and never fires.
- **A calendar switch restamps what is waiting** (`campaigns_calendar_restamps_due_consequences`,
  which sorts before the firing trigger) and fires anything now due, since the
  client always read the wait on the current calendar. It fires only when
  `private.calendar_shape` changes (`20261021163240`), so editing a custom
  calendar's moons or seasons (#1086), which no due date reads, restamps nothing.
- **An action that cannot be performed aborts the date change with it**, as it
  aborts a beat advance. Nothing is left half-applied behind a date that moved on.
- **No client watches for it any more.** `useDueConsequences` (the DM shell's
  watcher) is gone: it only fired while a DM had the app open, two tabs raced,
  and a failure left the rest waiting. The dashboard's "Quest consequences due"
  widget counts down to the stored `due_on_*` rather than computing its own.

A ledger verb applies **immediately** regardless of `after_days` when it is
not held: only the (now eleven) world actions are ever deferred by
`perform_quest_consequence`, which does not know how to perform a ledger verb
that fired inline. `after_days` on a ledger-verb row is authored intent, not
(yet) an enforced wait. The one exception is a **held** ledger verb (#850,
`held_at` above): holding defers it regardless of `after_days`, since holding
means the DM chose not to let it fire with the transition at all.

### `npc_favors` — what an NPC owes the party (#850)

`id`, `campaign_id`, `npc_id`, `quest_id` (nullable — set when the favour came
from a quest rule, null for one the DM typed straight onto the NPC), `text`
(1-500 chars), `source_event_id` (the `quest_consequence_events` row that
wrote it, when one did), `settled_at`, `created_by`, timestamps. Written by
the `owe_favor` consequence or directly by the DM. `settled_at` marks a favour
repaid; a settled row is never deleted — it is the record that it happened,
the same way a completed objective is never un-completed by removing its row.
RLS is DM-only (`npc_favors_dm_all`).

`useNpcFavors(npcId)` / `useCreateNpcFavor` / `useSettleNpcFavor` /
`useDeleteNpcFavor` (`src/composables/npcs/useNpcFavors.ts`) are the data
layer; `NpcFavorsSection.vue` is the surface — the "Favours owed" block on
the NPC sheet's Relations tab (`NpcTabContent.vue`), unsettled favours first
with a Settle button, settled ones struck under a divider, and an inline add
for a favour the DM types straight onto the NPC (`quest_id` null).

### `party_milestones` — what the party earned (#850)

`id`, `campaign_id`, `quest_id` (nullable, same rule as `npc_favors.quest_id`),
`text` (1-500 chars), `source_event_id`, `created_by`, timestamps. Written by
the `award_milestone` consequence or directly by the DM. RLS is DM-write,
**member-read** (`party_milestones_member_select`, `private.is_campaign_member`)
— unlike `npc_favors`, this table is meant for players to see, so every
campaign member can select it directly.

**Live through the campaign doorbell.** `party_milestones` rings its campaign
on insert, update and delete (`public.signal_campaign_change()`; insert and
update since #999 4.2, `20261009233206`, when the doorbell became the only
route), and the party screen refetches. Until then it was also in the
`supabase_realtime` publication for inserts and updates, with the doorbell
covering only deletes, which a campaign-filtered subscription never saw.
`campaignSyncTables.test.ts` (the live-sync registry test) now also reads
doorbell triggers wired by later migrations, so a table born after the
doorbell was introduced can be registered without editing history.
`award_milestone` also posts a 🏅 `campaign_messages` broadcast, so the table
hears about it in chat as well as seeing it appear on the party screen.

`usePartyMilestones()` / `useCreatePartyMilestone` / `useDeletePartyMilestone`
(`src/composables/party/usePartyMilestones.ts`) are the data layer;
`PartyDeedsPanel.vue` is the surface (on screen **Deeds** since #1021 row 27, so that a milestone means a level; see party-characters.md, "Level milestones") — a card on the party page
(`PartyView.vue`, between the tracker and the group portrait), newest first,
each row naming the quest it came from, with an inline add for one the DM
grants by hand.

### The rest

`quest_refs`.

Types live in `src/types/quest.types.ts`. There is **no `QuestFlow` domain type** —
"flow" in this codebase means the rendered graph, and `lib/quests/flow.ts` holds
Vue Flow view-model wrappers only.

---

## DM surfaces

| Route                       | Component                                       |
| --------------------------- | ----------------------------------------------- |
| `/quests`                   | `views/quests/QuestsView.vue` → `QuestList.vue` |
| `/quests/new`               | `QuestDetailView.vue` → `QuestFlowStarter.vue`  |
| `/quests/:id`               | `QuestDetailView.vue`                           |
| `/quests/:id/beats/:beatId` | redirects to `/quests/:id?beat=…&open=1`        |

**The Level Plan** (#1021 row 27; canvas _Level Plan_, `https://claude.ai/artifact/VV84bn6q3VdXQPqJezBiwz`, frames 01 to 03, approved 19 Nov 2026) sits above the board for the DM (`QuestLevelPlan` in `components/quests/levels/`). By milestone it shows the last level reached, the next milestone (gilt, with its items, "1 of 2 done" and a meter) and the one after, and the first level nobody has set ("Set one" goes to the Party page's Levels card, the only place milestones are edited); `levelStations` in `lib/quests/levelPlan.ts` picks them. By experience it shows each character toward the next level and what each open quest is worth shared (`questWorths`, rounded down as the database gives it, "brings all to level N" only when it lifts every character). Under the next milestone, `QuestLevelFlags` warns of the prepared fights of its quests (and its objectives' quests) that will be **Trivial**, **Deadly** or beyond at the level the milestone brings (`fightFlags`: the encounter's own rating, `lib/encounters/difficulty`, every character taken at that level; an encounter with no party of its own is judged against the whole party; a finished one is past). Medium and Hard stay quiet. The flags component is mounted only where there is something to check, so its encounter reads happen only then. The strip folds to one line, kept per campaign (`levelPlanFoldedFor` in the quests UI store); on a phone only the next milestone shows, with the later ones behind a link. The maintainer on the warnings: "estimates on quests! I never asked for that but it sure is welcome".

`/quests/:id` and `/quests/new` are top-level siblings of `/quests`: a quest is a
full page at every width (see below for why it stopped being a modal on 8 Sep
2026), and creating one is the full editor; neither has a list to sit over.
The beats route is kept so old links and `returnTo` paths still land: it
resolves to the quest screen with that beat opened. Static segments outrank
`:id`, so `/quests/new` still wins.

**Four ways to start a quest**, all reachable without leaving the quest list:
typing one (`QuestFlowStarter.vue`'s own form — title, starting lane, optional
premise), generating hooks (the `quest_hooks` card in the Familiar, opened from the list's
"Generate" button), and — since #839 — pasting a page from a book
(`QuestPasteImportPanel.vue`, a `SegmentedControl` mode inside
`QuestFlowStarter.vue` itself). The paste mode does **not** run a second
extraction contract; it drives the same `document_imports` row and the same
`useDocumentImportRunner`/`runImportSweep` machinery `DocumentImportWizard.vue`
uses (see `context/features/document-import.md`), just through one compact
confirmation instead of a step per entity kind. The quest lands first (same
landing `createFlow` already used) via its own title/premise
editor with a caution line if the campaign already has a same-titled quest;
anything else the page yielded (locations, NPCs, monsters…) gets one
`ImportKindReview` group per kind — the same link/create/generate/ignore
per-entity decision the settings wizard offers, not a per-group toggle. The
full step-per-kind wizard in Campaign Settings → Document Import is otherwise
unchanged and still the way to bulk-import a whole chapter.

**Paste a page and Design it appear only where the campaign's AI choice allows
them** (#1449): Paste a page is an extraction, part of smart search, so it shows
at Smart search only and Everything; Design it is a model conversation, so it
shows at Everything only. At No AI a DM sees "Type it" alone rather than a mode
that only leads to a refusal, the way the NPC and monster sheets hide their AI
buttons.

**The fourth — since #873 — is designing one in conversation** ("Design it",
the third `SegmentedControl` mode: `QuestDesignerPanel.vue`). The DM writes
what the quest is and the stages they see; the model proposes the whole tree
in the #822 representation and, where a fork is genuinely ambiguous, **asks
back** (`QuestDesignQuestionCard.vue` — what it is about, why, two to four
options, free text as the escape hatch) rather than guessing or flattening.
The maintainer's framing, from #823: "asking back questions when it thinks a
fork may need more or less options but isn't sure." Answering revises the
tree in place — `QuestDesignTreePreview.vue` badges each beat new / changed
and lists what was removed, from `diffDesignTrees` (`lib/quests/designer.ts`)
— and an empty question list means the tree is settled. "Create quest" lands
it through `useCreateQuestFromHook` exactly as a generated hook lands, with
`ai_provenance.generatorType = "quest_design"`.

Three decisions, all in the epic and the edge function's header: **turns are
stateless** (nothing in this app holds a conversation and `callText` is one
system + one user message on every provider, so each turn carries the prose,
the previous tree and every answer so far, and the model returns the whole
tree with stable keys — "revise only what the answers affect" is a prompt
rule the client diff makes visible); **a fast model per provider**
(`provider_config.fast_text_model`, null = fall back to `text_model`,
editable on the admin Providers tab, because a back-and-forth cannot wait on
the strongest model each turn); and **priced per exchange with a running
total and a ten-turn budget** (`quest_design_turn`, 1 credit; the budget is
enforced server-side by the `turn` number the client sends), so a DM who
answers eight questions is never surprised by eight charges — they watched
the total climb. Single sitting, create only: editing an existing tree is a
different feature (#834's diff surface, not built), and nothing here touches
runtime, the ledger or an existing quest.

`/quests/:id` is **one screen** (epic #1183, 13 Nov 2026, canvas _Quest One
Screen_, frames `01 Delta` to `07 Phone`; second pass #1194, 14 Nov 2026, frames
`08 Second pass` to `11 Nothing selected: the quest`): the story flow with a
drawer on its right. There are no tabs. The drawer reads what is selected:

- **Nothing selected: the quest** (`QuestColumn`).
- **A beat selected: the beat** (`QuestBeatColumn`).
- **A route selected: the route** (`QuestRouteColumn`).

**The drawer is a drawer.** Each state is one column, and a **tab on the
drawer's left edge** is the only way to open it wide. Folded, the tab names what
is behind it, written spine-wise ("Payoffs, loot and prep" on a beat, "Payoffs,
clocks and sub-quests" on the quest, from `wideHint` in `lib/quests/drawer.ts`;
the phone sheet's button and the md-to-lg button say the same), because a bare
chevron hid the payoffs so well that even the maintainer forgot they were there
(10 Dec 2026). Wide keeps the same column
in the same place and unfolds the rest of the beat (`QuestBeatWide`) or the
quest (`QuestWide`) to its left, over the flow, in two columns sized to the
screen. It folds back from the tab, from a click on the flow strip left showing,
from **Esc**, or from a click anywhere outside the drawer. The drawer has its own
padding in every state. Wide is not stored: opening it is a choice made again each
time. The tab is a bare `<button>` with scoped CSS in `QuestDrawer.vue` on purpose,
not a missing `AppButton`: it is a one-off flap (border on three sides, rounded on
one, anchored to the drawer's edge) that no button variant describes. The three
circles of `QuestVisibilityTrack` are bare buttons for the same reason, each with a
padded press area around a small drawn circle.

**The selection is the URL** (`useQuestSelection`): `?beat=` a beat, `?edge=` a
route, `open=1` the drawer wide on that beat, `open=party` "run", which selects
the beat the party stands on (on `?thread=`, else the primary live thread) and
trades itself for a plain `beat` plus `open=1` once the runtime answers. A link,
a bookmark and the back button then all say what the screen says; selecting
replaces rather than pushes, because picking a beat is not a place to go back to
(`questLink`, `lib/quests/navigation.ts`, builds every such link; the retired
`view`, `mode`, `overview` and `edit` keys are dropped). **Esc** folds a wide
drawer back to its column and a second press deselects, through the hotkey
registry, which already leaves text fields alone; a click on empty canvas
deselects too. The drawer remembers its width per quest (`drawerWidthFor` in the
quests UI store, a drag handle on its left edge).

The flow's toolbar leads with the title and ends with **Send to Scriptorium** and **Delete quest** as icon buttons (no header band, no More menu, 14 Nov 2026); the rest of what the
page header used to carry lives in the quest column (below).

Below `md` the drawer is a bottom sheet (`QuestSheet.vue`), over the outline
that replaces the canvas there. It **peeks** with nothing selected: "The quest",
one status line (objectives done of total, the first unfilled clock) and **Run**
(`questLink(id, { party: true })`). It rises to **half** for a selected beat or
route, where collapsing deselects (`select({})`), and to **full** for the quest
column. A spacer of the sheet's height keeps the outline's last row reachable.

**A quest is never a modal.** It was, briefly: `/quests/:id` nested under
`/quests` so the overview could pop over the log the way an NPC sheet does,
with a `questFullScreenId` flag keeping an in-quest switch from dropping
the DM onto the list with a popover open. The maintainer's verdict on using it
— "too much data and inconsistent" — retired the whole arrangement the same
day: the route is top-level again, `QuestDetailModal.vue` and the flag are
gone, and every surface is the same kind of page. A link names a selection
with `?beat=`, `?edge=` and `open=` and never touches broadcasting (`ui.dmMode`); the retired
`?view=`, `?mode=run`, `?mode=details`, `?mode=build` and `?overview=true` shapes are
neither generated nor read.

**`:contained` follows the graph.** The canvas is a fixed-viewport surface that
scrolls itself, and the quest screen is the graph, so the page is always
contained (`:contained` in `QuestDetailView`). Do not put a second, long-document
surface inside it: it would inherit the canvas's `overflow:hidden` (#776).

### The quest column (frame `11 Nothing selected: the quest`)

`QuestColumn.vue`: the quest as the table reads it, with the objectives pinned
at the foot. A quest shares a beat's data model, so the quest's own rules show
as **Payoffs**, the way a beat's do.

- **Where it stands**: a status line over the title, the quest's status as a select
  (`quests.status`, saved at once, the one place in the drawer that writes it) then
  "Shown to players" or "Hidden from players" (derived from the beats: shown when any beat
  is rumored or revealed). A quest the party let go is failed here whatever its objectives
  say; until 10 Dec 2026 the status was the wide part's "Board lane", which a DM looking for
  how to fail a quest never found.
- **Players read**: `quests.summary`, one plain-text line the players read about
  the quest.
- **Notes** (`quests.dm_content`, rich text, DM only): what belongs to no single
  scene, a session plan's premise, goals, themes and prep. Read by default,
  **Write notes** / **Edit notes** to change it.
- **Objectives** (`QuestObjectivesFoot`), pinned at the foot, each naming the
  beat that raises it. `QuestSettledPrompt` heads it ("Every objective is
  resolved.", **Mark completed**, **Mark failed**, **Keep running**; #1011).

The wide part (`QuestWide`) holds the rest, one autosaved editor per field and no
explanatory prose: the Details (giver, location, **Part of**, **Worth** in an Experience campaign, tags),
clocks, the quest's own **Payoffs** (`QuestRulesPanel`) and threads once the
quest holds one. The toolbar's end (`QuestMoreMenu`, now two icon buttons): **Send to
Scriptorium** and **Delete quest**, which navigates to `/quests`.

**Why the quest has notes again (#1194).** #793 moved all quest prose onto beats,
and `summary` stayed because a premise is identity. A real session plan carries a
premise, goals and themes that belong to no one scene, and an imported plan lost
all of it into whichever beat came first. Every beat's wide part carries the
notes folded, so the table side never has to leave the beat to find them.

### The story flow (frame `02 Story flow`)

`QuestGraphDesigner` + `QuestFlowCanvas` compose the graph; the drawer beside it
(`QuestDrawer`) reads whatever is selected without leaving the canvas.

- **The first view is readable; Fit is the overview** (#944). The frame draws
  Fit and Current beat side by side with the beats legible. With no stored
  viewport the canvas fits, and if that fit falls below
  `QUEST_FLOW_READABLE_ZOOM` (0.75) it opens instead on the party's beat at
  full size (else the entry, else the leftmost; `openingBeatId` in
  `lib/quests/viewport.ts`), moving there when the runtime answers late unless
  the DM has already moved the canvas. `min-zoom` is `QUEST_FLOW_MIN_ZOOM`
  (0.05) so Fit really fits: at the old 0.25 a 15-beat chain was clamped into a
  strip both unreadable and overflowing the pane.

- **Swimlanes** (`QuestFlowSwimlanes.vue`, geometry in `lib/quests/swimlanes.ts`)
  are dashed rectangles drawn behind the nodes, one per live or waiting thread,
  transformed with the canvas viewport — framing every beat that thread has
  visited plus wherever its cursor stands now. A thread with nothing to show
  yet gets no lane at all rather than a lane the size of a point. The tag
  reads "party is here" for the oldest live thread, "still running" for every
  other live one, "waiting" for a parked thread.
- **The wire draws its own kind** (`QuestFlowEdge.vue`): solid gold for
  `choice`, a blue double-rail for `parallel`, dashed grey for a closed gate.
  Every edge labels itself rather than carrying DM-authored text — the
  target beat's title is the route's outcome (see `quest_beat_edges` above).
- **A node carries a chip per live thread standing on it** (`QuestFlowNode.vue`),
  plus payoff, loot, converge and site facts, so the graph reads as a state
  board rather than a static flowchart.
- **The drawer** (`QuestGraphDesigner.vue`) shows one of three things, chosen by
  the selection in the URL: the quest column (above); a selected beat
  (`QuestBeatColumn`: where and title, the marks, read-aloud, description and
  **Where it can go**); or a selected route (`QuestRouteColumn`, below).
  `QuestGraphOutline` is the sub-`48rem` and screen-reader fallback of the
  canvas, one row per beat with its thread and state; it reads the same marks
  the nodes do.
- **Visibility on the flow.** Every node carries three circles on a black line
  (`QuestFlowNode`): black outlines, only the fill grows, in grimoire red
  (`--live`), for hidden, rumored and revealed. The beat column shows the same
  small track beside its marks.
- **Beat fills and bookmarks (#1183, story F).** `beatMark` (`lib/quests/beatMark.ts`)
  is the one place that decides how a beat reads, so a canvas node and an outline
  row cannot disagree. The **fill** says where the beat sits: gold where the party
  is, green the start (the entry), white past, light grey pending; gold wins over
  green, and green over white. A **corner bookmark** (`QuestBeatBookmark`) says
  what happened to it and is never clicked: grey untouched, green done, gold
  party here, red with an x failed, dark and slashed with the title struck for
  unreachable. Both are paired with text for screen readers.
- **The toolbar** carries the progress tally (visited, live, ahead, cut off) with
  the **prep-gap list** (`QuestGapMenu`, "N prep gaps", a menu of beats that
  need something, each selecting its beat); **+ Beat** (one dialog for a beat and
  its route's kind; the separate parallel-route button is gone). **Fit** and
  **Current beat** are icon buttons in the flow's top-right corner. Beside them (story H of #1183, `QuestFlowMarksBar`):
  an **Undo** button, with **⌘Z / Ctrl+Z** through `useHotkeys` (inside a text
  field ⌘Z stays the field's own undo), which takes back the newest move on the
  quest, whether it was played at the table or marked afterwards, and replaces
  Previous and every Clear; and **Marks go to:**, a session select (**No session**
  or one of the sessions; it defaults to the open session, else the last one
  played; `useQuestMarkSession`). There is no Players' view: the three circles on
  every node (below) say what the party knows.
- **The gate editor (#1011)** in the route column (`QuestRouteColumn`): with no conditions the
  panel reads "No conditions: this route is always open." **Add condition**
  appends a card (an objective `EntityCombobox`, which excludes objectives
  already used by another condition, and one `AppCheckbox` per status, the
  fourth disabled once three are ticked, `GATE_MAX_STATUSES`). Once there are
  two or more conditions a `SegmentedControl` offers **All of these** /
  **Any of these** (`gate_mode`), and a line under the cards reads the gate
  back (`describeQuestRouteGate`). Save writes the whole gate in one call,
  `set_quest_route_gate(edge, mode, conditions)` (SECURITY INVOKER: RLS
  authorizes), so a failure can never leave a route with fewer conditions
  than the DM meant (which could open it), and a refetch mid-save cannot
  swallow a mode change; `validateGateDrafts` names the first problem in the
  DM's words first. The canvas pill for a closed
  route and the beat use the same sentences.
- **`QuestConvergeControl` (#1011)** on the selected beat: "When threads
  arrive", a `SegmentedControl` of **Each runs on** (`any`) / **Wait for the
  others** (`all`) with the one-sentence explanation under it (`lib/quests/converge.ts`).
  `converge_mode` existed since #850 but had **no editor anywhere**: it could
  only be set by the designer or the database. The control shows only where
  it can matter, `convergeMatters`: the beat has at least one incoming route
  _and_ the quest has a parallel route somewhere (a quest of choices alone has
  one cursor and nothing to wait for). Saves on click through
  `useUpdateQuestBeat`.
- **The new-beat dialog** (`QuestBeatComposer`) asks for the route's kind when
  the beat follows another: "They choose one" or "And also", plus what the
  party does. The invariant it and `QuestRouteColumn` both enforce: **a
  parallel route may never be the only way out of a beat**, so "And also" is
  disabled, with a tooltip explaining why, until the beat already has a
  `choice` route.

**The route column** (`QuestRouteColumn`, frame `10`): a route says **what the
party does** (`label`), **what it costs** (`note`, one line) and its **kind**,
_choice_ or _and also_ (`parallel`). `label` replaced `thread_label` (#1194): an
"and also" route's label already names the thread it opens, so it is the one
field. Below them the gate editor, what taking the route does, **Save route**, and
pinned at the foot **Take this route** and **Delete route**. A route read in a beat's
**Where it can go** shows the same label and note.

### The beat in the drawer (frames `09 The beat`, `10`)

A selected beat is one column (`QuestBeatColumn`), in table order:

1. **Where and title**: the kind and where it is staged (a link to the place),
   and the title.
2. **Marks** (`QuestBeatMarks`): **Entry**, **Party here**, **Failed**, with the
   small visibility track (below).
3. **Read-aloud**, then the **description** (`dm_content`) and **How it plays**.
   Reading by default; **Edit text** swaps the body for the one autosaving form
   (`QuestBeatFields`), so there is no Save button and no Play/Prep switch.
4. **Where it can go**, pinned at the foot (`QuestBeatWays`): the routes out
   drawn as a fork. Choices share a solid stem ("They choose one" when there are
   several), "and also" routes a dashed one. Each route shows its label and note,
   and **Take** when the party is here (it opens `QuestAdvanceDialog` preselected
   on that route; **Alt+Right** does the same when exactly one route is open). A
   closed route says why first (`describeQuestRouteNeeds`, #1011).

The wide part (`QuestBeatWide`), in order: **the site** first when the beat is
staged at one with rooms (`QuestSiteHandoff`, **Enter site** / **Leave site**,
**Show map to players** / **Hide map from players**); who and what is here
(links), the placements (`QuestBeatAttachmentsPanel`; a **Check** attachment leads
with its roll, e.g. **Roll Insight**, and every other placement opens in
`QuestRunContainedTool` without leaving the beat) and loot; the **quest's notes**
folded; **what players read** (`QuestBeatWideRead`: the rumor and reveal lines,
and the **Secret** tick); **when the party gets here** (`QuestPayoffPanel`: the
payoffs, objectives among them, and held payoff); and **prep** (`QuestBeatWidePrep`:
the prep gaps, kind and staged-at place). The drawer used to run one thread at a
time through a thread bar; the thread is still `?thread=`, defaulting to the
quest's oldest live thread, and switching it is pure navigation (the quest's
threads panel in the wide quest part focuses one).

**A beat can be a canon secret (#1255 item 21).** In the beat editor, "This is the canon secret…" picks one of the
campaign's canon secrets (`quest_beats.canon_secret_id`; "Not a canon secret" unties it). A tied beat shows the secret's
words, its state (a word and a shape) and "Edit it in the canon" in place of its own DM lead, which stays in the database
and shows again when the beat is untied. Revealing a tied beat (the visibility circles, `QuestBeatVisibilityControl`) then
asks inline "Reveal the secret to the party too?" (`QuestBeatRevealSecret`) while the secret is not yet revealed; "Reveal it"
is the canon's own reveal (`useRevealSecret`), "Not yet" leaves it. Revealing the beat alone works as before. The column is
never in a player projection.

Where the party stands decides the moves: with the party here, **Take** on a
route and **Undo**; elsewhere, **Party here** on the marks, which fills in the way
there (below).

**Held payoff** (`QuestRunHeldPayoff`): loot sitting in `loot_placements` with
`delivery_state: "held"` **on a beat some thread of this quest has entered**
(`lootHeldByTheRun`), and `quest_consequence_events` rows with `held_at` set,
both quest-wide because a payoff held three beats ago is still the DM's to
dispatch today; `delivery_state: "held"` alone only means "not dropped yet", which
all prepared loot is, and filtering on that alone listed the whole quest's loot as
already fired on the first beat of a fresh run (#1164). The quest's objectives and
clocks live in the quest column and its wide part, not in the beat.

**Ending a session is the session rail's job, not the quest's**: the beat holds no
session controls. Ending a session leaves threads where they are (see "Semantics
not to re-litigate").

Runtime context, live chains, runtime state and the thread list refresh when
the campaign doorbell rings for `quest_runtime_state`, `quest_threads` or
`quest_beat_transitions` (`20260928225909`); none of them polls. The tables are
never published as rows: `20260810000012` keeps DM-only quest history out of
realtime payloads, and the doorbell carries only the table's name. Every
command carries `expectedVersion`.

**Audio no longer calls the soundboard store directly (#870).** A `sound` /
`audio_scene` / `playlist` attachment's play/stop/fire button goes through
`requestAudioCue` / `releaseAudioTheme` (`src/lib/audio/audioTriggers.ts`),
the same trigger bus an encounter's theme and a location's ambience use, with
`sourceId = beat:<beatId>:<attachmentId>`. That is what makes a beat's cue the
loudest, most deliberate intent in the room — see soundboard.md's "Who wins
the slot" — rather than a raw store call that could silently stomp whatever
ambience or encounter theme was already running with no way to hand it back.
The button's own "is this active" state reads `useActiveAudioTriggers()`
(a cue owned by _this_ attachment's `sourceId`, not merely "is this playlist
playing somewhere") so it never disagrees with the `CausedByChip`. Closing the
beat's wide part (unmount) releases the cue, mirroring `EncounterRunner`, whose
battle music would otherwise follow the DM around the app with nothing left on
screen to stop it.

### The beat's site (wide part)

`QuestBeatSitePanel`, in the beat's wide part, is the site a beat is staged at:
the "This beat can become a crawl" empty state when nothing is chosen yet, or,
once staged, the full sheet epic #868 (S12) grew it into.

**`QuestBeatSitePanel`'s picker now offers a site's rooms indented beneath it,
not only the site itself** — the same depth-indented shape every other
location combobox already uses. Picking a room sets **"Opens at"**: the
party's entry point when Run enters the site, versus "the site itself" when
none is chosen and Run opens at the site's own map. Beneath that, three more
rows read the site as it stands right now, computed from the same reachable
subgraph a room's opening point defines (the whole site's rooms when staged at
the site itself, since there's no single entry point yet to walk from):
**"Prepared on the way"** (trap/encounter/puzzle counts reachable from the
opening room — features and loot already have their own rows elsewhere on the
sheet and would double-count here), **"Ambience"** (the resolved theme via
`resolveInheritedTheme()`, walking from the opening room the same way
`usePartyAmbience` does at the table — see world-building.md), and **"Site
readiness"** — `siteReadiness()`, the same five-check module the Atlas place
pane's meter runs (world-building.md), reused here over just this one site's
own data.

**The readiness header reads its own rows (#881).** The section header carried
a bare `IconWarning`, rendered whenever the section rendered — so a site that
was published, had its ways out traced and had every space bound still wore a
caution triangle above three green checks, which is what the DM reported. It
now keys on `siteReady` — `floorPlanPublished && waysOut && bound`, the same
three checks the rows below state — and shows a check when they all hold. That
is deliberately broader than `deriveQuestBeatPrepGaps`'s `"site"` kind, which
fires on `!bound || !waysOut` and ignores the floor plan: the board's chip
answers "can the party walk this site", while this header only has to agree
with the rows underneath it. A site missing only its map therefore shows
caution here and no gap chip on the board, and both are right. The third row
also moved from `unboundSpaces > 0` to `caption !== null`, so the _untraced
rooms_ gap — which `siteReadiness()` has always computed and captioned, and
which `bound` counts — finally has a line it can appear on instead of being a
gap with no row.

**A hand-traced plan says so (#878).** `siteMetaCaption` had two states and
needed three. `locations.map_published_rev` is written in exactly one place,
`useMapPublish.ts`, so it means "a Cartographer bake was published onto this
site" and nothing else — tracing rooms by hand in the Atlas writes
`location_map_regions` and never touches it. "Plan never published from the
Cartographer" was therefore strictly true of a hand-traced site and still
wrong, because the DM read it as "this site has no floor plan" and went
looking for a bake they never needed. The caption now distinguishes
`plan published rev N` / `plan traced in the Atlas` / `no floor plan yet`.

**Site readiness is a beat gap.** The Quest Board already renders `has-gaps`
on a beat missing its people or its handouts; a site that cannot actually be
walked (unbound spaces, no ways out) is the same class of gap, so
`deriveQuestBeatPrepGaps` gained a `"site"` kind: it fires when `!bound ||
!waysOut`, with the same caption priority `siteReadiness()` itself uses — an
unbound shape is the cheaper fix, so it leads; a site with everything bound
but no doors at all still can't accept the party. **`useSiteBeatGaps.ts`**
(`composables/quests/`) is what makes this affordable on the story flow
canvas, where several beats can be staged at several different sites at
once: it batches one regions query and one doors query across every staged
site rather than mounting one `useSiteStructure` per site, and
`QuestGraphDesigner.vue` feeds the result into `QuestBeatSiteInput.readiness`
alongside the existing `site · N rooms` fact.

### The beat's payoffs

`QuestPayoffPanel` ("when the party gets here"): this beat's
`quest_consequences` and `loot_placements` rows as **one list**, each row tagged
`auto` (fires from the engine) or `you dispatch` (a human action), objectives
among them. See "Threads, parallel routes and payoff" above for why the tables
stay separate while the surface does not. It has **thirteen quick-adds**: Item,
Riches (loot); Influence, Knowledge, Quest, Favour, Milestone, Event, Handout,
Tick clock, Move NPC, Companion, Standing (consequences, one button per action
the DM might reach for without opening a condition form first). The last four
are #1011's: they share `QuestWorldVerbFields.vue` with the Rules panel and
`PayoffIcon` grew `clock`, `pin`, `party` and `faction` for their rows. A new
objective is added here, as **New objective this beat raises**: a dormant
objective and the `raise` rule that surfaces it, in one step (#1194). The
quest-scoped rules live in `QuestRulesPanel.vue` (**Payoffs** in the wide quest
part).

### Fill with AI on the beat (#910)

`QuestBeatFillBar.vue`, mounted at the top of `QuestBeatFields.vue`, proposes the beat's **title, read-aloud and DM lead** from the quest around it. It shows only when the campaign is at Everything; steer box, cost badge and button. State: `src/ai/useQuestBeatFill.ts` (label "Beat"). `generate-entity-text` with `generator: "quest_beat"`, ledger reason `quest_beat_generation`.

_Grounding_ (`buildBeatFillConstraints`, `src/lib/quests/beatFill.ts`): the quest's title and summary; this beat's kind, current title and an excerpt of its notes; the place it is staged at; the story thread when the quest runs more than one; up to three beats that come before and three it leads to (title plus a 160 character excerpt of each lead, so the fill continues the flow rather than restating it); and the open (dormant or pending) objectives. Every line is clipped to 400 characters and there are at most 12, because either overrun is a 400 from the server. `normalizeBeatFill` accepts a result with read-aloud or DM lead; a title alone is not a fill.

_It writes into the beat's draft, not the database._ `applyBeatFill` (`beatDraft.ts`) sets the fields the fill returned and keeps the rest, then the beat autosaves like any edit. If the beat already has read-aloud or lead text, the DM is asked "Replace the existing text?" **before** the spend, so declining costs nothing.

_Provenance signature:_ the draft carries `ai_provenance` plus `ai_content`, a signature of title, lead and read-aloud at the moment the fill landed (`contentSignature`). `questBeatDraftToUpdate` keeps the provenance as generated while the live text still matches that signature and stores `markEdited()` once the DM changes any of the three; edits to unrelated fields (such as how it plays) do not flip it, and a refetched row compares equal by value so it is not seen as a change.

### What players know: visibility is written by moves (#1194, frame 08)

A beat's `visibility` is `hidden`, `rumored` or `revealed`. Moves update it
automatically, and the DM can also choose a state with the labeled controls:

- **Arriving reveals** the beat.
- **One route away rumors** a beat on its own, unless the beat is **Secret**
  (`quest_beats.secret`: players hear nothing until the party arrives).
- **Undo and a step back take it back.** `private.quest_arrival_visibility`
  (a trigger on `quest_beat_transitions`) records what it changed on the
  transition (`visibility_changes`), so Undo restores exactly that and no more.
- **The DM may set a beat's visibility with labeled Hidden, Rumored and Revealed buttons, never below its floor.** `visibilityFloor`
  (`lib/quests/visibility.ts`): a beat the party has stood on is at least
  revealed, a non-secret beat one route ahead of a live thread is at least
  rumored. The beat's controls disable only the steps below the floor. Whole
  party is a separate audience setting: it says who sees the beat once its
  visibility is Rumored or Revealed; it does not itself change a Hidden beat.
- **No sharing step.** A quest shows when one of its beats does, so a move that
  shows a beat shows the quest; nothing is shared with anyone. The first beat that
  becomes visible posts the "Quest shared" chat message, server-side in a trigger.
  `useSetBeatVisibility` only writes the beat's visibility.

There is **no player preview** of a quest: no eye on a beat, no Preview, no
Players' view lens, no preview drawer. A beat shows the lines players read and
every node shows its three circles.

### Marking what happened, on the flow (#1183, frame `05 Advance`'s other half)

A DM adopting the beat model mid-campaign, or one who improvised a session the
flow does not reflect, has a played history and an empty runtime. Walking the
party through beats the table already lived would write a log that claims
tonight's session replayed the whole quest, so marking records history on the
flow itself, **with no mode**, and the server does it in one transaction.
_"Backfilling ten sessions of history should not mean performing them."_

- **A route's column** has **Take this route** (`QuestTakeRoute`) and a "Taking it
  will" preview (`previewRoute`, `lib/quests/moves.ts`): the beat it marks done,
  each payoff that fires, the sibling choices that become unreachable, and, for a
  parallel route, "Open a thread". Two ticks ride with it: **Party here** (named
  for the target's staged place when it has one) and **Hand out ‹loot›** per held
  loot row on the target. **Selecting a route never commits**; only the button
  does. Choices not taken become unreachable and parallel routes stay open.
- **A beat's column** has one row of checkboxes (`QuestBeatMarks`): **Entry**,
  **Party here**, **Failed**, beside its small visibility track,
  with "On arrival" and "If it goes wrong" listing the payoffs that fire for each.
  Checking Entry or Party here moves it from another beat; a checked box stays
  checked and is moved, not cleared. Party here and Failed need a thread (the
  focus thread) and are disabled without one.
- **A move fills in the way there.** Marking a beat further along (or taking a
  route that is not the next one) writes the beats between as well: the way from
  where the thread last was, or from the entry when it has not started, that the
  thread has not reached, each with its arrival rules, the route it took as
  provenance `edge_id`, and that route's payoffs.
- **A route has three states (#1194, `routeTakeState`, `lib/quests/moves.ts`)** by
  where the focus thread stands (`threadStandings`: its newest arrival, else its
  cursor, else the entry, as `mark_quest_move` reads it). Leaving from the party's
  beat: **Take this route**. Further on (a forward way from the party to its
  source): **Mark as taken**, and the preview adds "Marks X, Y done on the way".
  Behind or cut off: the button is greyed with the reason ("Already taken" when
  its target was reached, "The party is past this route; use Undo to go back"
  when its source was passed, "Cut off by an earlier choice" otherwise). It is
  never offered backwards.
- **The way is the DM's to name when there are several** (`waysBetween`: simple
  forward paths, shortest first, capped at 6). The player's quest log is told in
  the order of the filled-in beats, so a guessed way would tell scenes the party
  never played. With two or more, the route column lists them as radios
  (`QuestWayPicker`, each way named by the beats it fills in) with none picked and
  the button disabled; **Party here** and **Failed** on a beat open a small
  `data-slip` popover with the same picker and a confirm button. With one way
  there is no picker; the preview names it. The client always sends the way as
  `p_via` (beat ids in order from where the thread stands to the route's source,
  or to the beat), so the server never guesses; without `p_via` it takes the
  shortest (`private.quest_beat_path`). A way that does not start where the thread
  stands, or has a step that is no route, is refused with 22023.
- **A parallel route opens a thread**, as Advance does at the table.
- **One Undo takes a whole move back.** Every transition one call writes carries
  one `move_id` in its provenance, so the filled-in way there and an opened
  thread go together.
- **Marks are filed under a session** (the toolbar chip), but marking starts no
  session and touches no quest status: a fix to the record is not sitting down to
  play.

Backed by `mark_quest_move(campaign, quest, thread, kind, edge?, beat?, session?,
place_party?, dispatch_loot_ids?, move_party_to?, via?)` and `undo_quest_move(campaign,
quest, thread?)` (`20261113010129`, both `SECURITY DEFINER`, DM-gated first). Kinds
are `route` (the party took an edge; the target's arrival rules and the edge's own
rules fire, and a choice route closes its sibling choices), `party_here` (the party
is at a beat; its arrival rules fire once per thread) and `failed` (arrival fires
first when the thread never arrived, then only the fail-outcome rules). They write
`assert` transitions, so a correction **appends as
recorded rather than as played** and re-running one is not a second playthrough.
`place_party` puts the thread's cursor at the beat (creating a `running` thread's
state), `dispatch_loot_ids` runs `dispatch_loot` for undispatched loot on the
target, and `move_party_to` sets `campaigns.current_location_id`, which is why
unticking **Party here** on a route passes no place. `undo_quest_move` takes the
newest move on `p_thread_id`, or on any thread of the quest when none is given
(the toolbar's Undo): a marked move is every transition sharing its `move_id`,
whose consequence events are reversed through
`private.undo_quest_transition_consequences` (extracted from the `previous`
branch of `transition_quest_runtime`, which now calls it too) before the rows are
deleted; a played move is stepped back exactly as `previous` does. It replaces
Previous and every Clear.

**Failed is a transition outcome.** `quest_beat_transitions.outcome` is null or
`'failed'`, `quest_consequences.on_beat_outcome` is `'arrived'` (the default) or
`'failed'` (and a `'failed'` rule must name a beat: "if it goes wrong" on a
beat's Payoffs fold), and `apply_quest_consequences` gained a trailing
`p_beat_outcome`. The outcome joins `quest_consequences_beat_rule_uniq`, because
"on arrival, complete X" and "on failure, complete X" on one beat are different
rules. A failed beat is reversible like any move, through Undo.

**Visibility is written by the move**, not by a click: see "What players know" above. A marked move records what it revealed and any share it made, and Undo takes both back.

### The Advance dialog (frame `05 Advance`)

`QuestAdvanceDialog.vue` — "one dialog carries the whole model: the route
taken, the routes that also open, and which payoffs go out now." One submit
plans the whole transaction (`planAdvance`, `src/lib/quests/advance.ts`)
before sending it as a single `transition_quest_runtime` call (or
`improvise_quest_runtime`, for the open-ended option):

1. **The route taken** — a radio over every `choice` route out of the current
   beat, or "Something else happened" (names an improvised beat in this
   thread; a required title, everything else — kind, reason, DM lead, reveal
   text, push-return, keep-edge — behind an "Add details" toggle, copied
   inline from the deleted `QuestRunImprovPanel.vue`).
2. **Also opens** — every `parallel` route off the beat, ticked by default:
   each spawns its own thread in the same transaction, labelled by the edge's
   `label`. Unticking prepares the layer without opening it yet. Absent
   for the improvise option — an improvised beat has no authored parallel
   routes to spawn.
3. **Payoff from this route** — every `quest_consequences` row on the chosen
   route/target, ticked to fire with the transition, unticked to **hold**
   (logs the event with `held_at` set — see `quest_consequence_events`
   above); every loot row on the target, ticked to dispatch to chat with the
   move, unticked to stay in Held payoff until dispatched later.

The footer previews the plan before submitting: which thread letters will
still be live after this transition (existing ones plus one per spawn), how
many consequences fire, how many loot rows stay held. A `40001` (version
conflict — another device moved this thread first) surfaces as "The session
moved on another device — reopen to advance," via
`isVersionConflictError`.

### Site handoff (frame `06 Site`, reshaped by epic #868 S12)

When a beat is staged at a site with rooms, `QuestSiteHandoff.vue`
takes the middle of it, as frame 06 draws it: rooms, the plan, then the room the
party is in, with the read-aloud folded above it; **Leave site** gives the
middle back. Until 2 Oct 2026 the handoff sat
in the left column with a 20rem rail still beside it, and switched to its
own three columns (20rem, the plan, 20rem) on the _viewport's_ `xl`. With the
app sidebar and the rail taking their share first, the plan's column came out
zero pixels wide at any ordinary laptop width: the map was mounted and
invisible, with its calibration chip hanging over the room list. So two rules:
the handoff gets the full width of its place, and its column count is a **container query**
on its own width (`@6xl`, 72rem, for the third column; below that Ways out and
Progress drop beneath the plan). The explore screen (`SiteExploreView`) follows the same rule inside
its own panels. Do not put a viewport breakpoint back on either grid. "Advance
beat" in the handoff's header opens the same Advance dialog the beat's
routes do, so nothing is unreachable while the site is open. "Leave site"
keeps the room cursor, and **Enter site** in the beat's wide part is the way
back in; until 2 Oct 2026 there was none,
and the handoff stayed gone until the beat itself changed. Moving the party is
`useMoveParty`, shared with the Atlas Run surface: see world-building.md for
why reachability never refuses a move. #850 built this as its own
room card and its own `LootPlacementList` mount; #868 replaced both with the
same room surface the Atlas Run action uses, per the maintainer's framing
for that epic: **a room is a zoomed-in beat**, so the beat's crawl and the
Atlas's crawl should look like the same crawl, not two components that can
drift.

- **The rooms list** is still `SiteRoomList.vue` (numbered rows,
  click-to-move, the unwritten/Fill affordance, a loot chip), now mounted with
  `run-captions` on — the same frame-08 reachability captions ("Reachable",
  "Not reachable from here", "Secret door — undiscovered", "Party here ·
  `<zone>` active"), derived with the same helpers the explore screen's room
  card uses, rather than the plain description snippet the handoff used to fall
  back to.
- **The floor plan** (`LocationMap`, run-mode) is unchanged in mechanism, and
  now sits above the room's own stack rather than beside a room-detail column.
- **The current room's stack is `SiteRunRoomStack.vue`** — read-aloud (the
  room's own description), prompt rows for traps, roll tables, encounters and
  undiscovered secret ways out, and the room's payoff via `LocationLootPanel`
  — replacing the handoff's own read-aloud/"Room cleared"/`LocationPlacements`
  composition outright.
- **Ways out of the current room is `SiteRunWaysOut.vue`** — Move / Unlock /
  Reveal per door, replacing nothing (this is genuinely new to the handoff);
  the two door facts land in the append-only state log exactly as they do from
  the Atlas surface, never on the authored `starts_locked`/`is_secret` flags.
  Reachability itself now consults those unlock facts too:
  `computeReachableRoomIds` takes the site's unlocked-door set as a third
  argument, so a door the party has since picked stays open on return without
  needing `starts_locked` touched.
- **Progress** stays `LocationStateControls` on the current room, now in its
  own small card rather than folded into the room article.

**A beat staged directly at a room (#868 S12) still runs the room's _parent_
site.** `QuestSiteHandoff` resolves `siteId` from the staged location the same
way every other #868 S12 reader does — itself if already site-tier, else
`parent_id` — because fetching this component's rooms, doors and map off the
room id directly (as if it were the site) would return zero of everything: a
room has no children of its own. The staged room, when there is one, becomes
`openingRoom` — what "Opens at" in `QuestBeatSitePanel` set — and the position
caption reads "not yet inside — opens at `<room>`" until the party actually
moves there; nothing here moves them on its own.

**A trigger zone can prompt this beat's own advance, and never fires it.**
`ZoneDetailsEditor.vue` (opened from a Zoning list row) lets a `trigger`-kind zone name a `beat_id` (#868 S12).
When the party's current room falls inside a trigger zone naming _this_ beat
— compared by id, not "any beat in the quest," since `advance` has no target
parameter and can only ever advance the beat already staged here — the
handoff shows "`<beat title>` is staged on this floor — advance?" above the
three-column body, with an Advance button that is the same emit the header's
own Advance button already fires, and a Dismiss that is per-room: walking off
the trigger room and back onto it shows the prompt again, since nothing about
the zone's configuration changed. This is presentation only — nothing about a
token's position ever triggers an advance by itself, the same "prompts, not
automation" rule the site runner holds elsewhere in #868.

**A room's Cleared fact satisfies an objective, since #869.** Frame 15 of the
site sheet: "an objective may watch for it, which is the honest version of the
DM ticking the box twice." It was left out of #868 because
`private.apply_quest_consequences` keys every firing on a beat transition:
`quest_consequence_events` dedupes on `(transition_id, consequence_id)` and
that id is the firing's provenance. A `location_state_events` row is not a
transition — there is no quest, thread or beat to attribute it to, and with
two open chains at one vault it would have to fire for both or pick one. That
was a rule-engine design (a new condition source with its own dedupe key), not
a site story — `20260906225258` rejected `on_location_arrival` for room loot
for the same reason — so it landed separately as #869: a fourth condition
family, `on_location_id`/`on_location_fact`, and a trigger on
`location_state_events` that mints its own `assert` transition per (state
event, quest). See "one rule engine" above for the mechanism and its
decisions, and `QuestRulesPanel.vue` for where a DM authors "when a place…".

**A second authoring surface, from the room itself (#878 S3).** #869 shipped
the mechanism but left it reachable only from `QuestRulesPanel.vue`, where the
DM re-finds the room in a campaign-wide combobox — the complaint that
opened #878: "I can't hang quest outcomes/beats etc. to these zones where needed."
`ZoningList.vue` (Zoning's one list of rooms and zones on a site's floor plan, in the
full-screen Edit map since #1125 retired Build) now carries a "Rules" toggle on every **bound room** row, opening
`SiteMapRoomRules.vue` — list the room's existing rules, add a new one: pick a
quest, pick which fact (`explored`/`cleared`/`looted`), pick the ledger verb,
pick the objective. Both components read `useQuestConsequencesByLocations`
(`useQuestFlow.ts`), a plural-lookup query batched over every space on the
site at once — the same idiom as `useNpcsByLocations` — rather than one query
per row; `useQuestConsequences` alone can't answer "what rules watch this
room" since it is keyed on `quest_id`, not `on_location_id`.

**Only a bound space (a room, or a nested site) can carry this rule — never a
zone, on purpose.** `quest_consequences.on_location_id` is a real FK to
`locations`, and the fact it watches is asserted per location
(`location_state_events`). A zone deliberately binds to no location —
`guard_location_map_region_space` raises if a zone-role region is given a
`space_location_id` ("a zone binds to nothing," migration `20260908215640`) —
so a zone has no identity for a rule to watch at all, not merely one this
surface declined to wire up. `ZoneDetailsEditor.vue`'s own quest hook (a
`trigger`-kind zone naming a `beat_id`, #868 S12) is a different mechanism
entirely — it prompts a beat's advance when the party's token enters the
zone, not a durable place-fact — and this story left it untouched.

**Ledger verbs only, not the full seven-action vocabulary.** `QuestRulesPanel.vue`
lets a location condition drive any of the three ledger verbs or three world
actions (calendar events, NPC shifts/favours, quest unlocks, knowledge,
milestones) alike. Reproducing every one of those forms in the room-scoped
editor too would duplicate roughly half that file's markup with no shared
component to route both through, and `QuestRulesPanel.vue` is a different
story's file. `SiteMapRoomRules.vue` therefore authors the three ledger verbs
only (`raise`/`complete`/`fail`), which is the case the complaint
actually named ("Cleared → complete objective X") — a DM who wants a world
action on a room-fact condition still has it, in the quest panel's Payoffs.
The room panel's existing-rules list still _displays_ any rule on that room
regardless of which surface authored it, via the shared
`describeQuestConsequenceAction` — a world-action rule created on
`QuestRulesPanel.vue` shows there too, just not addable from the room.

**One room surface, two callers.** `SiteRunWaysOut.vue` and `SiteRunRoomStack.vue`
(`src/components/locations/run/`) are shared between `QuestSiteHandoff` and the
explore screen's room card (`SiteExploreView`, `/locations/:id/explore`); the
handoff alone mounts `SiteRoomList.vue` (`src/components/locations/site/`), as
the explore screen's left column is the party panel. Before #868 only the room
list was shared (#850 story H); the room card and its ways-out were each
hand-rolled per caller. There is now exactly
one implementation of "what does the DM see when the party is in this room,"
so the beat's crawl and the Atlas's crawl can never quietly disagree again.
Pure derivations shared by both callers (which rooms are unwritten, a room's
list caption, the party's ordinal position, which rooms hold loot) live in
`src/lib/quests/siteHandoff.ts`; the room's own stack (`buildRoomStack`) lives
in `src/lib/locations/roomStack.ts` and is documented in world-building.md's
"The site runner".

Other threads the quest holds are still listed as "still open" with a
Switch button, unchanged from #850. Three exits, all emits the beat's wide part owns:
"Show map to players" (toggles `is_map_shared`), "Leave site" (dismisses the
handoff for this visit; nothing here writes `quest_runtime_state`), "Advance
beat" (opens `QuestAdvanceDialog` the normal way).

**The handoff's own gate no longer checks `isSiteType` on the staged location
alone.** `useBeatStagedSite` (`composables/quests/`), which the beat's
handoff gate and staged-site caption share, resolves the site first
(itself, or its parent when a room was staged directly) before asking whether
it has rooms — otherwise a beat staged at a room, the entire point of this
story, would fail the site check and never show the handoff at all.

### The quest log (frame `07 Log`)

The Kanban view of `/quests` (`QuestKanbanBoard.vue`, behind the list/kanban
toggle — the plain grid list is untouched by this epic).

- **No featured "In session" section.** Frame 07 drew a full-width card per
  quest in session above the groups; it was removed on 12 Nov 2026 because it
  only repeated the Active lane, whose cards already carry the thread spines
  and **Party is here** (the maintainer: "any quests in the active lane are
  active"). Its "Resume run" was a leftover of the pause removed in
  `20261030230228`. Whether a card reads as in session is `isQuestInSession`:
  a running thread **and** a lane that is not Completed or Failed. Threads
  never close on their own, so a quest the DM settles keeps its running
  thread; the lane wins, here and in `get_campaign_live_quests`
  (`20261113004130`), which feeds the session rail and the dashboard Quests
  widget.
- **Every card opens on a click anywhere.** The title's link stretches over
  the card (an `::after` at `inset-0`), and every control and chip sits above
  it with `relative z-10`. On a lane card the link is `draggable="false"`, so
  dragging the card still moves the quest. A lane card's prep-gap chip opens
  the story flow, where the gaps are drawn beat by beat.
- **Three groups**, replacing the old five-lane kanban's presentation without
  changing how a card is dropped onto one: **Active** (`active` — the
  "Rumoured" sub-group went with the lane in #874),
  **"Undiscovered — waiting to be unlocked"** (`undiscovered`), **Settled**
  (`completed`/`failed`).
- **`QuestBoardCard`** (every group) now draws **one spine row per live
  thread**, rather than a single
  undifferentiated segment bar — a quest can hold more than one cursor, and
  the card has to answer "where is this quest" for each. A quest with no live
  thread yet still shows a plain readiness spine (no thread to attribute it
  to). An undiscovered quest with no beats says so ("no beats yet"); one with
  a rule that unlocks it names the beat, or says "Held payoff — not yet
  fired" when the trigger is a condition with no single beat to name. A
  settled quest shows how its run actually ended ("Session 4 · ledger
  settled" or "one thread closed unfinished"), read from the `end` transition's
  own reason where the DM typed a session number, never a guessed date.
- **The header line** — "N active · N threads live across N quests · N prep
  gaps" — counts only quests in session, and is whole-campaign, not filtered by whatever search or facet is
  active; it is the table's overall state, not a count of the current view.

`src/lib/quests/board.ts#deriveQuestBoardSummaries` computes all of this
per-thread, keyed by `QuestBoardThreadSummary` (id, label, status, current
beat title, its own beat-segment reading) — every card reads `threadBadges()` (`lib/quests/threads.ts`) over that array for the
letter and tone, never choosing one locally.

### What went

Named once so nobody goes looking for them: `QuestBeatInspector.vue`,
`QuestBeatLootPanel.vue`, `QuestRunBeatEditor.vue`, `QuestRunControls.vue`,
`QuestRunImprovPanel.vue`, `QuestRunPath.vue`, `QuestRunSitePanel.vue`,
`QuestRunTally.vue`; and, with #1183, `QuestRunCockpit.vue`, `QuestBeatDetailView.vue`,
`QuestOverviewPanel.vue`, `QuestOverviewLifecycle.vue`, `QuestBackfillPanel.vue` (with
`lib/quests/backfill.ts`), `QuestConsistencyPanel.vue`, `QuestRunJumpPanel.vue` and
the rest of the cockpit's `QuestRun*` cards, the `assert_quest_runtime` and
`search_quest_runtime_jump_targets` RPCs. `QuestConsequencesPanel.vue` was renamed rather than
deleted — it is `QuestRulesPanel.vue` now, with its beat-scope branches
removed rather than kept dead.

---

## Player surfaces

| Route                         | Component                                |
| ----------------------------- | ---------------------------------------- |
| `/play/quests`                | redirect → `/play/journal?tab=quest-log` |
| `/play/journal?tab=quest-log` | `PlayerJournalQuestLogTab.vue`           |
| `/play/quests/:id`            | `views/player/PlayerQuestDetailView.vue`   |

The detail view reads the quest through `get_player_visible_quests`, which returns it only while one of its beats shows, then shows title and
status, giver (NPC lightbox) and primary location (link only if actually shared),
summary, **`PlayerQuestStoryThread`** ("Story so far"), objectives that are raised (any not `dormant`) with
a progress count, rewards, visible refs, and a `PlayerNotesWidget`. It used to
also show `quest.description` — a DM-authored field with no visibility gate of
its own — until #793 removed the column; the story thread is the player
projection now, and it is already visibility-gated per beat.

**`PlayerQuestStoryThread` reads by thread now (#850, frame `08 Player`):
"revealed beats only, grouped by thread so parallel actually reads as
parallel."** `get_player_visible_quest_beats` carries four new columns —
`thread_id`, `thread_label`, `is_current` (a live/waiting thread stands on
this beat right now), `payoff` (knowledge granted and loot dropped here,
`revealed` beats only) — and `groupPlayerBeatsByThread`
(`src/lib/quests/playerThreads.ts`) turns that flat, already-resolved list
into ordered columns purely on the client: it does not re-derive thread
identity or re-fold anything, since the RPC already did that in SQL.

- **A thread exists for players only once its first beat is revealed.** Until
  then it folds into Main — a layer opened in secret stays secret, and there
  is no "column 3" hinting at a thread the party has never heard from.
- **Columns**, Main first (or whichever thread's earliest beat comes soonest,
  for a malformed/pre-#850 cache with no Main row): the primary column's
  eyebrow is its bare label, every other column reads "Also following —
  `<label>`".
- **One ordered list per column, not two separate blocks.** A rumoured beat
  renders as "_Rumoured:_" followed by `rumor_text` through `RichTextViewer`
  (a rich-text doc, Bright half only); a revealed one renders
  `reveal_text` the same way — both in the same `story_order` sequence, which
  replaces this doc's older description of a dashed Rumors block sitting
  above a separate Confirmed-journey timeline. `story_order`, not reveal
  time, is still the ordering rule (see the "do not fix" note below).
- **Payoff chips** sit under a beat that carries any: a knowledge chip per
  `grant_knowledge` event fired from a transition into that beat, and a loot
  chip per dispatched `loot_placements` row on it — claimable loot links to
  `/play/chat`, where the actual claim button lives; **held** loot (not yet
  dispatched) never appears here, since that is DM prep, not yet part of the
  party's story.
- **"happening now"** marks the one beat in a column a live or waiting thread
  currently stands on (`is_current`).

Containment is in two places, and the split matters:

- **Server** (`get_player_visible_quest_beats`): only `rumored` and `revealed`
  beats, exposing `player_text` with **no DM-title fallback**. It runs the
  doc through `private.withhold_secret_blocks`, so secret blocks and Deep
  lens halves never leave the server (the Bright half is unwrapped). Beat
  secrets are listed by `list_campaign_secrets` under entity type `quest`.
- **Client** (`PlayerQuestStoryThread.vue`): a revealed beat with no words in
  `player_text` (`hasBeatText`: an emptied editor's blank doc counts as empty) is filtered out, so an un-written reveal renders nothing rather
  than an empty entry. The RPC still returns that row — the drop is presentation,
  not a security boundary, and the boundary above is what stops the DM's title
  leaking.

**Threads and cursors stay DM-only tables** (`quest_threads`,
`quest_runtime_state`, `quest_beat_transitions` each carry a single
`private.is_campaign_dm()` policy) — this projection is the one door a
player-facing client has to any of it, the same door beat visibility already
goes through.

The runtime cursor is invisible to players — `quest_runtime_state` has a single
`private.is_campaign_dm()` policy.

There is no quest preview for the DM (#1194): what players know is the three
circles on each node, and the player projection itself is read in the player
portal.

---

## The runtime

DM-gated `SECURITY DEFINER` with `set search_path = public, private`, **except
`create_quest_beat_with_route`**, which is `SECURITY INVOKER` and leans on the
caller's own RLS (it still revokes from `public`/`anon` and grants only to
`authenticated`):

**Every runtime RPC is thread-scoped since #850** — the lock, the version and
the cursor all belong to a thread, named by `p_thread_id` on every call.
There is no thread-less read path left anywhere in this list.

`transition_quest_runtime(campaign, quest, thread, command, expected_version,
target_beat_id?, edge_id?, reason?, push_return?, provenance?,
spawn_edge_ids?, hold_consequence_ids?, dispatch_loot_ids?)` — commands
`start`, `advance`, `previous`, `jump`, `return`, `improv`,
`end`, same as before #850, now against one named thread. `advance` walks a
`choice` route on that thread; `p_spawn_edge_ids` walks each named `parallel`
route by **spawning a thread** in the same transaction — its own cursor,
`enter` transition and arrival rules — while the calling thread's cursor does
not move. Arriving at a `converge_mode: 'all'` beat parks the thread
(`private.settle_thread_arrival`, via `compute_arrival_status`) for as long as
`private.quest_join_blocked` is true, i.e. while any _other_ live thread of the
quest (one that can still move) could reach the beat
(`private.quest_beat_reaches`: a recursive walk of every route kind, gates
ignored because a closed gate can open, archived beats not walked). Threads
already parked at this join are the ones being waited _for_, and a thread
parked at a _different_ join does not block: it cannot move until that join
releases, so counting it let two joins that reach each other (a loop) wait on
each other forever. Once nothing can
still reach it, `private.settle_converge_joins` releases the join: the earliest
arrival (by `seq`, never `created_at` — two threads can write their arrival
transition inside the same transaction and tie on timestamp) survives as the
running cursor, every other waiting thread there is folded into it
(`merged`), and the beat's arrival rules fire exactly once, on the
survivor's _original_ arrival transition. A parked thread's own route rules
still fire immediately on walking — the route's rules are the route's, only
the beat's arrival rules wait for the merge. `p_hold_consequence_ids` logs a
rule with `held_at` set instead of performing it; `p_dispatch_loot_ids`
dispatches loot on the target as part of the same move.

**Joins re-settle after every runtime move (#1011).** `settle_converge_joins`
runs at the end of `transition_quest_runtime` (every command, so an advance,
jump, end or return alike), after a thread arrives (`settle_thread_arrival`),
from `close_quest_thread` (including a thread that never had a cursor, which
`end` does not reach), and repeats until a pass merges
nothing, since ending a merged thread can release another join. A join with a
single waiting thread "merges" into that thread alone; that is how a join is
released when the thread it waited on ends elsewhere. Before #1011 the only
trigger was another thread _arriving_, so closing the straggler left its
siblings parked forever. The DM closing a thread is therefore a join-releasing
act, and needs nothing extra.

`open_quest_thread(campaign, quest, beat, label, reason?)` /
`close_quest_thread(campaign, quest, thread, reason?)` — the thread bar's
manual open/close. Opening writes a fresh thread and cursor with no parent
edge and runs the beat's arrival rules exactly like any other arrival;
closing delegates to the `end` command when the thread has a live cursor
(which also stamps `quest_threads`), and refuses a thread that has already
merged.

`get_quest_runtime_context(campaign, quest, thread)` — one thread's state,
current beat, previous, outgoing edges (each carrying `route_kind`,
`label`, `note`, `converge_mode`, `site`, `gate`, `effects`, `payoff`, `loot`),
return target, the most recent **100** transitions (re-read whenever the runtime doorbell rings),
plus — since #850 — `thread` (this thread's own summary), `threads` (every
sibling thread of the quest, each with its own current beat and status), and
`held` (the quest's held-but-not-fired payoff events).

Every outgoing entry's `gate` is now `{mode, is_open, conditions[]}` (see
`quest_beat_edge_gates`), and `held` excludes nothing new but is the only
source for the Held payoff panel.

`get_campaign_live_quests` — one row **per open thread**, running first, each
carrying `thread_id`/`thread_label`/`thread_status` and a `sibling_count` (how
many threads that thread's quest currently has open).

`tick_quest_clock(clock, step?, reason?)` (#1011, DM-gated, `authenticated`
only: ticks a clock from the quest; see `quest_clocks`).

`improvise_quest_runtime`, `mark_quest_move` and `undo_quest_move` (see
**Marking what happened**; **Put the party here** is how the DM goes to any beat
the flow has not reached, so there is no jump search), `archive_quest_beat(beat_id,
p_replacements)` — `p_replacements` is `[{thread_id, beat_id | null}]`: every
thread whose cursor stands on the beat being archived must be named (a null
`beat_id` ends that thread instead of moving it), or the call raises `23514`
naming the thread. This replaced a single `p_expected_runtime_version` scalar,
which cannot describe "every thread currently on this beat" once a beat can
hold more than one — the `for update` read inside the function's own loop is
the concurrency guard now, catching a thread that arrived after the caller
loaded the page.

`create_quest_beat_with_route`, `dispatch_loot`, `get_loot_placements`
(renamed from `dispatch_quest_beat_loot` / `get_quest_beat_loot` by #830 when
rooms gained the same verb — see `loot_placements` above),
`get_player_visible_quest_beats` (thread-aware since #850 — see **Player
surfaces** above), `get_player_visible_quests`,
`assert_quest_objective_status` (#794 — the DM asserting a status with no
cursor movement), `perform_quest_consequence` (#794 —
performs one already-logged event: a due delayed world action on a date the
client computed, **or**, since #850, a held event fired from the log,
including the three new verbs and a held ledger verb; see "one rule engine"
above) and `get_player_visible_site_state` (#798 — the inside of a site as
the party knows it; see below).

**Two of the player projections changed in #798.** `get_player_visible_quest_beats` now also
returns `staged_at_location_id`, populated **only for revealed beats** — a
rumored beat's staging would pin a scene on the player's map before they have
had it. Players have no other route to that column: `quest_beats` carries one
policy, `quest_beats_dm_all`, and it is DM-only. That projection also shed a
dead `location_set` attachment arm that #797 left behind when it deleted the
type — the CHECK, the validator, the rows and the client all lost it, and this
one call site did not, which is precisely the half-deletion this epic exists to
stop.

`get_player_visible_site_state(site_id, play_as_member_id)` returns one row
per traced region whose space the party has **explored**, with the region's
`cells` and the `cleared`/`looted` facts they established. Unexplored rooms are
absent from the payload rather than flagged in it — filtering on the client would
leave them in the network tab. It checks **both ends** of a region
(`space.campaign_id = site.campaign_id`), because nothing in the schema
guarantees a region's space and site share a campaign; without that predicate a
DM running two tables could show one campaign's rooms to another's players, which
was demonstrated with a working exploit during the #798 audit. See #827 for the
write-side root cause, still open.

Semantics not to re-litigate (from #755):

- **Back is undo, truncation included.** Navigating forward from a rewound
  position drops the abandoned entries. `quest_beat_transitions` stays the
  authoritative log — do **not** rebuild the back path from it, which would make it
  un-rewindable.
- **A command names exactly one thread of one chain.** Reaching another quest
  is navigation to its own Run URL, not a runtime write.
- **Ending a session leaves threads alone.** `end_campaign_quest_session` was
  dropped (`20261030230228`), along with the `paused` status and the `pause` and
  `resume` commands: a thread holding a cursor is `running` (or `waiting`), and
  stays so across sessions. `mark_quest_move` creates a `running` thread when it places the party.
- **Nesting is a sort hint.** A parent's cursor never aggregates its children's.

`promote_quest_on_cursor_arrival` ratchets `quests.status` `undiscovered →
active` on arrival, never demotes, never touches `completed`/`failed`.

---

## AI quest generator

The `quest_hooks` card in the Familiar (#1270: the Quest Generator panel is
deleted), run by `questHooksAskAdapter.ts` over `src/ai/useQuestGeneration.ts`,
edge function `generate-quest`. The list's "Generate" opens the card with the
**Theme** (optional, 500 characters), the **Quest giver** and the **Location**
(record pickers) and a read-only line that says the party level the hooks are
written for. The five hooks come back in the pane as the preview, each with its
player log, objectives, story beats and route, and each has its own **Create
quest** (built once, then "Created" with a "View quest" link; the old panel's
"Build flow" is the same page since the quest became one screen, #1183). **Done**
ends the card with a result naming the quests built. Gated on the campaign's AI choice and on credits, not plan-gated — it runs on
any plan (24 Sep 2026 policy). Produces **exactly 5** hooks — the system prompt says
so, and the prompt row is the server's.

Picking one creates the quest, **its story spine**, its objectives and `quest_refs`
for every resolved NPC/location.

### The spine, and its two producers

Until #822 a hook was a paragraph of narration plus a flat checklist. The prompt
had asked for a five-string `objectives` list described as a story arc, which is
a five-beat spine mislabeled — the model had been writing one on every call since
May and the schema had been throwing it away. `20260906175050_rewrite_quest_generator_prompt.sql`
rewrote it to ask for what the schema can actually hold: `beats`, `routes` between
them by key, and `objectives` carrying `raised_by`.

**`raised_by` is the point of it.** An objective named by the opening beat lands
`pending`; one named only by a later beat lands `dormant`, because the party has
not been sent down that branch yet. An unwired objective lands `pending`
conservatively, so a hole in the model's output never hides a goal from the DM.

The planning is pure and lives in `src/lib/quests/spine.ts` — it treats the
response as untrusted and _degrades_ rather than throwing: blank keys, dangling
routes, duplicate pairs and unknown kinds are dropped. **Nothing is ever
manufactured.** A response with no usable spine creates no beat at all; a
fabricated "Opening beat" would let the generation-one shape survive its own
deletion, which is the whole of what epic #780 undid.

The writing lives in `src/lib/quests/spineWrite.ts` (#829), which takes its four
mutations as injected deps because there are now **two producers**:

| Producer                                             | Gets its mutations from | Fills `read_aloud`?                         |
| ---------------------------------------------------- | ----------------------- | ------------------------------------------- |
| `useCreateQuestFromHook` (this generator)            | TanStack mutations      | No — invented prose has no boxed text       |
| `DocumentImportWizard` (#829, pasted adventure page) | plain Supabase inserts  | Yes — a published page marks its boxed text |

The quest designer (#873) is a third prompt but not a third row: its tree is the
generator's `QuestHookResult`, written through `useCreateQuestFromHook`.

**Every producer writes `rumor_text` and `reveal_text`, on every beat.** Those
two columns are all a player is shown of a beat, and `playerThreads.ts` drops a
revealed beat that has no reveal copy, so a spine without them is a quest the DM
cannot share until both lines have been typed into every beat by hand. That is
what a pasted page produced until 2 Oct 2026: no prompt asked for either field
and `writeQuestSpine` set both to null. `20261002211019` teaches all three
prompts (`document_import`, `quest`, `quest_designer`) in one migration, the
importer's wire schema makes both plain strings rather than nullable (the AI wire
stays plain text; `writeQuestSpine` converts both to Tiptap JSON), and
`spinePromptCoverage.test.ts` fails if a later prompt rewrite drops them.

Two things about that copy are deliberate. It carries **no DM-only
information**, the same rule the quest `summary` follows. And the beats still
land **`hidden`**: writing what the players would see is not showing it to them,
which stays the DM's call per beat. A response that leaves the copy out lands
`null` and the beat's prep gaps name it; nothing is invented client-side to fill
it.

Three behaviours in there look arbitrary and are not: beats are created
**sequentially rather than `Promise.all`** (`canvas_x` reads left-to-right in story
order, and a mid-sequence failure must leave the earlier beats behind instead of
losing all of them to fail-fast); the beat/route block is **best-effort** inside a
`try/catch` (a partly wired spine must not undo a quest that already landed); and
routes and consequences are filtered to keys that actually landed.

Retrieval grounding (#600) is documented in
[world-building.md](world-building.md#retrieval-grounding-for-ai-generators-600) — that section is
the canonical home for the campaign-entity retrieval specifics and should stay
there.

---

## Do not "fix" these

- **`quest_beats.kind` is open text, deliberately.** It is a presentation hint and
  explicitly does not constrain attachments. Do not narrow it to an enum.
- **The player thread orders by `story_order`, not by reveal time.** Narrative
  order is the intent; the rationale is in the component.
- **Quests have no save-triggered navigation at all.** Metadata and beat fields
  autosave in place on a debounce; only **delete** navigates, to `/quests`
  (`QuestMoreMenu.vue`). Do not add a post-mutation redirect to an
  autosaving field — there is no save event to hang it on.
- **`open=party` may choose what is shown but must never start a session.**
  Writing `ui.dmMode` as a side effect of a link was a defect, fixed in #758
  (the query was `?mode=run` then, and `?view=run` after it). Opening the
  party's beat only reads.
- **The cursor is per thread — never add a thread-less read path.**
  `quest_runtime_state`'s PK is `(campaign_id, quest_id, thread_id)`; there is
  no "default thread" special case anywhere in the RPCs, and a new surface
  that reads or writes runtime state without naming a thread is reading the
  wrong shape, not filling a gap.
- **`apply_quest_consequences`'s `p_hold` array is how a rule gets held, not a
  second code path.** A held rule runs through the same condition-matching
  loop as every other rule; it just logs the event with `held_at` set and
  returns before performing it, and before seeding the cascade with an
  objective that never actually moved. Do not special-case "held" outside
  this function.
- **The `seq` tiebreak on `quest_beat_transitions` is not decorative.** Two
  threads can write their own arrival transition inside the same wall-clock
  transaction, so `created_at` can tie between them; `seq`
  (`generated always as identity`) is the one column that says which arrival
  actually happened first, and a converge-all merge depends on it being right.
  Anything that orders arrivals by `created_at` instead will occasionally pick
  the wrong survivor.
- **Settled is final for rules; do not make `complete` / `fail` "just set the
  status".** A rule that fires twice, or two rules that both complete the same
  objective, would otherwise re-seed the cascade each time and run every rule
  watching that objective again (a broadcast sent twice, a favour owed twice).
  Guarding the verbs (`dormant`/`pending` only) and seeding the cascade only
  from an objective that actually moved is what makes rule chains idempotent.
  The DM's own `assert_quest_objective_status` and `previous` stay unguarded on
  purpose: they are the hand overriding the engine, and the only way to correct
  a mistake.
- **`converge_mode = 'all'` waits for open threads that can reach the beat, not
  for every authored incoming route.** The earlier reading made an alternative
  ending ("the party wins" or "the party flees", then the same finale) strand
  the finale forever, because one of its incoming routes could never be walked,
  and forced a funnel beat in front of every shared ending. The question the
  join asks is "could anyone still arrive?", answered by reachability over
  routes (gates ignored, since a closed gate can open) and over open threads
  only; an unspawned parallel route is not a thread, so it never counts. If you
  find a join that never releases, look at whether an open thread can still
  reach it, not at the edge list.
- **A thread closing re-settles the joins.** Do not move that check back into
  "on arrival"; the straggler a join waits for is exactly the one that never
  arrives.
- **The server never closes a quest.** When the ledger settles the DM is
  _asked_ (`QuestSettledPrompt`); no trigger writes `quests.status`. A quest
  can be settled with objectives still open, and a ledger can settle before
  the story is over. Do not add the automatic version.
- **Clocks do not tick on a calendar, and deadlines are not clocks.** They are
  two features because they answer different questions: the database can
  compare two dates but not count days across a custom calendar, so a calendar
  deadline is an objective's due date (compared as a tuple); a clock is
  event-driven and moves only by the DM or a rule. Do not make a clock "advance
  per in-world day".
- **A deadline fires only on a forward date move, and only for pending
  objectives of active quests.** Winding the calendar back un-fails nothing, so
  a mis-clicked date costs a manual fix rather than a silent reversal that
  could re-fire rules.
- **A held payoff with a delay still waits for Fire.** `private.fire_due_consequences`
  filters `held_at is null` deliberately; a delay on a held row is authored
  intent for when it would have fired, not permission to perform it.
- **A restored clock starts empty.** `filled` is engine state with no client
  grant, so a backup restore sends only the authored columns. Do not give the
  client a grant on it to make the restore exact.
- **The Payoff panel is one list over two tables, on purpose.** `QuestPayoffPanel.vue`
  merges `quest_consequences` and `loot_placements` at the surface because
  that is one question at the table ("what does this beat give"), but the
  tables stay separate — see "Threads, parallel routes and payoff" in the
  model and the `loot_placements` section in the data model above for the
  three axes that make the split real. Do not fold them into one table
  because the surface reads as one list.

---

## A departure that needs a decision again

`QuestFlowStarter` sends a newly created quest to `/quests/:id` —
the new record's own detail page, and it is not alone: the quest hooks'
Create in the Familiar offers "Open quest" to it and `QuestPasteImportPanel`
navigates there once. A fourth,
`QuestGraphDesigner`'s beat command, targets a _beat_ rather than the quest, so
it is a different route and not part of this question. The post-mutation
navigation rule says create should go to the list and explicitly forbids the
detail page; the carve-out that lets NPCs and monsters target their own id is
earned by _route nesting_, and [#844](https://github.com/irongollem/grimoire/issues/844)
nested `/quests/:id` to earn it the same way.

**That nesting is gone (8 Sep 2026) — the quest is a full page, never a
modal — so the carve-out no longer applies and the four call sites are a plain
departure again.** They are kept as they stand, deliberately: a quest is born
with no beats, and the one thing a DM does next is write the opening beat,
which lives on the quest's own page; sending them to the log would make a
freshly hooked quest as hard to get back into as filing a new NPC. Sanction it
in `CLAUDE.md` or send them to the list — but do not re-nest the route to
launder it.

## Design source

The DM surfaces described above implement **`quests/Quest Manager Redesign.html`**,
in the Grimoire project on Claude Design, read through the design-sync tool —
frames `01 Delta` · `02 Story flow` · `03 Inspector` · `04 Run` · `05 Advance`
· `06 Site` · `07 Log` · `08 Player`. That file is the surface spec for the DM
and player surfaces sections above: it is an _incremental_ redesign of what
epic #780 shipped (keep beats, routes, gates, the one consequence mechanism,
loot placements, the site surface) that names the three things the shipped
model still could not say — a quest can only hold one cursor, a route cannot
say "and also," a payoff is split across two panels — and redraws the six
surfaces around them. [EPIC #850](https://github.com/irongollem/grimoire/issues/850)
implemented it; read that epic for the story-by-story breakdown and the wave
gates it shipped under.

**The site-crawl integration is a second, independent design.**
`QuestBeatSitePanel`'s "Opens at"/readiness sheet and `QuestSiteHandoff`'s
adoption of `SiteRunWaysOut`/`SiteRunRoomStack` are not frames of the Quest
Manager Redesign — they implement **`atlas/Sites & Cartographer.html`**
(epic [#868](https://github.com/irongollem/grimoire/issues/868), story S12),
the design that owns the Atlas/site-runner surfaces documented in
world-building.md. The two designs meet at exactly one seam,
`quest_beats.staged_at_location_id`, which #868 widened to accept a room as
well as a site — no schema change, since the column already took any
location.

**It supersedes the surface half of an earlier, fourteen-board canvas** (the
"Quest System Redesign" canvas cited from `CLAUDE.md`) — that canvas's _model_
page (beats are events, objectives are state) is unchanged and still the
opening section of this doc; only its surface boards are superseded, by the
file above. Do not treat the fourteen-board canvas as the current surface
spec for anything DM- or player-facing; treat it as where the model
originated, and the Quest Manager Redesign as where the surfaces that render
it are defined now.

**[EPIC #780](https://github.com/irongollem/grimoire/issues/780)** is the
epic that collapsed two generations into the model at the top of this doc and
made the dungeon a place in the Atlas — the schema and engine #850 builds on.
Its own deletion manifest and phase history (0 the cockpit containment bug and
this doc; 1 the dungeon standalone; 2 the ledger; 3 the join) are historical
record now rather than open work, but the rule it shipped under still applies
to every change in this file: **every change is measured by what it
removes.** A step that cannot delete its predecessor yet is not ready to be
built — not a reason to build it beside.

## DM Manual

`src/manual/worldbuilding-quests.md` (the quest log and the quest panel: objectives and due dates, clocks, quest-wide rules), `quests-story-flow.md` (the flow, routes, gates, converge, payoff, marking what happened) and `quests-running.md` (the opened beat, Advance, clocks, the settled prompt, held payoff).

## Design record: the quest model

_These records were the numbered design list in `CLAUDE.md` ("The Design Is The Spec"). The numbers are kept because the records cite each other. `CLAUDE.md` keeps the one-line table that points here._

**Design 1.** **The model** is the 14-board canvas — <https://claude.ai/code/artifact/30dd83c5-1688-4848-b168-86e9af9ae34e> — boards `Main` `Today` `Site` `SiteEditor` `Graph` `Runner` `Prep` `Player` `Plan` `Cutover` `Gaps` `DirectionA/B/C`. Its `Main` board still holds: beats are events, objectives are state, a beat raises / achieves / fails / reveals; the dungeon is a place in the Atlas. Its _surface_ boards were superseded by the second design. (Content lives in the `appifact-doc` state block, not the DOM: after `Artifact action:"read"`, `json.loads(re.search(r'<script[^>]_id="appifact-doc"[^>]_>(.*?)</script>', html, re.S).group(1))["content"]["files"]`.)

## Design record: the quest surfaces

**Design 2.** **The surfaces** are **`quests/Quest Manager Redesign.html`** in the Grimoire project on Claude Design (with `qm-redesign.css`, `qm-icons.js`), read through the design-sync tool (`DesignSync get_file`, project `9f4667da-cdb6-42c7-87c7-b571f4f51d6a`). Eight frames: `01 Delta` `02 Story flow` `03 Inspector` `04 Run` `05 Advance` `06 Site` `07 Log` `08 Player`. Its first frame names what the model could not say — a quest holding several cursors (threads), a route that says "and also" (parallel), payoffs in one list — and the rest draw every DM and player surface around that. Epic #850 implemented it in full on 8 Sep 2026; its body is the plan and the decisions.

## Sanctioned exceptions

- **Starting a quest from a secret or a force opens it** (`useStartQuestFrom`): recorded with the Canon, in [canon.md](canon.md#sanctioned-exceptions). Creating a quest from the Quests list still lands on the list.
