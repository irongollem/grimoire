---
title: Journal, Party & Live Play
section: Player Portal
section_order: 15
order: 3
summary: The player's Journal tabs (including My story, The World, Handouts and Notice Boards), the People tab, the Reliquary and the player Settings.
keywords: journal, my story, backstory, the world, handouts, notice boards, quest log, puzzles, tomes, people, ledger, npcs I met, player settings, low art, songs, keep screen awake, party, companions, people, reliquary, live encounter, initiative, settings, notifications
---

This page covers the parts of the portal built around the party and the table, rather than one player's own character: the **Journal**, the **People** tab, the live-encounter panel, the player **Reliquary**, and **Settings**.

## Journal

The tabs, each with a count badge or a dot when something is new:

- **My Journal**: private entries only the player sees, with a category filter.
- **Sessions**: the notes you have shared for each session, newest session first, each with the session's name and its date in the world.
- **My story**: the character's backstory, written together with you. It starts with the player's own **Before play** text, then the passages you have told, marked **Told by the DM**. The player can **Add to my story** with their own passages, shared with the party by default (**Share with the party**). A passage you haven't told never appears.
- **Party Journal**: entries any player has marked Shared.
- **The World**: the canon as this player may read it. **Only you know** holds truths marked for their character or faction, **What we know** holds truths known to all, and **Found out** holds the lore you have shared, with its passages in the order told.
- **Quest Log**: every quest with a beat the party has heard of or seen, grouped by status (Active, Completed, Failed). This *is* the player's quest list: there's no separate Quests tab in the nav.
- **Puzzles**: every puzzle you've shared, with hint counts. Also not a separate nav tab.
- **DM Notes**: a read-only view of the other notes you've shared with this player, everything but the session recaps. A note written during a session says which.
- **Handouts**: the Scriptorium handouts you have shared with them.
- **Notice Boards**: the notice boards you have revealed, each with a **Presenting now** chip while you are showing it to the table. Tapping a notice reads it, and **Take this notice** only works while you are presenting the board.

A journal entry has a category (Adventure Log, Clue, Discovery, Session Log, Character, Rumor, each colour-coded), an optional title, a rich-text body, an optional link to a quest/NPC/location/item/monster/encounter, and a Private/Shared toggle a player can flip any time after creating it. The **Add to journal** pad on the Hearth's **Your notes** opens a new entry with what was typed there.

**Document tomes.** Below the main tabs, a second pill row shows one tab per inventory item the party is currently carrying that has written content (a ledger, a contract). A tome appears the moment the party picks the item up and disappears the moment it leaves the inventory: it isn't something you or the player manage separately. Clicking one opens the same threaded, append-only writing surface used everywhere a document item appears; whether a player can add to it (not just read it) depends on the item's **content player-writable** flag, which you set in the [Item Vault](#vault-overview) editor.

## People (Party + shared NPCs)

Labelled **People** in the nav. Two parts: the party, and the ledger of everyone the party has met.

**Your company**: a slim strip of every character (the player's own first, marked "You") and their companions, each a small portrait with a name. Tapping one opens its card: portrait, name, class/species/level, AC, conditions, and HP: a number with a bar if HP visibility is set to "strategic" for that character or it's the viewer's own, otherwise an immersive label (Healthy/Hurt/Wounded/Bloodied/Dead). Companions (familiars, mounts, animal companions…) sit beside their owner, with an "Elsewhere" badge if the owner has benched them.

**A player can manage their own companions here**: a "+" at the end of *Your company* opens the same form you use, locked to their own character as owner. Clicking a companion they own opens an editable lightbox (HP steppers, condition add/remove, a Joining/Elsewhere toggle, Edit, and confirm-guarded Delete; a Pet has only Edit and Delete, since nobody commands a pet and it never fights); a companion owned by someone else opens a plain read-only view.

**New to you**: someone you have just shared with this character arrives face down, on an ornate card with "Someone new" and where they met. The player taps to turn it over and meet them. When you reveal a disguised NPC's true self, their card waits face up as the face the party knew and turns to the truth ("You knew them as…"), once for each player. Nobody waiting here is in the ledger yet, so it never spoils the moment.

When you reveal a person or a place to a player, the People and Atlas tabs and the Hearth's New for you list light a dot for them until they open it.

**The ledger**: one line per person: portrait, name ("???" if you haven't shared it), species and occupation, how they regard the party, and a status only when it isn't "alive" (the dead are struck through, their portrait greyed). **Search people…** finds someone by name. Players sort with the sort control (their own star rating is the default, or when they met each person, place, or name) and filter by relationship, status (Alive, Dead, Missing, Unknown) and place under **Sort and filter**; **Clear** resets them. **Ledger** and **Portraits** switch the same people between lines and cards. Tapping someone opens their page: what they know, the **connection** you wrote for this character on the NPC's **With the party** tab (only when you wrote one), and the player's own notes. On a tablet in landscape the ledger and the person's page sit side by side.

## Live Encounter panel

When you start a fight during a session, a pulsing **Live** button appears in the player's top bar and the encounter panel shows initiative, turns, health, the battle map and companions. It has its own page: see [Fights on Your Phone](#fights-on-your-phone).

## Reliquary (rules reference)

Five tabs: **Reference** (the quick-reference tables), **Compendium** (the same rules browser you use), **Codex** (species, backgrounds, classes and subclasses), **House Rules** (only the custom rules you've marked **Visible to Players**), and **Licenses** (attribution: the same page you see, because the notices have to reach everyone who sees the content). Players can't create or edit anything here.

## Settings

Reached from the hamburger menu. Sections, top to bottom:

- **Display Name**: how the player appears to you and the rest of the party. Each campaign keeps its own.
- **Install App**: install prompt, so the portal sits on the home screen like an app.
- **Songs**: the music you have shared with the table, as big picture buttons anyone can tap.
- **My Character**: claim or switch their linked character, or create a new one.
- **Upcoming Sessions** and **Session Availability**: the player's answer to your proposed session dates.
- **Calendar Subscription**: an iCal feed URL that includes both confirmed and tentatively-proposed sessions.
- **Navigation**: drag-to-reorder the tabs, one order for every screen (a phone's bar takes the first 4, a tablet's bar or side rail the first 7, a laptop's sidebar keeps the order within each group); **Reset to default** puts back the order that follows the character; with a keyboard, the up and down arrow keys move the tab whose handle has focus.
- **Email Notifications**: **Session date proposals** (not shown for a child account). Things you share during play show up in the app, not by email.
- **Combat Notifications**: **Turn audio cue**, **Dice roll sounds** and **Workshop sounds** toggles.
- **Dice**: **Dice source**, where rolls come from (the built-in digital roller, or a physical-dice entry mode).
- **Appearance**: your own theme. **Follow campaign** uses the look your DM chose; or pick any of the same themes your DM can choose from. Your pick applies at tables you play at; a campaign you run keeps the theme you chose for it. There is also a chat-timestamp locale override under **Timestamps**.
- **Screen**: **Keep screen awake** keeps the device from sleeping during long sessions, where the device allows it.
- **App**: **Reload app** if the app looks stuck or stale.
- **Pictures**: **Show AI labels** (turning them off hides them on this player's screen only) and **Low art**, which swaps pictures in lists and sheets for text. Maps, Book Nooks, handouts and the gallery are not affected.
- **Account**: **Manage account & billing →** goes to the account page.

## Tips

> Quest Log and Puzzles are **tabs inside Journal**, not their own nav items: if a player says they "can't find their quests", point them at Journal, not the nav.

- **A dormant objective never appears in a player's Quest Log**, and a failed one stays visible marked failed rather than disappearing, both by design, not a bug if a player asks why a quest "lost" something.
- **Document tomes are entirely derived** from what's currently in the party's inventory: you never add or remove a tome directly.

## Related

- [Player Portal: Overview](#player-portal-overview): navigation and how the portal is organised.
- [Character, Inventory & Spells](#character-inventory-spells): the character-specific surfaces.
- [Quest Log](#quest-log) and [NPC Visibility Controls](#npc-visibility-controls): where you control what shows up here.
