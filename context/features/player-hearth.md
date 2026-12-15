# Hearth: the player's home (#977)

Hearth is the player portal's landing page: route `play` at `/play`, the first
tab in the player nav. It answers what a player needs at a glance, on a phone
first, before and during a game. The character sheet it replaced at `/play`
now lives at `/play/character` (route `play-character`).

The design is the canvas "Hearth: the player dashboard (#977)" on Claude
Design (<https://claude.ai/artifact/ByR8Y1aG6Fxf9YadVEFD4o>): phone boards for
between sessions, at the table (Lamplight) and first visit, the same two
states on a landscape tablet, the nav bar and the glyph. Open the board before
changing a section's composition.

## Decisions (maintainer, 5 Oct 2026)

- **Name and glyph.** "Hearth", because "Home" is the cross-campaign
  Adventurer's Rest. `IconNavHearth` (`src/lib/icons.ts`) is an interim
  hand-drawn campfire; the maintainer's glyph sheet replaces it through
  the `/glyph` skill, like every other nav glyph.
- **One page, three states, never toggled.** `PlayerHearthView.vue` picks
  first visit (no member), at the table (`usePlayerSessionState().isRunning`,
  the open `campaign_sessions` row the DM's Start session created, pushed
  live through the `campaign_sessions` doorbell; the banner says "Session 15"
  when the session has a number) or between sessions. The player has no switch.
- **A job board** (maintainer, 14 Oct 2026). The sections sit on a recessed
  board (`.hearth-board`) and each is one torn paper with a brass pin
  (`.hearth-paper`, `src/components/player/hearth/hearth-paper.css`): its
  rubric heading is on the paper, and nothing inside a section draws a second
  paper. The board is the page darkened with umber (gilt cut with ink) in a
  light theme, and with gilt cut with oxblood in a dark one (darkening a dark
  page read as "pure black"). Below `md` (48rem) there is no board: the papers
  sit on the page, which a phone cannot spare a frame of padding from, and
  they carry no pin, because on a bare page players read it as an unread
  marker (2 Nov 2026). Papers
  are never rotated: several hold controls.
- **A fixed composition.** Not the DM dashboard's widget grid (#760). A player
  surface on `dashboard_layouts` is a later upgrade, not a missing feature.
- **Tablets are landscape first.** From `lg` (64rem) the sections form three
  columns. The columns are grouped so that their DOM order is also the phone's
  reading order (between: [date, character] [next session, new for you]
  [quests, notes]; at the table: [vitals, spellcasting] [checks] [waiting, right
  now, session notes]). Do not reorder with CSS `order`: focus and screen-reader
  order would stop matching the screen.
- **Checks and saves only.** The Checks section rolls the six abilities, their
  saves and the eighteen skills. Attacks stay on the encounter page and spells
  on the Spellbook. There is ONE roll implementation, shared with the sheet:
  `useCharacterRolls` (Wild Shape scores via `useWildshapeForm`, conditions,
  Exhaustion, roll modes, the toast), `SkillRollList` (immersive whispered
  rolls, the young-player exception) and `AbilityScoreTable`, whose six-across
  layout answers its container's width so it stays three by two in the column.
  Do not copy any of it into a Hearth component.
- **Loot stays in chat.** Players love the drop race. "Waiting for you" only
  points at an open drop, chest or offer from this session (`openTableItems`,
  `src/lib/hearth/waitingItems.ts`) and opens the chat at it
  (`ui.openChatAt`). Never claim from Hearth.
- **RSVP is yes or no.** `session_availability.available` is a boolean; there
  is no "maybe", so Hearth offers "I'm in" / "Can't make it".

## What each section reads

| Section | Source |
| --- | --- |
| Your DM asks… (#1212) | First in both states, full width (`HearthTableQuestions`). `useTableQuestions` + `useTableQuestionAnswers`, filtered by `questionsToShow` (`src/lib/tableQuestions/hearthQuestions.ts`): every open question, and one closed within a day that the player answered or that is a vote with an outcome. Drawn once the answers have arrived too, or a returning player's pick would vanish for a moment. Pictures first (`PlayerTableQuestion`, `TableQuestionOptionCard`): a grid of large pictures with the name and the read-aloud blurb, the whole card the tap target; a taken option is dimmed with who took it; a roll is one big button, then the number and the card it landed on. A child account gets the same cards, two across, with nothing extra to read (no hints, no "secret until the DM closes it", no names of the others). A gift (a pick the DM sent as "what they pick is theirs") asks once before taking, then holds: the other cards stay shut, and a line under them says what it gave and links to the pack or the company. When a DM plays a character at the AI table it is read-only. An open question the player has not answered dots the Hearth tile (`usePlayerUnread`, path `/play`), judged only once the answers are loaded. Details: `dungeon-craft.md`, "Table questions" |
| In the realm | campaign `today*`, `useCalendarStore().adapter`, `usePlayerCalendarEventsRange`, `weekContainingToday` (`src/lib/hearth/calendarWeek.ts`, mirrors `CalendarGrid`'s row rule), `nextUpcomingEvents` (`src/lib/calendar/upcoming.ts`) for the next two. Drawn as a dateline (the day a large rubric numeral, the month in Cinzel, "Tenday 1 of Hammer, 1490 DR" in italic below) and the week as beads on a thread: days gone inked, today a larger gilt diamond, days ahead open, a day with an event in the rubric; each bead names its day to a screen reader and on hover. This replaced the canvas's row of boxed numerals (maintainer, 14 Oct 2026: it showed no sense of where in the tenday you stand) |
| Character | `useParty()` member (play-as-aware, as the sheet resolves it), `characterSummary` (`src/lib/partyMemberDisplay.ts`), and the numbers from `useMemberVitals` (`src/composables/party/`, shared with Vitals): AC, initiative (the Wild Shape form's DEX while shaped), speed (`characterSpeeds`: features, gear and conditions in it; the form's own speeds while shaped), passive, hit points |
| Next session | when a DM plays a character at the AI table the RSVP is disabled ("The player answers here."); `usePlayerSessions` (plans come from `get_player_sessions`, players never read `campaign_sessions`), `useAllSessionAvailability`, `useUpsertAvailability` (keyed by `session_id`), `pickNextSession` and friends (`src/lib/sessions/sessionSchedule.ts`, shared with the DM's Next session widget) |
| A level to spend (#1299) | `HearthLevelToSpend`, full width above the columns in both states, drawn only when the player's own character (`usePlayableCharacters`, kind `own`) holds `unspent_levels > 0`: the level in Cinzel, "Nessa Quill, level 5", **Choose what it brings** to the level-up wizard. The same news as the level moment (`player-portal.md`, "Moments"), kept here for someone who was away |
| New for you | `usePlayerUnread().items`: the same checks as the Journal tab's dot, so the list and the dot cannot disagree. Everything comes from the one `get_my_unread` set (see `player-portal.md`), lore and My story included. Each row is a thumbnail (a person's portrait when the DM shows it, a place's picture; else the kind's icon), the name, and "Person, Thursday" (`revealedWhen`: the weekday inside six days, else the date), with the count by the heading (frame Return) |
| Your quests / Right now | `currentBeatsByQuest` (`src/lib/hearth/currentBeats.ts`) over `usePlayerVisibleQuests` + `usePlayerQuestBeats`: the beats a live thread cursor stands on (`is_current`) |
| Your notes | `useMyRecentNotes` (`src/composables/notes/`): the player's own `entity_notes` (scoped by `user_id` and `campaign_id` in the query) merged with `useMyJournalEntries`; each entity note's label resolves its own subject through `useMentionName` (`HearthNoteLabel`), so only the source a note's type needs is read, "???" when unknown. When a DM plays a character at the AI table a notice replaces the list and no query runs (the notes are the player's own). Above the list, an always-open scratch pad (`HearthScratchPad`, `useJournalScratch`): an unsent draft kept in this browser per user and campaign; **Add to journal** opens the journal's own new-entry form (`?tab=mine&from=scratch`, never the text in the URL) with the pad pasted in, and the pad clears only once that entry is saved |
| Live band | session start time, a planned session dated today for the title, and `combatTurnLine` (`src/lib/hearth/turnLine.ts`) over the shared `liveState` |
| Vitals | `useMemberVitals`, `PlayerHpControls` and `PlayerConditions`, the sheet's own controls |
| Spellcasting | `member.concentration` + `useConcentration`, `PlayerSpellSlotStrip` + `useSpellSlotWrite` |
| While you were away (#1059) | Owner only. `useWhileAway` (`src/composables/player/`): the character's newest hand-over (`useCharacterCaretakers`) while it is in force or for 7 days after it ends, and the caretaker's lines tagged `metadata.for_party_member_id` in `campaign_messages`; `src/lib/hearth/whileAway.ts` words the headline and the summary. Root `WHILE_AWAY_KEY`, refreshed by the `character_caretakers` and `campaign_messages` rings. First in the between-sessions stack, and in the at-the-table stack only while in force. While the hand-over runs it is titled "While you're away" and drops its headline, because the caretaking notice at the top of the Hearth (`CharacterCaretakingNotice`, the sheet's own, via `useCaretaking`) already says who has the character and carries **Take back** (to the owner) or **Hand back** (to the caretaker) |
| Checks | `useCharacterRolls` (`src/composables/party/`) + `SkillRollList` + `AbilityScoreTable layout="sheet"`: the character sheet's own paths; pure scores and saves in `src/rules/characterChecks.ts` |
| Waiting for you | unread handouts (from `get_my_unread`, titled by the row) + `openTableItems(messages, me, startedAt)` |
| Session notes | one `player_journal_entries` row per session (category `session`), found again by `findSessionNote` (`src/lib/hearth/sessionNote.ts`), saved by `useAutosave`. The pad stays shut until the journal has loaded and the session has a start (`canEditSessionNote`), or an early keystroke would create a second entry; when playing a character at the AI table a notice replaces it |

## Traps

- **Settled before shown.** `PlayerHearthView` shows a loader until the party
  (for a linked player) and the session state have answered. First visit is
  only true of a loaded party without the character; judging it from an empty
  `data` flashed the welcome page at every returning player.
- **Preview never touches the player's private rows.** Session notes and Your
  notes are the player's own (RLS), so when playing a character at the AI table they are replaced by a
  notice and their components are not mounted (a composable cannot be skipped
  once its component runs).
- **Never subscribe to the encounter again.** `usePlayerEncounterLive`'s
  realtime channel is module-level and `PlayerLayout` keeps it open. A second
  caller's unmount closes it for everyone; the live band reads the exported
  `liveState` instead.
- **`:global()` in a scoped style.** Vue compiles `:global(x) .y` to the bare
  `x`. The live band's torn oxblood fill once landed on `:root` that way and
  painted every torn card oxblood. Prefix with a plain `:root[...]` selector.
- **Saved nav orders are ids.** `usePlayerNavPrefs` stores item ids under
  `grimoire_nav_order_v2`; the pre-#977 path list is converted once (old
  `/play` meant Character) and removed.
- **"Your notes" refresh.** Every `entity_notes` mutation in
  `useEntityNotes.ts` also invalidates `["my-recent-entity-notes"]`;
  `entity_notes` is not on the campaign channel.
