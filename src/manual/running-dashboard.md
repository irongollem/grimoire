---
title: Dashboard
section: Running the Table
section_order: 1
order: 0
summary: The campaign's home screen: a board of widgets that rearranges itself between prep and the table, and that you can rearrange yourself.
keywords: dashboard, home, home screen, widgets, customize, rearrange, layout, add widget, remove widget, prep, at the table, session, widget catalog, reset, weather, party, quests, initiative, dice roller
---

Use the Dashboard as your home screen and your cheat sheet at the table. It is where Grimoire lands you. It's a grid of cards ("widgets") summarising the parts of your campaign you check most (quests in progress, party HP, what still needs prepping, what happened last session), and it is the first thing you see when you open the app (**Run → Dashboard** in the sidebar, or just `/`).

On a phone or tablet the top bar titles the dashboard by its surface, **At the table** or **Prep**, rather than "Campaign Dashboard".

## Key ideas

| Term | Meaning |
| --- | --- |
| Surface | Which of two boards you're looking at: **Prep** (what needs work before the table sits down) or **At the table** (what matters while you're running it). The dashboard switches automatically when you start or end a session, and you can override it manually. |
| Widget | One card on the board: Party, Quests, Recent NPCs, a dice roller, and so on. Over 30 exist; only a handful show by default. Some hide themselves until they have something to show. |
| Layout | Your personal arrangement of widgets: which ones you've added, their size, and their order. Saved per campaign, so it follows you between devices. |
| Customize mode | The editing state where you can add, remove, resize and reorder widgets. |

## Switching surfaces

The dashboard normally shows **Prep** while no session is running and **At the table** while one is. That's the point of the switch: starting a session changes what's in front of you, not just a status somewhere in the chrome.

1. Use the **Prep** / **At the table** toggle near the top of the page to look at the other surface without changing what's actually running (useful mid-session if you want to check what still needs prepping for next time).
2. Switching back to whichever side your session state would have picked anyway clears the override, so the page doesn't get stuck showing the wrong surface for the rest of the evening.

## Customizing your board

1. Click **Customize** in the page header. The button becomes **Done**.
2. Every widget gets a small control pill in its top-right corner:
   - A **grip** handle: drag it to reorder, or focus it and use the arrow keys (works for keyboard users who can't drag).
   - A **width stepper** (only if the widget supports more than one width): narrower/wider between **Cell**, **Wide** and **Full**.
   - A **height stepper** (only if the widget supports more than one height): shorter/taller, in half-card steps.
   - A **settings gear** (configurable widgets only, see below): opens that widget's own options.
   - A **remove** control: moves the widget to the shelf. Nothing is deleted; you can add it back any time.
3. To add a widget, use the **Add a widget…** search box in the header: type to search, pick one, and it's added to the board immediately. Widgets you haven't added before are marked **New**.
4. Click **Pack** to let a later small widget slide up into a gap a taller one left behind, instead of leaving holes in the grid. Off by default, so your arrangement never silently reorders itself.
5. Click **Done** when you're finished. Every change during Customize mode saves itself as you make it: there's no separate save step.

Widgets are inert while you're customizing (clicking one won't navigate away) so you can rearrange without accidentally leaving the page.

## Configuring a widget

A few widgets (the DM screen card, roll-a-table, and the rule tracker) can show one of several things depending on which instance you want. Click the **settings gear** on that widget's control pill to choose what it displays. Changes apply immediately: there's no separate confirm step, and closing the settings panel just closes it.

## Resetting to default

Click **Reset to default** (next to the widget picker, while customizing). Your saved layout is discarded immediately and the board returns to the built-in Prep or At the table default: no confirmation dialog, but a toast appears with an **Undo** button if you didn't mean to.

## What's on the board by default

**Prep** ships with: **Needs prep**, **To flesh out**, **Quests**, **Next session**, **Unidentified**, **Quick create**, **Party**, **Level up**, **Pinned notes**, **Campaign stats**.

**At the table** ships with: **Live encounter**, **Initiative**, **Party**, **Quests**, **Session**, **Unidentified**, **Quick create**, **Recent NPCs**, **Pinned notes**, **Campaign stats**. Initiative, Recent NPCs and Pinned notes show nothing until there is something to show.

## Using the board at the table

- **Party:** change a hero's hit points on their card: press **−** (damage) or **+** (heal) for one point, or type an amount first to apply all of it; **Temp** grants the typed amount as temporary hit points. Damaging a concentrating hero asks for their Constitution save. Damage follows the usual rules (temporary hit points first, a failed death save at 0), and a wild-shaped hero shows and loses the beast's hit points. Add, remove or step conditions and curses on the same card.
- **Live encounter:** while a fight runs, it takes you back to it. With no fight running it lets you pick an encounter and press **Start fight** (**Resume** for one already under way).
- **Names:** the name of a hero, monster, NPC or item in a widget opens a peek in Look up, so you stay on the board. Other names link to their page.

## The full widget catalog

Everything else lives on the shelf: add it from **Add a widget…** if you want it on your board. Widgets marked **self-hiding** render nothing (and don't reserve space) until they have something to show.

| Widget | What it shows |
| --- | --- |
| Needs prep | Quests with no beats, and quest beats that are not ready to run |
| To flesh out | NPCs and places with nothing written about them yet |
| Quests | Every quest, one row each, most urgent first |
| Next session | Countdown to your table's next agreed session date |
| Unidentified | Party loot still waiting to be identified |
| Party | HP, temporary HP and conditions you can change in place, plus AC and passive scores, with online presence dots |
| Level up | Give a character a level, or the whole party at once, and see who has earned one |
| Recent NPCs *(self-hiding)* | Up to 10 NPCs you've visited recently, in visit order |
| Pinned notes *(self-hiding)* | Your pinned campaign notes (up to 4) |
| Live encounter | The running fight and the way back to it, or a pick of encounters to start one |
| Campaign stats | Row of campaign totals with links, no card chrome |
| Session | The in-world game day and the party's current location |
| DM screen card *(configurable)* | One reference table from the DM Screen, your choice |
| Roll a table *(configurable)* | Rolls one of your saved roll tables in place |
| Conditions | All 16 conditions, rules text one tap away |
| Monster quick-pull | A random monster by CR band and creature type, for improvising |
| Quest consequences due | Delayed calendar events and broadcasts from your quests that are about to fire |
| Players wrote *(self-hiding)* | Shared player journal entries you haven't read yet |
| Initiative *(self-hiding)* | Round, current turn and every combatant's HP, while combat runs |
| Encounters needing prep | Encounters missing combatants, a location or a reward, each with **Start fight** (**Resume** for a fight under way) |
| Shops needing stock | Store locations with no stock, or stock nobody can see |
| Recently discovered monsters *(self-hiding)* | Monsters your party has recently met, mirroring Recent NPCs |
| Ambience *(self-hiding)* | Jumps straight to a named soundboard page |
| Rules search | Search the compendium from the board |
| Cursed items *(self-hiding)* | Loot whose curse hasn't been revealed yet |
| Recent quest activity | The beat-by-beat feed of what's happened in your quests |
| Deities *(self-hiding)* | Your pantheon's domains, alignment and symbols |
| Rule tracker *(configurable)* | A homebrew rule's stateful tracker (Sanity, Corruption, etc.), live for the party |
| Jump to… | Search notes, NPCs, monsters, spells and items without leaving the board |
| Quick create | Jot down a new NPC, quest, note, encounter or location in a small sheet, without leaving the page |
| Upcoming events | The next few in-world calendar events, with countdowns |
| Weather | Today's sky where the party is, with the moons and a five-day outlook |
| Unclaimed loot | Quest rewards computed but never handed out |
| Downtime queue | Pending downtime draws awaiting your resolution |
| Table vitals *(self-hiding)* | Spell slots, class resources and concentration across the party |
| Death saves *(self-hiding)* | Anyone at 0 HP, until they stabilize or die |
| Dice roller | Seven standard dice plus a free expression field, with advantage/disadvantage |
| Sessions | Your next session, what happened last time, sessions still missing notes, and a quick line into the session's notes |

## What your players see

Nothing. The Dashboard is DM-only: there's no player-facing equivalent, and none of its widgets are reachable from the Player Portal.

## Tips

> Rearranging costs nothing to try: every widget you remove goes to the shelf, not the trash, so there's no wrong move while customizing.

- A widget that offers only one width or height simply has no stepper for that dimension: that isn't a bug, it means the card only makes sense at one size.
- Self-hiding widgets are worth adding even if your table doesn't need them yet (Death Saves, Cursed Items, Deities): they cost nothing on a quiet night and appear the moment they're relevant.
- The board you arrange is per campaign, so switching campaigns can show you a different layout entirely.

## Related

- [Running a Session](#running-a-session): what flips the dashboard from Prep to At the table, and the Sessions log behind the Sessions widget.
- [Campaign Notes](#campaign-notes): where Pinned notes come from.
- [Party Tracker](#party-tracker): the detail view behind the Party and Table vitals widgets.
- [Quest Log](#quest-log): the detail view behind the Quests widget.
