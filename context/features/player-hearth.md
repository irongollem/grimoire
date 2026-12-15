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
  live through the `campaign_sessions` doorbell; the live line says "Session 15"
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
- **Tablets are landscape first.** The columns follow the width of the page's
  own container (`.hearth-page`, `components/player/hearth/hearth-layout.css`),
  not the window, because an open fight panel takes a third of a landscape
  tablet: one column under 40rem, two from 40rem, three from 60rem. Between
  sessions the columns are consecutive runs of the phone's reading order
  ([date, character] [next session, new for you] [quests, notes]). At the table
  they are placed by grid (`.hearth-turn`): the phone reads Waiting, Vitals,
  Attacks, Features, Spellcasting, Checks, Right now, note; three columns show
  [Waiting, Right now, note] [While you're away, Vitals] [Attacks, Features,
  Spellcasting, Checks]; two show what you can do, with waiting, vitals and
  now beside it. With the fight panel open beside the page (md and up, #1437
  y5) there are two however wide it is: [Attacks, Features, Spellcasting]
  [Vitals, Waiting, Checks, note], and "Right now" is hidden until the panel
  closes (`.hearth-fight`). DOM order stays the phone's, so in columns the keyboard does
  not follow the screen. That is the one place the two differ, and it is
  deliberate (#1437 y2). Under a finger every control the Hearth and the
  character page draw is at least 44px (`pointer-coarse:`).
- **The order of a turn** (#1437 y2, design board `ux-audit/player`). What waits
  for the player, how they are (with Roll with under the conditions), what they
  can do, and only then the checks, folded and never remembered as open.
- **One set of rolls at the table.** The running session is its own component,
  `HearthAtTheTable`, loaded on demand so none of it weighs on the
  between-sessions page. It makes one `useCharacterRolls` and one
  `useCharacterFeatures` and hands them to Vitals, Attacks, Features and
  Checks, with one `RollToast`. Attacks are the Combat tab's own rows
  (`PlayerAttackList density="compact"`, `components/player/attacks/`) and
  Features is `FeatureActionsCard compact only="uses"`: never a second list.
  Compact rows and `flat` controls draw no frame of their own: the section's
  paper is the card. Do not copy any roll into a Hearth component. Spells stay
  on the Spellbook.
- **Loot is claimed where it waits** (#1437 t7). "Waiting for you" holds the claim
  itself: Take (Take one of a shared pile, Take all of a stack claimed whole), Need/Greed/Pass, Add to purse, "Got it" on a coin split. It
  calls the same handlers as the chat card (`useLootClaims`), so whichever is
  tapped first wins and the other updates; claim state stays in the message's
  `metadata`, with no table of its own. Chests and offers only link to the chat
  (`ui.openChatAt`): a chest claim still writes the inventory from the client, and
  a second caller would double that gap. Until #1437 the Hearth only pointed at
  the chat.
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
| Live line | One slim line (`HearthLiveBanner`). With the character in the running fight: "Round 2: your turn is next" (or "it's your turn", "roll for initiative"), else "Round 2 · you're up after <name>" (`combatTurnLine`, `src/lib/hearth/turnLine.ts`, over the shared `liveState`; a hidden combatant is never named, then it says "waiting for your turn"). Otherwise the session's number and title. **Join the fight** while a fight runs. How long the session has run is the layout's live chip's |
| Title | the campaign name opens the campaigns sheet (`useAppUiStore().playerCampaignsOpen`, #1437 y8), with "Name, Class level (Subclass)" under it. A DM playing a character who picks a campaign there ends the play-as and becomes its player (`PlayerCampaignsSheet.switchCampaign`) |
| Vitals | `useMemberVitals`, `PlayerHpControls`, `PlayerConditions` and `PlayerRollModeControl`, the sheet's own controls, kept short so Attacks follow on a phone's first screen: the amount entry opens from **− Damage** / **+ Heal** (`PlayerHpControls intent`, Temp inside it), and **Roll with** is one row with no tip line (`flat`). **Full character sheet** at the foot leads to the rest of the sheet |
| Attacks | `PlayerAttackList` compact: weapon rows with Attack, Throw, damage (same `DamageRiderPicker`) and ammo, custom attacks, Unarmed Strike; the form's attacks while Wild Shaped. Hidden when it has nothing |
| Features | `FeatureActionsCard` `only="uses"`: what spends a pool or switches, with pips (`UsePips`); pools no action spends get a row of their own, with **Use** beside the pips to spend one. Hidden when empty and while Wild Shaped |
| Spellcasting | `member.concentration` + `useConcentration`, `PlayerSpellSlotStrip` + `useSpellSlotWrite` |
| While you were away (#1059) | Owner only. `useWhileAway` (`src/composables/player/`): the character's newest hand-over (`useCharacterCaretakers`) while it is in force or for 7 days after it ends, and the caretaker's lines tagged `metadata.for_party_member_id` in `campaign_messages`; `src/lib/hearth/whileAway.ts` words the headline and the summary. Root `WHILE_AWAY_KEY`, refreshed by the `character_caretakers` and `campaign_messages` rings. First in the between-sessions stack, and in the at-the-table stack only while in force. While the hand-over runs it is titled "While you're away" and drops its headline, because the caretaking notice at the top of the Hearth (`CharacterCaretakingNotice`, the sheet's own, via `useCaretaking`) already says who has the character and carries **Take back** (to the owner) or **Hand back** (to the caretaker) |
| Checks | folded behind "Checks, saves and skills"; the board's `useCharacterRolls` (`src/composables/party/`) + `SkillRollList` + `AbilityScoreTable layout="sheet"`: the character sheet's own paths; pure scores and saves in `src/rules/characterChecks.ts` |
| Waiting for you | `useHearthWaiting` (`src/composables/player/`), shared with the badge on the Hearth tab, so the badge equals the number of cards: unread handouts (from `get_my_unread`, titled by the row) + the session's open loot (`useOpenLoot`, one narrow `campaign_messages` read of the five loot types, asked for what is still open, since the session began, never the chat history, #999; refreshed by the doorbell as `open-loot`; `openTableItems` decides what is still open for this character) + a rest the DM called. Table questions are not counted. With nothing waiting a phone leaves the section out, so Attacks reach its first screen |
| Rest card (#1437 y3) | `HearthRestCard`, drawn from `party_members.rest_called`, inside Waiting at the table and at the top of the page between sessions. What comes back is `useRestComesBack` (`src/composables/party/`, over `restComesBack` in `src/rules/rest/`), the same list `RestDialog` shows; **Spend a hit die** opens that dialog, **Done resting** takes the rest with no dice (`useCharacterRest`, which the sheet's `RestButtons` also uses). Keep it mounted whether or not a rest is called: the saves and recharged items that follow belong to it |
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
