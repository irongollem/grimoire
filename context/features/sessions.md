# The Campaign Session

The stretch of real time in which a DM is running the game for players who are present. It starts, it runs, it ends.

Design rationale — including why it is a row rather than a preference, and the two boundaries it closes — lives in [`docs/session-mode.md`](../../docs/session-mode.md). Issue: [#758](https://github.com/irongollem/grimoire/issues/758).

## Not to be confused with

Three things in this app are called some variant of "session" or "play". They are unrelated:

| This | Is |
| --- | --- |
| `campaign_sessions` | One record per evening at the table, from planned to played (#1437 t8). A planned evening carries plan columns; the one that is open (started, not ended) is the live session. |
| `session_cadences` | Scheduling's rule: the regular rhythm. Regular evenings are computed from it, never stored. |
| `userMode: "player"` / `/play/*` | The DM/Player lens and the player portal. |
| `SessionWidget` on the dashboard | In-world **game day and location**, which advance whether or not the table is sitting. Not the **Sessions** widget, which reads the log. |

Say **session** for the first. Do not say "play mode" — `/play` belongs to the players.

## State

`campaign_sessions` (migration `20261006072708`, #985) is a **log**: one row per evening, not one row per campaign. Columns: `number` (nullable integer), `title`, `played_on` (a date, for a session never run through Start), `started_at`, `ended_at`, the plan columns below, and the usual ids and timestamps. It replaced `campaign_session_state` (`20260822234841`), which was one row that every Start overwrote: it knew whether a game was running and nothing about the ones before, so `encounter_state.session_id` named the same row for every combat ever run.

- **The plan columns** (`20261214094436`, #1437 t8): `scheduled_on`, `scheduled_time`, `duration_minutes`, `schedule_status` (`proposed` | `confirmed` | `regular` | null), `replaces_date`, `min_attendance`, `schedule_note`. A row is *planned* while `schedule_status` is set and it has neither `started_at` nor `played_on`; *upcoming* when `scheduled_on` is today or later, *missed* when earlier; *held* (an evening that happened) once `started_at` or `played_on` is set. `src/lib/sessions/sessionSchedule.ts` (`isPlanned`, `isHeld`, `isMissed`) is the one definition, and every reader of "the sessions that were played" (the log, People, the journal, the note pickers) wants held rows only. See the design record below.
- **The number is a label, never a key.** The DM gives it; nothing advances it, and nothing is unique on it, sorts on it alone or joins on it. Two sessions called "2" are legal (a test start, a one-shot, a typo), and so are sessions with no number at all. Sort by `sessionWhen()` (`started_at`, else `played_on`, else `created_at`), never by number.
- **Open means running.** A session is open while `started_at` is set and `ended_at` is not. A partial unique index (`campaign_sessions_one_open`) allows one open row per campaign. A `check` keeps `ended_at` from preceding `started_at`.
- **RLS** is DM-only on all four verbs, through `private.is_campaign_dm(campaign_id)`. Players never read the table (it carries `user_id`).
- **`start_campaign_session(p_campaign_id, p_session_id, p_number, p_title, p_cadence_date)`** opens a session and returns it. Called while one is already open it returns that one untouched, so a DM who reopens the app keeps their clock. `p_session_id` starts that planned row itself (sets `started_at`, the number and title given, a `proposed` plan becomes `confirmed`; it refuses a row already started or played, or one in another campaign). `p_cadence_date` inserts a new started row recorded as that regular evening (status `regular`). With neither it inserts a fresh session; both together raise. There is no link to keep any more: the plan and the played evening are one row. Since `20261006072853` it also attaches the moments shared during prep (see "What the party learned").
- **`merge_campaign_sessions(p_keep, p_absorb)`** (`20261006151947`) folds one row into another: every link moves to `p_keep`, which takes the number, title, `played_on` and run it lacked (two runs span the earlier start to the later end), and `p_absorb` is deleted. `SECURITY DEFINER` so every link moves or none does (an invoker version would strand a row RLS hid, then unlink it on delete); it authorizes on the campaign both rows belong to and refuses a running session. `merge_campaign_sessions.test.sql` holds the list of links it moves equal to the foreign keys into the table, so a new link fails until the merge moves it. The usual cause is the session-log migration: an evening both run through Start and written up as a numbered note became two rows. `useMergeCampaignSessions()` calls it; the log keeps the row that was run.
- **`resume_campaign_session(p_session_id)`** (`20261014064329`, #1058) reopens an ended session instead of inserting a second one: it clears `ended_at` and leaves `started_at` alone, so a session's length is first start to last end (the span a merge gives two runs; the break is not recorded). It refuses a non-DM, a session never run (`started_at` null), any session but the campaign's most recent run, and any call while another session is open; on the session already open it returns it, like start. `SECURITY INVOKER` like start and end, since the DM-only policies authorize every write, so it is not in the definer registry. It files what was shared during the break (reveals left unsessioned because nothing was open) under the session it continues, through `private.file_unsessioned_moments`, the sweep start uses for prep. Refusal and behaviour tests are in `campaign_sessions.test.sql`.
- **`end_campaign_session(p_campaign_id)`** closes the open row and returns void; nothing else (`20261030230228`). A running encounter stays `is_running` until the DM presses End combat, and quest threads are untouched. `end_campaign_quest_session` was dropped.
- **Players** read two projections, both `SECURITY DEFINER`, gated on `private.is_campaign_member`, never returning `user_id`: `get_player_session_state(uuid)` (the open session: `is_running`, `started_at`, `session_id`, `number`, `title`; no rows once it ends) and `get_player_sessions(uuid)` (`id`, `number`, `title`, `played_on`, `started_at`, `ended_at` and the seven plan columns, for every session, planned ones included: the labels People and the journal print, and the plans the Hearth and Settings → Sessions read; players never read `campaign_sessions` itself). A third, `get_player_recap_note_ids`, names which of a player's notes are recaps (see "The recap"). All are in `supabase/tests/definer_refusal_registry.test.sql`.
- **Links to a session**: `notes.session_id` (the note was written during that session; any number of notes may carry it, and the session's own note is named by `campaign_sessions.recap_note_id`, see "The recap" below; `notes.session_num` is gone, so a note's number is its session's), `encounter_state.session_id` (now a real foreign key into the log), `npc_memories.session_id` (what an NPC and the party told each other, #1019, filed by the DM rather than swept in at Start; see npcs.md), `character_caretakers.session_id` (a character handed to another member for the session, #1059: start and continue file the hand-overs granted between sessions, and ending the session ends them; see party-characters.md, "Look after my character") and the learned-moment tables below. Every foreign key is `on delete set null`: deleting a session leaves its notes and moments in place, unlinked (a planned session's RSVPs and invite tokens go with it: `session_availability.session_id` and `session_rsvp_invites.session_id` cascade). The one exception is a hand-over, which is deleted with its session: unlinked, it would read as granted between sessions and come back into force. `zz_same_campaign_refs` keeps each link inside one campaign.
- **Live sync**, the campaign doorbell. Every write rings `campaign_sessions` (`campaign_sessions_signal_insert|update|delete`). On a DM's client `useCampaignLiveSync` re-reads the live session (`refetchCampaignSession()`) and invalidates the `campaign-sessions` log query; `SIGNAL_KEYS` maps the same signal to `player-session-state`, `player-sessions` and `player-recap-note-ids`, so a player's live indicator, labels and Chronicle refresh. It is in `live_sync_registry.test.sql`.
- **Demo copy**: `campaign_sessions` is a copied table (tier 1), so a template's session notes keep their numbers and links. Planned rows are left out of the copy (`private.copy_demo_template`): they are scheduling with real dates, and a copied demo would show a stranger's upcoming evenings. Nothing a session references is left uncopied; `reveals` is play state and is not copied.
- **Backup and export** carry the log. A backup restores sessions before notes and remaps both links, then sets `recap_note_id` once the notes exist (a file from before the column gets the earliest note of each session, as the migration did); an older backup's `session_num` becomes sessions the way the migration did. Markdown export writes `session` and `session_title` for a note written during a session.

- **Composable**: `useCampaignSession()` in `src/composables/campaign/` is a module-level singleton owning the first read and the commands (`start(options)`, `end()`). It has **no channel of its own**: the table rides the campaign doorbell in `useCampaignLiveSync`, which calls `refetchCampaignSession()` on each `campaign_sessions` ring and on reconnect. It is handled by hand rather than only through `SIGNAL_KEYS` because it feeds a store ref, not a list query, the same shape as the `campaigns` re-read beside it.
- **Store mirror**: `useAppUiStore().sessionRunning`, written only by the composable. `dmMode` is a **read-only computed** over it, so the five consumers below keep the cheap synchronous read they always had while the only way to change it is starting or ending a session.
- **The log's reads** are in `src/composables/sessions/`: `useCampaignSessions()` (the DM's log, newest first; takes an `enabled` getter so the Start dialog, mounted app-wide, reads it only while open) with its update, create-past and delete mutations, and `usePlayerSessions()` (the player labels).
- **Helpers**: `formatSessionElapsed`, `isSessionStale` (eight hours, `STALE_SESSION_HOURS` in `lib/sessions/staleSession.ts`), `ensureCampaignSession` (plain function: callers are event handlers, not component setups, and must not take a subscription they never release).

## What reads it

| Domain | Where |
| --- | --- |
| NPC reveal announces to chat | `NpcRevealControl.vue`, `NpcSheet.vue`, `NpcDetail.vue` |
| Bottom-bar tabs | `SESSION_TAB_ROUTES` in `lib/nav.ts` (default order), the DM's own in `useDmBarPrefs` (edited in `DmBarEditor.vue`) → `DmBottomNav.vue` |
| Centre FAB (＋ vs dice) | `DmBottomNav.vue` |
| Quest landing surface + tab label | `QuestDetailView.vue` |
| Soundboard Arrange/Perform | `soundboardBoardMode` in `stores/ui/soundboard.ts` → `SoundboardView.vue` |

Chat is **NPCs only**. Locations, items, quests and encounters have never announced — out of scope for #133, and now the odd ones out.

**Nothing may write the session as a side effect.** Two paths used to, and both were defects rather than choices: quest creation wrote `dmMode = "prep"` (so improvising a quest at the table silently stopped the broadcast), and `?mode=run` wrote `dmMode = "play"` (so opening a chain from the dashboard silently started one). Both name a surface with `?view=` / `runRequested` now.

## The lifecycle

**Start** opens `SessionStartDialog` (`src/components/layout/`) every time, from the `SessionControl` in the sidebar, top bar and More sheet, and from the Sessions widget. It asks for:

- **Session number**, prefilled with the highest number in the log plus one (`nextSessionNumber`; empty while nothing is numbered). It is a label the DM may change. **Start without a number** clears it, for a test or a one-shot.
- **What to start**, chosen by `pickStartTarget` (`src/lib/sessions/startTarget.ts`): a planned session confirmed or regular dated from yesterday to seven days ahead (the earliest is the default, captioned "Scheduled for Thursday 17 December"), a regular evening from the rhythm dated today or yesterday with no row yet (start sends `p_cadence_date`), a past planned row never played or one more than seven days ahead (offered, never the default), a merely `proposed` row in the window (the default only when no confirmed or regular evening is; starting it confirms it), or "A new session". Starting a planned row starts that row itself, so its title and plan are the session's; nothing is matched by title.
- **Title** (optional), prefilled from the chosen row's own title; blank for a new session (placeholder "No title"). While a planned row is chosen, a line under it says where the number and title came from: "From today's scheduled session.", or "From the session scheduled (or proposed) for Thursday 17 December."; a new session and a regular evening with no row show none.
- A "Last time" line naming the last played session (`lastPlayedSession`).

The prefill is recomputed on each open, so a number set last week never outlives the session that has since taken it.

**Continue** (#1058). When the most recent run has ended (`continuableSession`), the dialog opens with a `SegmentedControl`: **Continue session 14** or **Start session 15**. Continue hides the number and title (they are the session's own), says how long ago it ended (`formatEndedAgo`), and confirms with `{ continueId }`, which `useCampaignSession().start` sends to `resume_campaign_session`; the table hears "The session continues." Continue is the default only when it is obviously the same evening (`prefersContinue`: ended within `CONTINUE_BREAK_HOURS`, 4, and started within `CONTINUE_RUN_HOURS`, 24, which keeps a forgotten Thursday session closed on Sunday by **Still playing?** from defaulting to Continue). The Sessions widget's button names the same default. Every End toast (`useSessionActions.endSession`, which the stale prompt now uses too) carries **Undo**, which continues the session it just ended. Ending stops nothing, so a fight in progress and every quest thread are exactly as they were; the End toast is a plain "Session ended." with Undo.

**Implicit start** (#1437) — **Start fight** with no session running also starts one. The Start fight sheet says so first ("This also starts your session: <title> (Session N)"), and the runner calls `ensureCampaignSession` with what **Start session** would propose (`useSessionStartTarget().options`), so a scheduled session is started instead of a second one being added. A failed start is reported and the fight does not start. **Just me, a test run** starts no session. A DM starting a fight is at the table; asking them to say so twice is bookkeeping.

**Run** — `encounter_state.session_id` records which session a combat ran in, and every learned moment is stamped with the open session (below).

**End** — explicit only, via `end_campaign_session`. It closes the session row and nothing else (`20261030230228`): a running encounter stays `is_running` across sessions until the DM presses End combat, so the runner rehydrates it mid-fight next session, and quest threads keep their cursor. Players see a fight only while a session is open (read at query time, `private.campaign_in_session`, `20261214094438`), so ending the session hides it from them and continuing shows it again. `end_campaign_quest_session` was dropped along with the paused thread status.

**Stale** — a session open past eight hours (#1437 release 1: a forgotten session buries the next week's) gets one `StaleSessionNotice` ("Running since Sun 11:03" and **End it**): inline under the live chip on desktop and in the More sheet, and on the dashboard's Sessions widget. On a phone it is not under the chip: the chip shows a caution glyph and a caution-tone clock, and the notice is in `SessionSheet`, which the chip opens (End it is there). **End it** opens the same three-choice `SessionEndDialog` as the chip's ✕. There is no modal on load: the old once-per-load `StaleSessionPrompt` was removed, the notice is its only successor.

## The live session sheet (#1437 t9)

The running chip is a button: it opens `SessionSheet` (`src/components/sessions/live/`), an `AppModal` sheet loaded on the first tap (the note editor must stay out of the DM's cold load). On a phone's top bar the chip is only the dot and the clock, so the sheet is where a session is ended there; at other sizes the chip keeps its ✕, which asks first (`SessionEndDialog`: End and write the recap, End without notes, Keep it running; Escape or a click outside keeps it running).

- **Quick note** writes the session's recap note (`recap_note_id`), created on first input through `useStartRecapNote` (`composables/sessions/useRecapNote.ts`, shared with `useAppendSessionLine`), which creates the note with `session_id` and then claims the pointer. A claim never overwrites: when another note was named first, the words go to its end and the note just made is removed (they stay in their own note when the recap is in an older format); when the claim itself fails, the new note is removed so the retry does not double the words. A legacy HTML recap gets **Open the note** instead of an editor. When the note is already being edited behind the sheet (`?edit=true`, or the new-note route for this session), a line says so and there is no second editor. A recap that turns up under unsaved first words is never replaced: the words are added to its end, and the database is asked for the pointed note before anything is created. A note deleted under the box is made again from unsaved words.
- **Who is here** (`WhoIsHereList` + `useWhoIsHereRows`, shared with the fight runner) and **Scene music** (names only, with a link to the soundboard).
- **End session with recap** ends through `useSessionActions().endSession` and, only if that succeeded, opens `sessionRecapRoute`: the session's recap in the editor when it has one, else the new-note route with `?recap=1`, to type in. Only **Draft with the Chronicler** (shown only where `useCanAskInWords` is true) adds `chronicler=1`, which `NoteEditor` answers by opening the Chronicler's card.

## The live rail

`SessionRail` is one region for everything running, replacing three pills that had grown separately in `AppSidebar`'s brand row (dice roller, AI spinner, encounter `Live` pill) plus the soundboard's count badge in the top bar.

They are not peers — combat, open chains and audio all run *inside* a session — so the session is the container and the rest are child rows, ranked: encounter → running chains → audio → AI generation. Only **running** chains appear; a `waiting` one (parked at a converge beat) stays off the rail. A running encounter shows even with no session open, since it carries over until End combat.

The dice roller stayed in the brand row. It is a tool the DM reaches for, not a thing that is running.

## The touched-this-session list

The docked DM scratchpad lists every entity the DM wrote a note on since the running session began (`dm_note_touches`, read by `useDmNoteTouches`). It is keyed on this session: "This session" while it runs, bounded by `started_at`; "Last session" after it ends, bounded by `ended_at`; no list with no session. See [dm-notes.md](dm-notes.md).

## Player-facing

Two signals, no controls.

- **"⚔️ The session begins."** — posted by `announceSessionStart` on start, from the chrome control or from **Start fight** with no session running. Not repeated when an already-running session is re-started, and never allowed to fail the start.
- **`get_player_session_state(uuid)`** — the open session's `is_running`, `started_at`, `session_id`, `number` and `title`. Never `user_id` (which DM started it is not a player's business, and it is a join key into `auth.users`) and never `ended_at` (a closed session projects nothing at all — a player asks one question). The DM-only policy on the table is unchanged; this sits beside it, as `get_player_encounter_state` does for combat.

Read by `usePlayerSessionState`, refreshed by the campaign doorbell. Every write to the table rings it (`20260928225909`, re-created for `campaign_sessions` in `20261006072708`), which names the table and nothing else, so a start or end reaches players as it happens. This replaced a 60s poll.

`PlayerLayout` renders it as a quiet "Session live" in the header, and the control, the player chip and Hearth's banner say "Session 15" when the session has a number. It yields to the live-encounter pill — combat is the more urgent thing, and two lit indicators in one corner is the mistake the DM side already made.

## What the party learned

Every moment the table learned something carries the session it belongs to (migration `20261006072853`). Six kinds, and where each one records its session (people, places and handouts are one log, `reveals`, whose kind is which of `npc_id`, `location_id` and `document_id` is set):

| Kind (list heading) | Table | Written when |
| --- | --- | --- |
| People met | `reveals` (`npc_id` set) | an NPC, or its location's linked NPCs, is first shared with a party member |
| Places | `reveals` (`location_id` set) | a location is first shared with a party member |
| Handouts | `reveals` (`document_id` set) | a Scriptorium document is first shared with a party member |
| Creatures discovered | `discovered_monsters` (`session_id`) | the party discovers a monster |
| Quests | `quest_beat_transitions` (`session_id`) | a quest step happens |
| Combat | `encounter_state.session_id` | the `start` command (the runner passes the open session, or null for a test run), read-only on the page |

- **Stamping.** `public.stamp_open_session()` is a `before insert` trigger on each table: if the row has no `session_id` it takes the campaign's open session. It is a trigger function, so it has no `EXECUTE` grant.
- **Prep moments join the next session.** What is shared while no session is open has no session yet; `start_campaign_session` attaches every unstamped, non-approximate moment recorded since the last session ended. "Since" never reaches before `private.session_log_began()`, so older moments are never swept into the first session.
- **Approximate.** `approximate` marks a moment whose time was reconstructed, not recorded: a reveal backfilled for something shared before the log began takes the entity's `created_at`. Approximate moments are never attached automatically.
- **The DM alone may move one.** `update` is revoked on these tables and `grant update (session_id)` given back, with a `_dm_update` policy: the only change anyone can make to a moment is which session it is in. `quest_beat_transitions` stays append-only in substance for the same reason. `reveals` is written only by triggers, readable by the DM and by the member they belong to.
- **The unsorted list.** Moments before the log began, and anything the DM leaves, have `session_id` null. `/sessions/unsorted` works through them.
- **Live sync.** The page's reads sit under the `session-learned` query root (`SESSION_LEARNED_KEY`, `src/lib/sessions/learned.ts`); the `reveals` and discovery rings refresh it (`SIGNAL_KEYS`).
- **Demo copy.** `reveals` is tier 1 with `copy = false`: a demo starts with nothing shared.

`src/lib/sessions/learned.ts` shapes the rows into entries (`LearnedEntry`, one per kind, entity and session, each with the `recordRefs` to update when it moves); `useSessionLearned` reads and moves them, `useShareCandidates` and `useFileShared` back the "forgot to share" correction.

## The Sessions section

A campaign-block nav item, **Sessions**, at the bottom of the block above Settings (`lib/nav.ts`).

| Route | View | Shows |
| --- | --- | --- |
| `/sessions` | `SessionsView` | One timeline: **Upcoming** (planned sessions and computed regular evenings, soonest first, the next eight; a skipped regular evening shows muted with **Restore**; **while a session runs no upcoming row offers Start or Continue** (its own actions, Move, Cancel and edit, stay), because the server allows one open session and Start would only hand back the running one: the **Now** card is the one way in (its title and an **Open** button beside **End**); a "Did these happen?" strip for missed planned rows, **We played it** sets `played_on = scheduled_on`, **Remove** deletes), **Now** (the running session) and **Played**: the log, newest first, one `SessionLogRow` each: label, date, length, what came of it (people met, encounters; `useSessionFacts`), a recap chip. Flags a session without notes ("Write notes") and an unnumbered one ("Number it", "Delete"). Two finished sessions with the same number get a line under the summary ("Session 14 is in the log twice · Merge them", `sessionsSharingANumber`), which merges them after a confirm (below). The header holds **Schedule a session** (`SessionScheduleDialog`: date, time, title, optional number, notes, duration, minimum attendance; adding one posts the announcement and sends the email), **Rhythm** (`/sessions/rhythm`, registered before `:id`; hosts `CadenceEditor` and the calendar subscription) and **Add a past session** (`PastSessionDialog`, for one played before the log or away from the app). While one is live a `SessionRunningCard` shows on phones. **Write notes** opens the session's recap note to type in (`sessionWriteRoute`: `/notes/<id>?edit=true` when there is one, else the new-note route that claims it as the recap on first save); only **Draft with the Chronicler** adds `chronicler=1`, and it is hidden where `useCanAskInWords` is false (generative AI off). |
| `/sessions/:id` | `SessionDetailView` | `SessionDetailsForm` (number, title and, for a session never run through Start, the "Played on" day, all autosaved; a run session shows its clock line instead, since `started_at` dates it; a planned session also gets its plan fields, autosaved, and the RSVP list `SessionRsvpList`), `SessionNotePanel` (its note, or "Write the notes", "Draft with the Chronicler", "Link an existing note"), `SessionLearned` (below), and Delete. Deleting a session leaves its note, unlinked. |
| `/sessions/unsorted` | `SessionsUnsortedView` | "Learned outside any session": each moment with a suggested session (`suggestSession` in `learned.ts`), preselected in its row's picker. Ticked rows go either all into one session ("Put them in") or each to its own picker's session ("Follow suggestions", one write per destination). What stays here shows to players under "Before the log". |

On a session's page, `SessionLearned` lists the six kinds with `LearnedKindMark`; each entry moves with **Another session…** (`LearnedSessionSelect`), and **+ Something they learned that you forgot to share** (`SessionLearnedAdd`) shares it now and files it under this session. That share goes through the same write the entity's own Share control makes (`npcShareUpdate` for people), then files the reveal rows it created. Quests are not offered there: a quest begins on its own surface, which stamps the session itself.

**The recap** (#1437). A session's own note, its chronicle entry, is the one `campaign_sessions.recap_note_id` names; `notes.session_id` only says a note was written during a session. The recap is what the Canon page's Chronicle, the Sessions log, the dashboard widget, the Chronicler card's picker and the AI table's "Previously" read. The pointer is set by `claimRecapNote` (`lib/sessions/recapNote.ts`, only when the session has none) from: the first save of a note opened through `sessionNoteRoute()` (`/notes/new?session=<id>&recap=1`), the quick note and quick line, **Link an existing note** on the session page, sorting a note into a session, and leaving the AI table. Picking a session in a note's **Written during** field (`NoteSessionPicker`: every session, newest first, "+ A session that is not in the log yet" to add one in place) does not claim. Moving a recap to another session, off any, or out of the campaign clears the pointer (a database trigger). The session page shows the recap, then **Also written this session** with the other notes of that evening. `/notes` lists every note, session notes included, each tagged with its session. A player's Chronicle and the open book's Chronicle are recaps too: players cannot read `campaign_sessions`, so `get_player_recap_note_ids(campaign, play-as member)` names the recaps among the notes they may read, and `private.open_book_snapshot` joins on the pointer. The note editor's dates panel prefills from the last played session's recap, not the highest number.

Code: components in `src/components/sessions/`, views in `src/views/sessions/`, composables in `src/composables/sessions/`, pure logic (labels, prefill, log facts, learned entries) in `src/lib/sessions/`, all with colocated tests. `sessionLabel()` ("Session 15: Into the Mere", "Unnumbered session") and `sessionShortLabel()` are the one place a session is named.

## The Sessions widget

`SessionsWidget.vue` (id `sessions`, picker, `maxInstances: 1`) replaces the old **Last session** widget, which ranked session notes by a hand-typed number. It shows the next session (or the running one with its elapsed time and **End**; otherwise **Start session**, which opens the Start dialog), **Last time** with the recap excerpt, the gaps ("Session 14 has no recap yet", "N things learned outside any session") and a quick line (`SessionQuickLine`, `useAppendSessionLine`) that appends a paragraph to the session's recap, creating and naming it on first use. It refuses to overwrite a legacy HTML note.

Saved layouts keep their slot: `RENAMED_WIDGET_IDS` in `src/lib/dashboard/savedLayout.ts` maps `latest-session-note` to `sessions`, so a DM's arrangement carries the old widget over under the new one.

## Scheduling: the cadence (#1213)

Scheduling (which evening the table plays) is a planned `campaign_sessions` row (see above) plus, for a table that plays on a rhythm, one **`session_cadences`** row per campaign (migration `20261116074905`): weekly every N weeks on a weekday, or the Nth (or last) weekday of the month, a start time, a duration, a title, `starts_on`, an optional `ends_on` and `skipped_dates` (`20261214094436`). Times are wall-clock with no zone, like `scheduled_on` + `scheduled_time` and the calendar feed's floating events. The DM sets it under **Rhythm** on the Sessions page (`/sessions/rhythm`, `CadenceEditor`); until #1437 it sat in Settings → Scheduling, a tab that no longer exists (no redirect).

**Regular evenings are computed, never stored.** `supabase/functions/_shared/cadence.ts` (pure, imported by the browser through `@edge-shared`) turns the rule into dates and into an RRULE, so the app and the feed share one definition. Materialising rows a few weeks ahead was rejected: every rule change would have to find and rewrite the rows it wrote, and tell them apart from the ones the DM had since edited.

**A regular evening gets a row only when something happens to it, and a cancellation is not a row** (`replaces_date` is the regular evening a row stands in for; one row per evening, a partial unique index):

| The DM… | Stored as | Reaches the players as |
| --- | --- | --- |
| moves an evening | a session on the new date (`proposed` or `confirmed`), `replaces_date` = the old one | the ordinary session email with its RSVP, and an in-app announcement |
| cancels an evening | its date added to `session_cadences.skipped_dates` (**Restore** removes it) | an announcement only (nothing to answer), and the evening leaving their calendar |
| renames an evening | `schedule_status = 'regular'`, `scheduled_on` = `replaces_date`, `title` its name (a check pins the dates equal) | nothing sent; the new name on their screens and calendar |
| plays an evening | Start with `p_cadence_date` inserts a started row, status `regular` | nothing |
| adds an evening | an ordinary planned session, `replaces_date` null | as before |

Cancelling a one-off planned session is deleting it: there is no `cancelled` status. Deleting a move restores the regular evening. A regular evening itself sends nothing and asks nothing: it shows as planned.

**A renamed evening is still a regular one** (the DM's ask, 9 Dec 2026: every evening of a series read "Session"). Its row carries only the title: the time and length still come from the rhythm, players still answer it with absences, and it keeps Move and Cancel. Because there is one row per evening, moving a renamed evening rewrites its row (the name goes with it) rather than adding a second; Restore and the bin on a move bring the evening back as its rename when the row's title is not the rhythm's, and delete the row when it is (`restoreUpdate`). Renaming to the rhythm's title, or to nothing, deletes the row (`renameWrite`), so no evening holds a copy of the rhythm's title that a later change of the rhythm would miss. A rename on a date the rule no longer produces names nothing.

**Changing the rule** starts the new rule from today (the editor moves a past `starts_on` to today), so evenings already played are not rewritten. Rows stay keyed to the date they replaced: a moved evening still stands on its own if the new rule no longer falls on its old date, and a skipped date the rule no longer produces simply does nothing.

**"I can't make it"** on a regular evening is a **`session_absences`** row (`absent_on`), written by the player about themselves, unasked, on the Hearth card or in Settings → Sessions. No row means coming. Nothing is emailed; the DM sees names beside the evening (the Sessions timeline, Next session widget) and decides whether to move it. `useSessionAbsences` reads them only once the campaign has a cadence: with no regular evening there is nothing to be absent from, and the dashboard and the Hearth would otherwise pay a request on every load (the performance budget, 16 Nov 2026). A backup carries the cadence but not absences: a restore re-attributes every row to the restorer, which would turn each player's absence into the DM's.

**Every reader goes through one shape.** `scheduledEvenings()` / `pickNextSession()` in `src/lib/sessions/sessionSchedule.ts` merge the cadence's evenings (less skipped and replaced ones) with the planned rows into `ScheduledEvening` (`status: regular | proposed | confirmed`, `session` the row or null, `skipped`). A renamed regular evening has a non-null `session`, so "answered by absences" is `status === "regular"`, not a null row. `handledRegularDates()` is the one definition of which evenings a row took over. What Start offers is `pickStartTarget()` in `src/lib/sessions/startTarget.ts`. (Until #1437 these lived in `src/lib/calendar/nextSession.ts` over `session_proposals`.)

**The calendar feed** (`ical-feed`, and the DM's .ics download, both through `buildSessionFeed`) publishes the cadence as **one recurring event** (RRULE, UID `cadence-<id>@grimoire`) with every replaced or skipped evening as an EXDATE; a moved evening is its own row's event, and so is a renamed one (`renamedEveningEvent`), confirmed, at the rhythm's time. RECURRENCE-ID overrides were not used: a moved evening is first only a tentative suggestion, which an override of a confirmed series renders badly in most clients.

**No reminders.** A regular evening sends no reminder email: email is for planning (see [notifications.md](notifications.md)), and the recurring event already sits in each player's own calendar, which does alerts the way that player likes them.

## Design record: one session record (#1437 t8, n4, 12 Dec 2026)

The UX audit found the DM retyping a title at Start and the Sessions list not showing a scheduled "The Heist" at all, because a planned evening (`session_proposals`) and the evening played (`campaign_sessions`) were two records joined afterwards, only when the title still matched. Decisions, in migration `20261214094436_one_session_record.sql`:

- **Fold.** `session_proposals` is dropped. A planned evening is a `campaign_sessions` row with the plan columns; proposed, scheduled, running and played are one row's life. `session_availability.session_proposal_id` became `session_id`; `session_proposal_invites` became `session_rsvp_invites` (keyed `session_id`, still deny-all, service role only). `get_session_rsvp_invite` and `record_session_rsvp` lost their cancelled branch: a deleted session cascades its tokens away, so a null answer means an unknown token. Planned rows keep the proposal's id, so ICS UIDs, invite tokens and RSVPs survived.
- **Cancelling.** A regular evening is cancelled by `session_cadences.skipped_dates`; a one-off by deleting it. No `cancelled` status.
- **What was carried over, and what was not.** A linked proposal laid its plan on its session; one still ahead became a planned row keeping its id. A past proposal never linked was nearly always played under a second row (t8 itself), so it joined the one held session of its campaign played that day (the start's UTC date, or that date twelve hours earlier for an evening west of UTC, else `played_on`), RSVPs, quorum and note with it, unless a linked proposal already named that session. Only a past unlinked proposal with no session that day, or several, was dropped, with its RSVPs: nothing says which evening it was. A cancelled regular evening still ahead, and any other evening a proposal moved away that no session row now stands for (a move to a day since passed, the losing one of two proposals on one merged session), became a skipped date. `restoreSessions` (`src/lib/campaign/backupSessions.ts`) folds an older backup file the same way.
- **Start.** The window is seven days ahead, from yesterday (`WINDOW_DAYS` in `startTarget.ts`). A confirmed or regular evening is the default before a `proposed` one, but a proposed one in the window is still the default when it is the only plan (a new plan is proposed by default, and starting it confirms it; until the #1437 review it never was, so starting a fresh plan made a second record). Every plan row on the timeline has its own Start, which opens the dialog on that row (`preselect`); a regular evening dated today or yesterday has one too. Two DMs pressing Start at once: `start_campaign_session` takes a per-campaign advisory lock, so the second is handed the first one's session.
- **Cancelling a plan.** Any DM of the campaign may delete a session that has neither started nor been played (`campaign_sessions_delete`; a held row stays the owner's or its author's). The client reads back what was deleted and fails when nothing was, and a moved evening's replaced date is skipped only after the delete went through.
- **Demo copy.** Planned rows are left out (`private.copy_demo_template`); hand-over (`move_campaign_content`) lost its proposals line.
- **The UI.** One timeline at `/sessions` (Upcoming, Now, Played), with Schedule a session, Rhythm and Add a past session in its header; Settings → Scheduling is gone and the dashboard's Next session widget links to "Sessions →".

## People "Met"

Players' People ledger groups **Met** by session (`buildPeopleGroups` in `src/lib/npcs/peopleLedger.ts`): "Session 14" with its title and date, newest first, two sessions sharing a number kept apart, everyone met outside any session under "Before the log". Labels come from `get_player_sessions`; the ledger waits for them rather than flashing the wrong grouping. See `context/features/npcs.md`.

## DM Manual

`src/manual/sessions-overview.md` ("Running a Session", Running the Table) and `src/manual/running-dm-notes.md` ("DM Notes and the Scratchpad").
