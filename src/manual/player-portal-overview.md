---
title: "Player Portal: Overview"
section: Player Portal
section_order: 15
order: 0
summary: What the player portal is, how players join it, how it's laid out, and what stays hidden from them by default.
keywords: player, portal, overview, familiar, trinket, backstory hook, name generator, roll a table, cmd+j, ctrl+j, hearth, bottom bar, sidebar, search, tabs, more sheet, where is, players can't see, what players see, hall of the fallen, world web, visibility, share, real time, sync, navigation, invite, join, preview
---

The Player Portal is a completely separate interface from the app you use as DM: not a stripped-down copy of your screens, but its own mobile-first client built around what a player needs at the table. Players are taken there automatically the moment they sign in, and they can never reach your DM screens: typing the address of one just sends them back to their own.

## Key ideas

| Term | Meaning |
| --- | --- |
| **Player** | An account that has joined a campaign in the player role. |
| **Linked character** | The party member row a player's account currently controls. A player can own several (see Champions), but only one is active at a time. |
| **Share** | The unit of control you have: almost nothing is visible in the portal until you explicitly mark it shared, per entity. |

## How players join

You generate an invite link in **Campaign Settings → Invites**: links carry a role (currently always player), an optional label, an expiry date, and a maximum use count. A player who opens the link signs up or signs in, and Grimoire validates the token, adds them as a member of the campaign, and drops them straight into the portal. See [Inviting Players](#inviting-players) for the full walkthrough of generating and managing those links.

A player with no campaign membership at all (they haven't joined anything yet) sees **Home**: the cross-campaign character pool, their campaign list, and a box for an invite link or code, with a link to the **Hall of the Fallen** once a character has fallen. There are no tabs and no Search until they are in a campaign; every other page has a back button to Home, and **New campaign**, **Settings** and **Reload to update** are in the hamburger menu.

## Navigation

The portal is built for a phone and follows the screen it is on. A player's own tabs appear as:

- a **bottom bar** on a phone or a tablet held upright, with **4 tabs on a phone** and **7 on a tablet**;
- a **rail** down the left on a tablet held sideways, with the first 7 tabs;
- a **sidebar** on a laptop, with every tab grouped (Play, World, Rules, Between sessions), **Home**, **Hall of the Fallen** and **Settings** at the foot, and the campaign switcher at the top. It folds to icons with its button or **⌘\\** / **Ctrl+\\**.

On the bar and the rail, anything past those slots is in a **More** sheet. Players can drag-reorder their tabs in Settings; the one order serves all three, and the sidebar keeps it within each group.

**Search** finds a player's own things by name: their features, spells and inventory, the party stash, their journal and the Party Journal, DM notes, quests and handouts, the rules (deities and feats included) and the creatures they have discovered, and the portal's pages. It is the magnifying glass in the top bar on a phone, **Search** at the foot of the rail, the **Search** box in the sidebar, and **⌘K** / **Ctrl+K** on a keyboard. It only ever finds what that player may see.

Which tabs come first depends on the character: one with spell slots gets Hearth, Character, Spellbook and Inventory on a phone, everyone else Hearth, Character, Inventory and Journal. A player who has reordered keeps their own order, and **Reset to default** in Settings returns to this one. The number on **Hearth** counts new handouts, a rest your DM has called and, while a session runs, loot still up for grabs.

The full set of tabs. A tab is hidden entirely if you've switched off its optional rule or if the campaign's game system doesn't offer it:

| Tab | What it's for |
| --- | --- |
| Hearth | The player's home: everything they need at a glance, before and during a game (below) |
| Character | The active character sheet |
| Spellbook | Prepared/known spells, slots, browsing |
| Journal | Personal journal, the character's story, The World, Quest Log, Puzzles, DM Notes, Handouts, Notice Boards, document tomes |
| Inventory | Gear, paper doll, coin purse, containers |
| Calendar | Read-only campaign date + timeline |
| People | Other party members + NPCs you've shared |
| Hall of the Fallen | The memorial wall for characters who have died or retired. It stays reachable even with no active campaign |
| Workshop | DM-shared crafting recipes, hidden unless the **Crafting** rule is on |
| Interlude | Downtime draws, hidden unless **The Interlude** rule is on |
| Atlas | A map of the places you've been shown: see [The Atlas](#player-portal-the-atlas) |
| Bestiary | Discovered monsters, Wild Forms |
| Reliquary | Reference, Compendium, Codex, House Rules, Licenses |
| Factions | Shared factions |
| World web | What the character knows of the ties between people, places and powers |
| Home | Cross-campaign character pool + campaign switcher |

On the bar and the rail, **More** opens a sheet with every tab that doesn't fit, a button for the current campaign that opens the list of campaigns (each with the character played there; switch, join with an invite link, or create), and **Reload to update** when a new version is waiting. A **hamburger menu** (top right) holds a light/dark mode toggle, **Settings**, **Join our Discord** (when your instance has one), **Report a bug**, and **Sign Out**. A **chat bubble** icon opens Campaign Chat over the current page; a **dice** icon is a built-in roller always in reach.

A few surfaces aren't tabs at all. They're reached from inside another page: **Champions** ("My Characters" on the character sheet), **Character Sheet export** ("Export Sheet" on the character sheet), and the **Level-Up wizard** (from Champions or the character sheet). See [Character, Inventory & Spells](#character-inventory-spells).

## The player's Familiar

The Familiar is a small shelf of things to roll for a character. It is there in any campaign, whatever the DM's AI setting. It asks no AI, costs no credits and saves nothing on its own.

Open it:

- on a phone, from **More**, with the **Familiar** button above the tabs;
- on a tablet held upright, with the **Familiar** button beside Search in the top bar;
- on a tablet held sideways, with **Familiar** above Search on the rail;
- on a laptop, with **Familiar** under Search in the sidebar. Where Chat is open in the panel on the right, **Familiar** is a tab of that panel too;
- with a keyboard, with **⌘J** / **Ctrl+J**;
- while making or editing a character, with the die beside **Character Name**, which goes straight to names.

It holds:

- **Name**: names built from your campaign's cultures. Copy one, or press **Use this name** while a character form is open.
- **Trinket**: something from your pocket.
- **Backstory hook**: a past, a debt, a secret. Copy it, or press **Add to backstory** while a character form is open.
- **Roll a table**: only the tables your DM shares. Your DM chooses which tables you can roll.

## Hearth: the player's home

**Hearth** is where a player lands when they sign in or join, and the first tab of their nav. It answers what a player wants to know at a glance, and it changes on its own when you start and end a session; the player never switches it.

**Between sessions** it shows:

- **While you were away**: if someone looked after the character, who did and a short account of what was rolled for it. See [Looking After Someone's Character](#looking-after-someone-s-character).
- **Your DM asks…**: any question you have put to the table. The player taps a picture card, or rolls, to answer.
- **In the realm**: today's in-game date and the current tenday (or week), with days that have a shared event marked, and the next two events.
- **Their character**: portrait, level and class, hit points, AC, speed, initiative and passive Perception, any conditions and the spell slots left. A tap away from the full sheet.
- **Next session**: the next date on the schedule, how many players are coming, and their own **I'm in** / **Can't make it** answer, right there.
- **A level to spend**: appears when you have given a character a level and they haven't chosen what it brings yet, with a button straight into the level-up.
- **New for you**: people, places, handouts, quests, puzzles and notes you've shared that they haven't opened yet, each with a small picture where there is one and the day it arrived ("Person, Thursday"). It reads the same "unread" as the red dot on the Journal tab, so the two always agree.
- **Your quests**: each active quest with what is happening on it right now.
- **Your notes**: the notes and journal entries they wrote most recently, with a pad to jot something down and **Add to journal**.

**While a session is running** it becomes the table view, in the order of a turn:

- A slim oxblood line names the session. In a fight it has a **Join the fight** button and says where their character stands: the round, and whether it's their turn, their turn is next, or who they're up after (a monster you've hidden is never named). If their character has no initiative yet, it asks them to roll, even after the first round has begun.
- **Waiting for you**: a rest you called for the party, handouts you've just shared, and any loot drop, chest or offer from this session that is still up for grabs. A loot drop is claimed right there (**Take**, or **Need**, **Greed** and **Pass** when you use that rule), and a chest or an offer has **To the drop**, which opens the chat at it.
- **Vitals**: big hit points (the maximum counts what your features and gear add, such as Dwarven Toughness or Tough; hover it to see how) with **− Damage** and **+ Heal** beside them. Either opens a box for the amount, with temporary hit points in it too. Under that are AC, initiative, speed and passive Perception, conditions, and **Roll with** for advantage or disadvantage. **Full character sheet** at the bottom opens the rest. Speed is the number the character really moves at: features, worn armor and conditions are counted in it, and a second small line names any flying, swimming, climbing or burrowing speed.
- **Attacks**: tap **Attack**, **Throw** or the damage button to roll straight from here. The same rows as the Combat tab.
- **Features**: what has uses to spend or can be switched on, such as Second Wind or Rage, with a ring for each use. Dice and points spent as the player chooses, such as a Battle Master's Superiority Dice, have a **Use** button too.
- **Spellcasting**: what they're concentrating on and their slots, tap to spend. Hidden for characters without either.
- **Checks**: folded. Tap **Checks, saves and skills** to open the six abilities, their saves and all eighteen skills. Tap one to roll it, or hold it to roll with advantage or disadvantage.
- **Right now**: the quest step the party is on.
- **Session notes**: a note for this session that saves itself as they type, private unless they tick **Share with DM**.
- **While you're away** and **Your DM asks…** appear here as well when they apply.

On a tablet held sideways these stand in three columns: what is waiting, then how you are, then what you can do. With a fight open beside the page there are two: attacks, features and spellcasting, then vitals, what is waiting, checks and the session note. **Right now** comes back when the fight panel is closed.

When you call a rest for the party, each player gets a card on their Hearth, also between sessions: what comes back and their hit dice, with **Spend a hit die** and **Done resting**.

Tapping the campaign name at the top of the Hearth switches campaigns.

A player with no character yet gets a welcome instead: make a character (or claim one you prepared), answer the first session date, and a list of what will gather on Hearth once you start sharing.

## When something is revealed while they are playing

If a player has the app open when you reveal a person, a place, a handout, a quest or anything else, a small card slides up at the bottom of their screen ("You met Mira Vance") with a link to read about it. It stays until they touch it, and closing it doesn't mark the thing as read: it still waits on their Hearth and the red dots. If several things arrive together they gather into one card ("3 people, 1 place") with a link for each.

When you give a character a level, the player sees "You've gained a level": a full screen on a phone, a window on a tablet or laptop. **Choose what it brings** takes them to the level-up; **Later** puts it off and it waits on the character sheet and the Hearth. Someone who wasn't in the app gets no pop-ups; they find it all on the Hearth when they come back. When you play a character yourself, none of this pops up for you.

## Real-time sync

Everything you share syncs live over Supabase Realtime. Reveal a hint, edit an NPC's status, or drop loot to chat, and it appears on a connected player's device without a refresh. During a live encounter, HP changes, condition updates, monster reveals, and turn notifications all land the same way: see [Journal, Party & Live Play](#journal-party-live-play).

## What you control

Almost nothing in the portal is visible by default. You share content per entity, and often per field:

- **NPCs**: visible-to list, plus which individual fields (portrait, name, status…) show.
- **Quests**: visible-to list; objectives and references are gated per row.
- **Locations**: visible-to list, with description, NPC list, store inventory, and map each toggled independently.
- **Factions**: visible-to list; members of a faction auto-see it.
- **Monsters**: revealed per player on discovery; stat block visibility is separate from discovery itself.
- **Puzzles**: a share toggle, plus hints revealed one at a time.
- **Recipes**: revealed per player.
- **Session notes**: a per-note list of which players can see it.

Each of those controls lives on the owning feature's own manual page (NPCs, Quests, Atlas, and so on): this section covers the portal itself, not each feature's visibility toggle.

## Related

- [Inviting Players](#inviting-players): generating and managing invite links.
- [Character, Inventory & Spells](#character-inventory-spells): the character sheet, inventory, and spell management surfaces.
- [Journal, Party & Live Play](#journal-party-live-play): journal, party view, Reliquary, and the live encounter panel.
