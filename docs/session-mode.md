# Session mode

The design behind [#758](https://github.com/irongollem/grimoire/issues/758),
shipped. `useAppUiStore().dmMode` survives as a **read-only computed** over the
row below, so the five surfaces that read it never had to change.

A **session** is the stretch of real time in which a DM is running the game for
players who are present. It starts, it runs, it ends. Prep is not its opposite
and not a mode: prep is the app at rest, and needs no name.

## Why it is a row and not a preference

Grimoire already has two "something is running" states, and both are modelled
the same way. The session is the odd one out, and every complaint about the
Prep/Play switch traces to a cell in its column.

|                     | `encounter_state`                  | `quest_runtime_state`      | `dmMode`         |
| ------------------- | ---------------------------------- | -------------------------- | ---------------- |
| Stored              | Postgres + RLS                     | Postgres + RLS             | `localStorage`   |
| Scope               | per campaign                       | per quest (#755)           | **per browser**  |
| Start recorded      | `started_at`                       | transition log             | —                |
| Ends                | `is_running = false`               | `status = 'ended'`/`'paused'` | **never**     |
| Realtime            | yes                                | yes                        | no               |
| A co-DM sees it     | yes                                | yes                        | no               |
| Visible to players  | yes (`get_player_encounter_state`) | no — deliberately DM-only  | no               |

The session is stored like its siblings, with one difference that came later
(#985). It began as a single row per campaign that every Start overwrote
(mirroring `encounter_state`). That answered "is a
game running?" and nothing about the games before it, so `encounter_state.session_id` named the same row for every combat ever run. It is now a **log**,
`campaign_sessions`: one row per evening, and a game is running while a session
is still open (started, not ended; at most one per campaign). Its events ride
the shared campaign channel in `useCampaignLiveSync`, beside the `campaigns`
handler it most resembles: rows feeding a store rather than a list query.
Everything else in this document falls out of the row: the elapsed clock, the
cross-device consistency, the stale-session reaper, the ability to tell
players the table is live, and now the history. The number a DM gives a
session is a label, not a key; repeats are allowed. The state, the lifecycle
and what each session recorded are in
[`context/features/sessions.md`](../context/features/sessions.md).

RLS gates on `private.is_campaign_dm()`, matching `quest_runtime_state`'s own
choice: a session is a DM concept. Telling players the table is live is a
separate, deliberate projection (see below) — not a widening of this policy.

## What ending a session closes

`end_campaign_session` closes the session row and nothing else. It first also
paused every running quest chain, through `end_campaign_quest_session` (#755);
that RPC and the paused thread status have since been dropped.

## The nesting

Running things are not peers competing for the same corner of the chrome. They
nest, and the data already says so:

```text
session                     the table is sitting there
└── encounter               combat, innermost, one per campaign
└── quest cursor            narrative position, one per quest, several at once
└── audio                   beds and effects
└── AI generation           a draft in flight
```

`SessionRail` renders this, showing the container and its children. It replaced
three indicators that had grown separately in `AppSidebar`'s brand row — the
AI-generating pill, the encounter `Live` pill, and the soundboard's count badge
in the top bar. `DiceRoller` stayed put: it is a tool the DM reaches for, not a
thing that is running.

`useRunningEncounters()` keeps its `anyRunning` / `firstRunning` signatures.
Only the consumer changes.

## Lifecycle

**Start** is either explicit — the **Start session** control — or implicit:
**Start fight** with no session running starts one first (the scheduled one, if
there is one). A DM who starts a fight is unambiguously at the table, and asking
them to have started a session separately is the bookkeeping that makes people
resent modal apps. The Start fight sheet says so before it happens, and offers a
test run that starts none.

**Run.** `encounter_state.session_id` is stamped when combat starts, so which
encounters ran in which session is answerable afterwards — a recap for one
column.

**End** is explicit only. Ending combat does *not* end the session: combat is
the innermost thing and the table is still sitting there. Ending the session
closes the session row and nothing else. A fight in progress keeps its place and
quest threads keep their cursor, so the next session picks them up. Players see a
fight only while a session is open, so ending the session hides it from them and
continuing shows it again.

**Stale.** `started_at` gives an elapsed clock, which makes a three-day-old
session self-evidently wrong. Past a threshold the app asks on load rather than
quietly broadcasting. The prompt ends the session the same way, so a tab closed
mid-combat does not leave players in a fight.

## What the session changes

Five domains read it. They are unchanged by this design — what changes is where
the state lives and how the DM is told.

| Domain               | Behaviour while live                                        |
| -------------------- | ----------------------------------------------------------- |
| Campaign chat        | Revealing an NPC posts a narrative event                      |
| Bottom-bar tabs      | The play order (`SESSION_TAB_ROUTES`, or the DM's own)        |
| Centre FAB           | The dice roller, not ＋ create                                |
| Quest detail         | Opens on the run cockpit; the tab reads **Run session**       |
| Soundboard           | **Perform** — pads, artwork, progress, no editing chrome      |

Chat is NPCs only. Locations, items, quests and encounters have never announced;
that was deliberate in #133 and is worth revisiting now that they are the odd
ones out.

Nothing else may write the session as a side effect, and two paths used to.
`QuestFlowStarter` and `QuestGeneratorPanel` forced `dmMode = "prep"` so a
freshly created flow landed on its overview — so improvising a quest at the
table stopped the broadcast. `?mode=run` forced `dmMode = "play"`, so opening a
chain from the dashboard *started* one. Both name a surface now (`?view=` and
`runRequested`), and `dmMode` is read-only, so neither can recur.

## Telling the DM

The whole teaching budget is spent at the boundary. Starting a session is the
one moment a DM will read four lines, so a dismissible sheet enumerates exactly
what changes, once. Nowhere else in the interface lists the five, because
nowhere else is the moment they become true.

The resting control reads **Start session**. While live it is a rail carrying a
pulse, elapsed time, and **End session**.

## Telling the table

`sendCampaignAnnouncement` exists and `SessionScheduleDialog` already posts 📅 messages
to campaign chat. A session-start announcement lands where the consequence
lands, which makes it the strongest available confirmation that broadcasting is
on — and it closes the loop with the dates players confirm in
planned sessions (`campaign_sessions` rows with a `scheduled_on`, #1437).

Two ways, and they answer different questions.

`sendCampaignAnnouncement` posts **"⚔️ The session begins."** on start — from
the chrome control or from **Start fight** with no session running, since both begin a session. It lands
where the consequence lands: every NPC revealed from then on posts into the
same chat, so the message explaining the evening sits directly above them. It
is also the strongest confirmation the DM gets that broadcasting is on, because
it is visible to the people it affects. Re-starting an already-running session
does not repeat it, and a failure to announce never fails the start.

A message scrolls away, though, so it cannot answer *"is the DM running the
game right now, or prepping?"* for a player who joined late or reopened the
app. `get_player_session_state` does: a `SECURITY DEFINER` reader gated on
`private.is_campaign_member`, returning **strictly less than the row** —
`is_running`, `started_at` and the session's number and title, never `user_id`
or `ended_at` — and nothing at all once the session ends. The DM-only policy on the table is unchanged; this
is a projection beside it, the way `get_player_encounter_state` is.

The portal shows it as a quiet "Session live" in the header, deliberately not a
control: a player can do nothing with it except know it. It yields to the
live-encounter pill, because combat is the more urgent thing and two lit
indicators in one corner is the mistake the DM side already made once.

## Naming

Say **session**. Do not say "play mode".

`/play/*` is the player portal and `userMode: "player"` is the DM/Player lens,
whose control is `ModeToggle.vue` — which used to sit one letter from
`DmModeToggle.vue` in the same sidebar. That second toggle is gone. A DM starts
a *session*; players *play*.

## Related

- [quest-run-mode.md](quest-run-mode.md) — the cockpit a quest opens on while a session is live
- [quest-runtime-navigation.md](quest-runtime-navigation.md) — per-quest cursors, and why there are several at once
- [#759](https://github.com/irongollem/grimoire/issues/759) — the session and prep dashboards
- `context/features/npcs.md` — the reveal broadcast, the one behaviour that shipped with #133
