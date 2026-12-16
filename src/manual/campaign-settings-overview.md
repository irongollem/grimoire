---
title: Campaign Settings
section: Campaign & Account
section_order: 16
order: 0
summary: Where campaign-wide configuration lives: details, members, rules, classes, species, and AI.
keywords: campaign settings, members, invites, rules, classes, species, ai, ruleset, edition
---

Campaign Settings is where every setting that applies to the whole campaign (rather than to one NPC, quest, or location) lives, organized into tabs. Open it with the gear beside the campaign name (at the top of the sidebar, and in the **All sections** sheet on a phone or tablet), or go straight to `/campaign/settings`. It's DM-only: players are blocked from this route entirely.

This page covers the tabs you'll use most: **Details**, **Members & Invites**, **Rules**, **Travel**, **Classes**, **Species**, and **AI**. The more occasional, administrative tabs (**Spotify**, **Backup**, **World Bundle**, and **Danger Zone**) are covered on [Campaign Settings: Backup, Sharing & Danger Zone](#campaign-settings-backup-sharing-danger-zone). Connecting an external AI assistant (Claude, etc.) to *read* your campaign by conversation is a different tab, **AI Connections**, covered on its own page: [Connecting an AI Assistant](#connecting-an-ai-assistant).

## Key ideas

- **Tab**: switch tabs with the sidebar list (desktop) or the horizontal scroller (phone). The current tab is reflected in the page's address, so a link to one specific tab can be bookmarked or shared.
- **Active campaign**: every tab edits whichever campaign is currently selected in the sidebar switcher. Switch campaigns first if you meant a different one.

## Campaign details

The **Details** tab holds the campaign's core identity and table-wide toggles.

1. **Name**: the campaign's display name.
2. **World and calendar**: the world's name (Greyhawk, Eberron, your own), how it keeps time, today's date and its weather. They save themselves, and they are the same fields you find in **Canon** (the world under **Premise and tone**, the rest under **How the world works**): change one and it changes in both places. Populating from a setting is in **Canon** only. See [Calendar System](#calendar-system).
3. **Theme**: pick one of the available visual themes; each option previews its background, primary, and card colors as three swatches.
4. **Health Visibility**: controls how HP is shown to players:
   - **Strategic**: HP bars and labels for everyone; exact numbers for player characters only.
   - **Immersive**: player characters show a bar only (no numbers); monsters show status words only.
   - **Unknown**: no health information shown for anything that isn't a player character.
5. **Immersive Rolls**: when on, Stealth, Investigation, and Insight-style checks show only flavor text in chat; the full numeric result is whispered to the DM only, so the player never sees their own roll's outcome.
6. **Map memory**: how much of the map your players keep once they have seen it.
   - **Remembered** (the default): what the party has seen stays on the map, shaded a little where they cannot see right now.
   - **Strict**: the map shows only what the party can see right now, plus anything you reveal by hand.
7. **Sight**: whose eyes a player's phone looks through.
   - **Shared by the party** (the default): every screen shows what any character can see. Best when everyone sits at one table.
   - **Each their own**: a player's phone shows only what their own character can see. Best for online play. The table screen on your TV always shows the whole party.
8. **Show VTT tokens to players**: when off, the player-facing battle map shows only the map and fog of war, with no character or monster tokens. Use this for in-person sessions run with physical minis or theater of the mind; your own DM view is unaffected either way.
9. Click **Save Changes**.

## Managing members and invites

The **Members & Invites** tab combines the member list and invite-link management on one screen.

**Member list:**

1. Every member shows as a row with an avatar initial, a **DM**/**player** role badge, and a green (online) or grey (offline) presence dot.
2. For players, a **Character** combobox assigns them a party member: it only offers characters not already assigned to someone else.
3. Click the person-remove icon on a player's row, then confirm, to remove them from the campaign. They can rejoin later via a new invite link. Any character they owned is **detached** back to their own personal pool automatically: nothing is deleted.
4. A **Characters without a player** section lists any party member left behind by a removed player. Claimed characters (owned by a real account) can only be **detached** back to their owner's pool; unclaimed, DM-managed ones can be fully **removed**.

**Invite Links (below the member list):**

1. Fill in the optional **Label**, **Expires**, and **Max uses** fields as needed, then click **Generate Link**.
2. Each invite shows its use count, expiry, and an **Expired** flag once past its date. Click **Copy** to copy the join URL (`<your-domain>/join/<token>`) to your clipboard.
3. Click the trash icon to **revoke** an invite immediately: it stops working right away.

## Scheduling sessions

Scheduling is not a Campaign Settings tab. It lives on the **Sessions** page, which lists what is coming under **Upcoming**.

1. Press **Schedule a session** in the page header, pick a day and time, a **Title**, an optional **Number** and notes, a **Length (hours)** and **At least** (the minimum attendance). Choose whether to ask the party (**Propose**) or settle it (**Confirm**), then press **Schedule**. This immediately posts a 📅 announcement in campaign chat and emails every player who hasn't opted out of session emails.
2. Each scheduled session shows a live availability count (`n/total`) and, on its own page, **Who is coming** with each member's answer.
3. Press **Confirm** on a proposed session once enough players can make it. Press **Edit this session** to change its title, time or length, or **Cancel session** to delete it.
4. **Rhythm** in the page header holds your regular evenings and the **Calendar Subscription** box:
   - **Subscribe in Calendar App** opens a `webcal://` link that keeps your calendar app updated automatically: confirmed sessions as normal events, proposed ones as tentative entries that leave the evening free.
   - **Download .ics** saves a one-off snapshot that will not update itself.
   - **Regenerate URL** (DM only) issues a fresh subscription link. This breaks every existing subscription: everyone has to re-subscribe.

See [Regular evenings and absences](#regular-evenings-and-absences) for the rhythm itself.

## Toggling optional rules

The **Rules** tab has two parts, the game system and the optional rules.

**Game system**: the system this table plays by. You choose it when you create the campaign (**GAME SYSTEM** on the **New Campaign** form) between **D&D 5e (2014)**, **D&D 5e (2024)** and **Generic**. The system sets the character sheets, creatures, items, rests and encounter rules, and which edition's books the campaign reads.

- **Switching between the two 5e editions**: on the **Rules** tab, choose the other edition. Changing it changes no character: each keeps the edition it was built with and keeps its seat. Characters built for the other edition are listed below the picker, so you can see who is out of step.
- **Allow both editions**: **On**, characters of either edition may join and stay as they are. **Off**, a character built with the other edition is asked to bring a converted copy. The same choice is offered as **Allow characters built for...** when you create the campaign.
- **Generic cannot be changed.** **Generic** is for any other system: the world, quests, maps and story tools, with no rules system's sheets or stat blocks. It does not swap with 5e in either direction, so the Rules tab just says it was chosen when the campaign was created.

### A Generic campaign

Anything that exists only for a rules system is hidden in a Generic campaign, so it opens as a world-building and story tool. These are not in the sidebar:

- **Encounters**, **Party**, the **Table**, and **Character Sheet**, because there are no characters to build or fight with.
- In **Library**: **Reliquary**, **Bestiary**, **Spellbook**, **Item Vault** and **Character Codex**.

In the same way, **Campaign Settings** drops the **Classes** and **Species** tabs, and the **Rules** tab has no optional rules to toggle. Dice roll as plain dice, with no advantage or disadvantage. Quests, the Atlas and maps, NPCs, factions, notes, the calendar, sessions, the soundboard and chat all work as in any campaign. A Generic campaign starts with a single coin you can rename or add to in **Canon**, under **How the world works**. Characters built for 5e cannot join a Generic table, and no conversion is offered.

**Optional rules**: a toggle per rule. Enabled rules become visible to players in the Rules Reliquary. Some rules expose extra numeric fields (like a turn duration) once switched on. The full list:

| Rule | What it does | Default |
| --- | --- | --- |
| Turn Timer | Puts a countdown on each combatant's turn in the encounter runner (DM sets the seconds). It's a soft nudge: it never force-ends a turn. | Off |
| Random Initiative Each Round | Re-rolls and re-sorts initiative at the start of every round instead of once per fight. | Off |
| Ignore Multiclass Prerequisites | Waives the PHB ability-score minimums for multiclassing. | Off |
| Optional Class Features | For 2014 characters: lets a character swap a class feature for an optional one you add in the Codex (an ability that replaces another of its class, e.g. Primal Awareness for Primeval Awareness), at Level Up or later from the Features tab of the sheet. | Off |
| Experience Points | Switches from milestone leveling (the Levels card on the Party page) to tracked XP: a won fight shares the defeated foes' XP among the characters in it, and Level up on the Party page shows you who has earned a level. | Off |
| Awareness Rolls | Rolls a secret Perception d20 for each character when a session starts and keeps it until a Perception check is due. The DM sees it beside passive Perception; players never do. See [Party Tracker](#party-tracker). | Off |
| **Crafting** | Turns on the **Workshop**: players gather recipes and craft items between sessions. See [Workshop Overview](#workshop-overview). | **On** |
| **The Interlude** | Turns on downtime draws and activity cards between sessions. See [The Interlude: Downtime](#the-interlude-downtime). | **On** |
| Encumbrance | The variant rule: a heavy pack slows a character (10 ft past 5 x Strength, 20 ft past 10 x Strength, none over capacity) and, from 10 x Strength, gives disadvantage on Strength, Dexterity and Constitution checks, weapon attacks and saves. It reaches every roll and speed, with the reason named, and only then does the Inventory show the burden. Characters only. | Off |
| Flanking | A creature has advantage on melee attacks against an enemy when an ally of its stands on the opposite side. On a map with places it applies by itself and the roll names the ally; with no map, the attack's roll prompt offers it as a tick. Monsters flank too, and the AI looks for a flanking square. | Off |
| Massive Damage | In a fight, one hit for half a creature's hit point maximum or more (the whole hit, not two small ones) that does not drop it to 0 adds a waiting "Massive damage" card: a Constitution save, DC 15, and a note to roll the System Shock effect. | Off |
| Morale | In a fight, a monster or NPC on the opposition that first drops below half its hit points, or whose side loses a creature, adds a waiting "Morale" card with a Wisdom save, DC 10. Each creature is asked once for each cause, several friends share one card, and the undead, constructs, mindless creatures and those that cannot be frightened are left out. | Off |
| Lingering Injuries | In a fight, a character who takes a critical hit's damage or drops to 0 hit points adds a waiting "Lingering injury" card (one per blow) with a note to roll on your table's injuries. | Off |
| Slow Natural Healing | A long rest gives no hit points by itself. Its dialog offers the hit dice roll of a short rest instead, and heals only what the dice gave. See [Character, Inventory & Spells](#character-inventory-spells). | Off |

**Crafting** and **The Interlude** are the two rules on by default: they gate the **Workshop** and **Interlude** items in the sidebar nav respectively. Turn either off here to hide that nav item and its data from players for this campaign.

## Setting the campaign's coins

The **Coins** part of **Canon**, under **How the world works**, lists the coins your table uses. A new campaign starts with the D&D coins (platinum, gold, electrum, silver, copper); change them to your own homebrew coins, or to dollars or credits for another kind of game.

- **Each coin** has a name, a short name (shown everywhere: "5 gp"), a worth counted in your smallest coin, a colour, and **Used for change**: whether it is handed back as change when someone pays (D&D's electrum is not).
- **Exactly one coin is worth 1.** It is the smallest coin, and every other coin's worth is counted in it.
- **Default coin**: a price written as just a number ("50") is read in this coin.
- **Removing a coin** converts what everyone holds of it into the remaining coins, by worth: purses, unsent loot, loot tables, encounter coin pools and chat history. Grimoire asks before it does.
- **Renaming a coin** or changing its colour keeps everyone's coins as they are.
- **Reset to D&D 5e coins** puts the standard set back (it still needs **Save**).

Payments make change: paying 1 gp with only a platinum piece takes the platinum and hands back 9 gp.

## Choosing available classes and species

The **Classes** and **Species** tabs each list every reference class/species with a checkbox, plus any campaign-exclusive custom ones (shown separately, always available, and not toggleable). Uncheck an entry to hide it from the party-member class/species picker; click **Enable all** to clear every hidden entry at once. Custom classes and campaign-only species you've created are always available regardless of these toggles.

## AI setup

The **AI** tab sets how much AI this campaign uses. It is separate from the **AI Connections** tab, which is about letting an *external* AI client read your data (see [Connecting an AI Assistant](#connecting-an-ai-assistant)).

1. Move the **AI in this campaign** slider:
   - **No AI**: nothing of the campaign is sent to an AI provider.
   - **Smart search only**: finds things by meaning and checks your imports. Nothing is written for you.
   - **Everything**: Grimoire also writes, paints, composes and speaks for you. The first time your account chooses it, a notice explains what that means before it takes effect.
2. **Hide AI art on my screen**, under the slider, hides AI-made pictures for you only. It takes effect at once.
3. On **Pro**, more options appear:
   - **Generation** (at **Everything**): choose **Quick** or **Detailed** images, with the estimated credit cost per image. Which model writes and draws is Grimoire's choice and isn't shown.
   - **Your AI Usage** (at **Everything**): your total generations and credits spent.
   - **Chronicler Promotion**: an opt-in checkbox allowing Grimoire to feature your campaign's AI-generated Chronicler scene images in its gallery or marketing. Off by default; your campaign name, notes, and player data are never shared either way.
4. Click **Save**.

A campaign that has not chosen yet is asked when you open it, and behaves as **Smart search only** until then. If you had switched AI off before there were three stops, you are asked once more, starting on **Smart search only**. See [AI Generation & Credits](#ai-generation-credits).

## Showing presentations on the Table screen

When you **Present to the table** (a person, a place, a handout or a notice board), it appears on the phones of the players who already have it. Turn on **Show what I present on the Table screen** in the Details tab to put it on the Table screen as well, for a TV the whole room can see. It only shows what the whole party may see, a running fight always comes first, and it goes away when you press **Stop**. It is off until you turn it on.

## What your players see

Players never see Campaign Settings: the route is DM-only. They do see the *effects* of some tabs: enabled optional rules appear in their Rules Reliquary, scheduled sessions and confirmations show up in their calendar/chat, and a changed theme changes the whole app's look for everyone in the campaign.

## Tips

> Choosing how images are made is Pro-only. Free campaigns still generate with AI at **Everything**, paid in credits.

> What the AI writes and paints follows your campaign's Premise and tone, which you set in the **Canon**, on every plan.

- Removing a player never deletes their character: it detaches back to their own personal pool, ready to bring into another campaign.
- Regenerating the calendar's `.ics` URL breaks every subscription that already exists; only do it if you have to.
- Disabling an optional rule doesn't erase data tied to it: it just hides the feature and its nav item from players again.

## Related

- [Campaign Settings: Backup, Sharing & Danger Zone](#campaign-settings-backup-sharing-danger-zone)
- [Connecting an AI Assistant](#connecting-an-ai-assistant)
- [Billing & Subscription](#billing-subscription)
- [Workshop Overview](#workshop-overview)
- [The Interlude: Downtime](#the-interlude-downtime)
- [Inviting Players](#inviting-players)
- [AI Generation & Credits](#ai-generation-credits)
