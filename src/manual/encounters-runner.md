---
title: Encounter Runner
section: Encounters & Bestiary
section_order: 5
order: 4
summary: Run live combat with initiative tracking, HP management, conditions, AI complications, and player sync.
keywords: encounter, runner, combat, play screen, death saves, remove from the fight, players see rolls, rolls hidden, fight, initiative, roll initiative again, reroll, hp, conditions, turn, round, live, start fight, session, test run, who is here, restart, more menu, pin, side panel, sync, player, wildshape, complication, reinforcements, ai, autopilot, run this turn for me, hazard, lair, legendary, ammo, thrown, table screen, abandon, end combat, end fight
---

Use the Encounter Runner when the fight starts. It is the full-screen live combat tracker: initiative order, HP, conditions, rollable stat blocks, and real-time sync to your players' own screens, all in one place. Open it with **Start fight** on an encounter (or **Resume** for a fight you have started or shared and not ended) (`/encounters/:id/run`).

## Key ideas

| Term | Meaning |
| --- | --- |
| **Round / turn** | Standard 5e structure: the initiative order repeats each round; `Next turn` advances one combatant at a time. |
| **Reveal state** | Hidden / Unseen / Revealed: what a monster combatant shows a player, and whether it's added to their Bestiary (see [Monster Discovery](#monster-discovery)). |
| **Shared fight** | A fight your players see on their own devices. A fight started while a session runs is shared. |
| **Faction** | A combatant's team, set in the builder: decides the coloured stripe on its row. |

## The header

Every fight runs on one screen, at every width: a bar across the top, the initiative list, the map when the fight has one, and one card for whoever you have picked. The bar leads with the turn controls: **‹**, the round and **Next turn** (on a phone they sit in a bar at the foot of the screen). Beside them the heroes' portraits show who is at the table: full when their player is here, faded when they are away (a phone shows a count, such as 3/4). Tap it for the list. Next to them a chip says **Players see rolls** or **Rolls hidden**; tap it to switch (see **Rolls hidden** below). It says **Waiting for players** when none are connected and **Only you** for a test run. The rare and the destructive actions are in **More**: **Roll initiative again**, **Autopilot for monsters**, the two AI generators, and **Abandon fight…**. A **Tools** button opens the sheet with events, traps, spawning and your note, and a **Table screen** button opens the players' view. Ending the fight and saving the results has its own button, **End fight**. Below laptop width (a portrait tablet or a phone) the bar keeps one row, with **Next turn** (a phone has it at the foot), the rolls chip, **Tools** and **More**; **Look up**, **Table screen**, the **View** toggles and **End fight** are then entries under **More** (End fight still asks first). From tablet width up the screen fills the window; **Encounters** (the back button) is the way out. On a desktop the sidebar stays beside it as a narrow rail, which **»** or **⌘\\** (**Ctrl+\\**) opens.

The **i** beside the turn controls opens this page. On a tablet in portrait and on a phone it is **How the runner works** under **More**.

If starting, ending or abandoning does not reach the server, the message says what did not happen and why, and offers **Try again**.

## Starting combat

**Start fight** is the one button for this: on the Encounters list, on an encounter's page, in the editor, in the dashboard's **Encounters needing prep** widget, on the explore map when a fight is prepared in the room, and at the bottom of the **Who's in this fight?** window. It asks:

- **Heroes**: **Players roll** (they roll on their own devices) or **I roll**.
- **Surprised**: tap **Party** (the heroes and their allies), **Enemies** (everyone hostile to them), both or neither. Neutral creatures are never included. Under the 2024 rules a surprised creature rolls initiative with disadvantage; under the 2014 rules it loses its first turn.

**Start round 1** then opens the fight. Monsters, and anyone else you are rolling for, get d20 + initiative modifier; a value a player already rolled, or one you typed by hand, is never overwritten. If the players roll, a hero whose player is online is left without a number and joins the order when their roll arrives; the app rolls for heroes with no player online, or with an AI stand-in. Your answer about heroes is remembered per campaign; surprise is asked afresh each time. **Shift-click** on **Start fight** skips the questions, with nobody surprised.

**The session.** With a session running, your players see the fight. With none running, the window says **This also starts your session** and names it, filled in the same way as **Start session**. Tick **Just me, a test run** to rehearse a fight on your own: no session starts, your players see nothing, you roll for the heroes and the run leaves no trace (see **Test runs** below).

1. **Fight here** and **Start a fight** on the explore map, and **Start the fight** in the Ready check, first open **Who's in this fight?**, where you pick the creatures and then press **Start fight**. **Restart** on a fight under way asks the Start fight questions again.
2. To surprise only some creatures, mark them with the **✦?** toggle on their row during round 1.
3. A number you want to change can be typed into any row at any time. A row that is still blank also has a die button that rolls just that one.

## Test runs

A test run is a fight you can play from the first turn to **End fight** without changing anything outside the fight itself. The turns, hit points, conditions and everything else on the battlefield work as usual and are kept while the run lasts. Nothing else is written:

- **Characters and companions** keep their hit points, conditions, curses, death saves, initiative, spell slots, resources, innate uses, Wild Shape uses, gear and ammunition. The runner shows each hero's hit points and conditions as the run has them. Spell slots, resources and concentration are not counted, so a cast only rolls.
- **No XP** is awarded, and the party's place on the explore map is left as it was.
- **Nothing is posted to the chat**: no rolls, casts, event messages or thrown weapons.
- **No monster is added to a player's bestiary**, and no NPC is marked dead or revealed.
- **The map** keeps its fog, doors and explored rooms. A door you open or fog you lift shows while you are in the runner and is forgotten when you leave.

For the same reason the runner does not offer a DM ruling, or ask you to mark a fallen hero, during a test run. A ruling already waiting on a character still counts for the roll and stays on the sheet.

Starting a session during a test run changes nothing: it stays a test run to its end. To play the fight for real, choose **Restart** on the encounter page and start it again with your session.

## Initiative list

Each row is one combatant, with a round portrait that shows the form a Wild Shaped druid is in and a ring in its faction's colour. The active combatant gets a highlighted row with a **Now** tag. A long name wraps to a second line instead of being cut off. The same rows are used at every width: a short row (initiative, name, a line of conditions, HP and AC) in the narrow list beside the map or on a phone, and a full row with the condition chips and an editable HP box where there is room, such as the whole centre of a fight with no battle map. A fight with no map shows only the list, with a slim line, **No battle map for this fight · Choose a map**, above it; **Choose a map** links the fight to a place.

**Per-row controls:**

- **INIT**: editable directly.
- **Reveal toggle** (monsters only): cycles Hidden → Unseen → Revealed; see [Monster Discovery](#monster-discovery) for what each state shows players and when it shares the creature to their Bestiary.
- **HP**: on a full row, click to edit inline. For **Dmg**, **Heal**, **Critical** and **+Temp** with an amount field, click the row: the card opens with them at the top. A row flashes whenever its HP changes.
- **AC**: read-only (shows the beast's AC while a player is wildshaped).
- **Conditions**: on a full row, click a condition chip to remove it; the **+** button opens a picker to add one. A short row shows them as one line of text. Exhaustion shows as a pip-level control; **Concentration** appears as an indigo "✦" chip and clears automatically when a concentration-breaking condition lands; a **⚡** chip tracks the creature's reaction and resets every round.
- **Surprised**: a toggleable chip, available before combat and during Round 1 only; it clears itself automatically at the end of that creature's first turn.

## Turn management

- **Next turn ›** advances to the next combatant, automatically skipping dead monsters (players are never skipped). It goes to the highest in the initiative order who has not had a turn this round, so nobody acts twice and a hero who rolls late above the current turn goes next. When everyone has had a turn, the next round starts at the top. A creature that joins mid-round above the current turn waits for the next round.
- **‹** (Previous Turn) steps back, also into the previous round, so that **Next turn** brings you to where you were. It does nothing on the first turn of the fight.
- At the start of each combatant's turn, its reaction is restored and, if it has legendary actions, its pool refills.

**Roll initiative again**, under **More**, re-rolls a fight that is under way, after a question to confirm it. Grimoire rolls for everyone, heroes included, with no prompts even in physical-dice mode, and the numbers players typed or rolled are replaced. If someone has not had a turn this round, the current turn ends (with whatever happens at the end of it) and the highest of them goes next; otherwise the turn stays where it is. Nobody gets a second turn in the round.

## Acting on several combatants

Tick the box on each row you want, or hold **Shift** and click tokens on the map, or Shift-drag a box round them: the map and the list share one selection. A bar above the map damages or heals all of them by the amount you type, or adds one condition to each; it is the only place a group is changed. Setting an area down on the map selects the creatures inside it too. With an amount typed, mark who made the save and they take half, rounded down. Critical hits and resistances are not applied in bulk. A concentrating character who is hurt is asked for their save afterwards, one at a time. **Clear** drops the selection, and **Done** closes the bar. Clicking a row that is already picked does nothing.

## HP and temp HP rules

- Damage hits temp HP first; anything left over carries through to real HP.
- Temp HP doesn't stack: a new source only replaces the pool if it's larger.
- When a player character's real HP hits 0, death-save pips appear in their card's manage block (three success / three failure, clickable). They are saved as you tap them.

## Wildshape (Druid/Ranger)

1. On a player's expanded row, click **🐺 Choose Form** and pick a beast. The list follows the campaign's edition: under 2014 rules it holds the beasts the party has discovered, under 2024 rules the druid's Known Forms. Forms you pin are always on it.
2. The avatar switches to the beast's portrait, on the battle map and the party tracker too. AC is the beast's.
3. Hit points follow the edition:
   - **2014**: the druid takes the beast's hit points. Damage lands on them first; once they hit 0, the extra overflows to the character's own HP.
   - **2024**: the druid keeps their own hit points and gains temporary HP equal to their druid level (three times that for Circle of the Moon). The form ends if they drop to 0.
4. Click **Revert** to return to the character's own form, or **Change** to swap forms mid-fight. Each form costs a use; an air, earth, fire or water elemental (2014 Circle of the Moon, level 10) costs two.
5. In a form, the druid's checks, saves and skills use the beast's Strength, Dexterity and Constitution and keep their own Intelligence, Wisdom and Charisma, with their proficiencies and the beast's. A higher bonus in the beast's stat block is used (2014: only for a proficiency both have).
6. A druid who took a form on their own sheet before or during the fight arrives in it.
7. Under 2024 rules a level 20 druid with no uses left regains one when they roll initiative (Evergreen Wild Shape).

## Attacking

A player's row exposes their actual weapons and features as roll buttons: melee, ranged, and thrown attacks, plus any custom attacks they've defined. Ranged attacks consume ammunition from the character's own inventory; thrown weapons (javelin, dagger, handaxe, and the rest) leave the character's hand and drop to the ground as a recoverable item once thrown. Both only consume anything once the attack roll actually resolves: cancelling a manual dice entry spends nothing.

## Let the app run a monster's turn

On a monster or NPC with actions, **Run this turn for me** (above its action list, in the creature's card) asks the server to play that creature's turn. It picks one thing to do, moves the token on your map if the turn includes a move, makes the attack rolls itself, and posts them to the chat like any other roll. It never ends the turn: you read what happened and press **Next turn** yourself, and you can run a creature out of turn, because nothing is tied to whose turn it is.

A creature that has a way out uses it when it breaks, before it runs or gives up. A night hag with Etherealness steps into the Ethereal Plane and is out of the fight; a green hag with Invisible Passage turns Invisible. A creature that has already used up its way out falls back to running or yielding as usual.

Under the button you see what it did, one line on why it chose that, and a line for each roll (hit or miss, damage, a save made or failed). The result stays for that creature until you run it again, even if you close the panel and open it later.

**Autopilot** does this for every creature in turn. Tick **Autopilot for monsters** under **More**; **Autopilot on** then shows beside **Next turn** (and in the phone's turn bar). The app plays each creature's turn and passes it on after a short pause. What you see is paced so you can follow it: the token slides along its path (your players' maps slide it too), then the dice appear, then the damage lands. That pacing is only on your screen: your players see the token slide, but the dice and the damage reach them at once, and a creature that walks through ground they cannot see jumps instead of sliding. The turn is already decided. It stops at a player's turn, at a creature it cannot play, when a turn could not be run (the reason shows on that creature's card) and when a creature walks out of a player's reach, so you can settle that opportunity attack first. It stops by itself when you leave the runner or untick it. The switch is remembered on this device.

- A creature that is badly hurt flees. If a way off the map is within reach (a **Way in or out** zone, or the edge of open country) it leaves by it and is gone from the fight: it is not counted as slain and drops no loot.
- A monster's note, set on the monster form under **How it fights**, can rule turns out unless the campaign is set to **No AI**. The result then says "Its note ruled out" and names the turns it skipped. Without a note, or at **No AI**, the app uses its rules alone.
- The button is greyed out, with the reason beside it, for a creature at 0 hit points or one that has already used its Action this turn.
- The app moves a creature by what is drawn on the map, not by what the picture shows. Walls, doors, fences, hedges, cliffs and solid rock block it, so does an **Impassable** terrain zone, and a **Difficult terrain** zone costs double. A picture of a room full of tables with nothing drawn over it is an empty floor to the app, and the result says so: "Nothing is drawn on this map". Trace the walls and paint the zones once and every creature keeps to them.
- Without a map it still attacks, but nothing is measured, so it does not move.

## Spawning mid-combat

The spawn panel at the bottom of the combatant list adds monsters or NPCs during the fight. Pick the **Monster** or **NPC** tab, search for the creature, set a faction and count, and click **+ Add**. If combat has already started, Grimoire rolls initiative for the new arrival automatically, and primes a legendary action pool if it has one.

### When the search finds nothing

The panel says that no creature or NPC by that name is in your campaign or its books, and offers to help:

- **Switch on (book)** appears when a book you have not switched on holds a creature by that name. It switches the book on for this campaign, and the creature then shows in the search.
- **Make it now** makes a creature on the spot. Give it a name and say how tough it is (CR). Its AC, HP and attack are filled from what a creature of that CR usually has; change any of them, or none. Say whether the attack is melee or ranged. Set how many there are and, if you want, their initiative (leave it blank to roll), then press **Add to the fight**.
- **Also save it to the bestiary** keeps the creature for later. It is off unless you tick it, and it cannot be ticked in a test run.
- **Ask the Familiar for a match** appears when the campaign is set to **Everything**. It opens the reinforcements generator with the name and CR filled in; press **Generate**. If the Familiar names a monster or NPC you already have, press **Select it in the picker**, then **+ Add**. If it offers a new name, press **Check it in the form**: the form holds that name with the usual numbers for the CR, for you to change, and the creature joins only when you press **Add to the fight**.

## Events and traps

If the encounter has scripted events or linked traps, they are in the **Tools** sheet. The **Tools** button toggles it, and its badge counts events not yet fired plus traps and anything waiting for an answer.

- **Events**: each one waiting to go off is a chip with a ▶ and its trigger ("Round 3", "On death", "Manual"). Click it to fire it now, whatever its trigger. Auto-triggered events also fire on their own as combat state changes. Once a fire-once event has gone off its chip turns into a plain ✓ and its name; a repeatable event keeps its ▶.
- **Traps**: a chip per trap with its save DC and damage. Click it to open the trap's detail in the card; click it again to close it. A pinned creature stays pinned while you look and is back when you close the trap.
- **Hazards in play**: a hazard an event left behind is written out in full under the chips for the rest of the fight.
- **Rules on creatures**: an event with the **Put rules on creatures** action does nothing when it fires. It waits as a card under the top bar (and it adds to the **Tools** badge) showing its name, what it does and who it is meant for, each with a checkbox to leave one out. Without a save the card has **Skip** and **Apply**. With a save, **Ask for saves** sends it to the ticked creatures; then each row shows who has rolled. A player rolls their own on their phone and the total arrives by itself ("waiting for Mira" until it does). The **Passed** and **Failed** buttons are always there, for a player at the table with no phone. A monster, or a character nobody plays, has a **Roll** button for you. **Apply to N who failed** puts the rules on exactly those creatures; anyone with no result yet is left out, and the card says how many. Applied effects show as a label on the creature's row, and the strip lists each one with an **End** button, which takes it off everyone at once. They also end when the fight does.

## AI complications and reinforcements

**More** holds two generators, **Generate a complication** and **Generate reinforcements**, for the two things that go wrong mid-fight:

- **Complication**: the fight has gone flat and needs a turn, not more hit points: a collapsing exit, a hostage, a rival faction arriving with its own agenda.
- **Reinforcements**: the fight is ending too fast, and you want to put some pressure back.

Both draw on your own material: your bestiary, your NPCs, your factions and locations, plus what's actually happening in the fight right now (the round, who's still standing, how hurt they are).

**Nothing happens until you say so.** You get a preview first (read-aloud text, every creature that would arrive and which side it joins, and any hazard), then:

- **Add to Events** puts it in your events list, unfired. It waits for the ▶ button like any hand-authored manual event.
- **Regenerate** tries again. **Discard** throws it away.

A generated event is always manual-trigger and fire-once: it can never go off on its own at the start of a round.

A few honest limits:

- Creature names Grimoire can't match to your bestiary are shown struck through and left out entirely: nothing half-real ends up on your tracker.
- Counts are capped; if the AI asks for twenty guards you'll get fewer, and the preview says so.
- A hazard is described, not applied: it posts to chat and stays written out under the events strip, but which creatures it actually restrains is your call with the condition picker.
- **Show to players when fired** is checked by default and controls whether the text reaches the player view as a narrative beat.
- Building the proposal means reading your bestiary and cast, so it spends AI credits and needs the campaign set to **Everything** in **Campaign Settings → AI**.

## Boss mechanics panel

- **Lair Actions**: once enabled on the encounter, a violet-highlighted card shows the owner's lair actions once per round at initiative 20. Clicking one marks it fired (for tracking only, you narrate the effect) and posts to chat.
- **Legendary Actions**: for each legendary creature not currently taking its turn, its action pool is shown with costs parsed from the action names (e.g. "Costs 2 Actions"); buttons disable once the pool is spent, and the pool resets at that creature's own turn.

## Stat block detail panel

The card shows whoever is acting: once the fight has started it follows the turn, so **Next turn** opens the next creature. It is one card for everybody; the creature whose turn it is also has a **This turn** section in it (see [Encounter Map](#encounter-map-battle-map-fog-of-war)). Click any other combatant to look at it instead; **Back to (name)'s turn** returns, and so does the next turn. **Pin** keeps a creature open across turns until you press **Pin** again, go back to the turn or pick someone else. Looking at a trap does not release it: closing the trap brings it back. Before round 1 the card opens only when you click someone. From a wide window it is a column on the right and you can drag its left edge to resize it. On a portrait tablet it slides in from the left, over the initiative list, when you pick someone, so the map stays in view. On a phone it fills the screen when you ask for it and stays on that creature.

At the top are the thumbnail (click it for the full picture), the name and what the creature is, and a menu with **Remove from the fight…** for a creature that should not be there (it asks first). Under that, the manage block: **AC**, **HP**, **Speed**, initiative and, once the fight has started, the **Reaction** chip, all as they stand in the fight now, with **Dmg**, **Heal**, **Critical** and **+Temp** and an amount field. Then the roll mode, and, for the creature whose turn it is, **This turn**: how far it has moved, its Action and Bonus action, and **Next turn**. Everything under that top row scrolls together; only the thumbnail row stays put. Nothing is folded away: you see the ability scores and saves, the skills and the defenses first, as on a printed stat block (click any to roll it), then the actions, with attack and damage roll buttons, and last the senses, languages and alignment, and a player's notes.

A player's panel also shows a **Defenses** line when the character has any: what it resists, is immune to or is vulnerable to, and the conditions it cannot be given, from its species, class features, worn items and conditions (a raging Barbarian resists bludgeoning, piercing and slashing unless wearing heavy armor; a petrified creature resists all damage). Hover an item to see what gives it. Damage you apply from the runner is halved, doubled or removed by these automatically, the same way it is for a monster, and a save that would impose a condition the target cannot be given leaves it off. A condition you add by hand is never refused.

- **Roll mode**: a three-way toggle (**DIS** / Normal / **ADV**) applies to every roll button in the card, and goes back to Normal at the start of each turn. What the creature suffers is added for you: a Poisoned goblin rolls its checks and attacks at disadvantage without the toggle, and the result says why. Any advantage together with any disadvantage is a normal roll. When an effect depends on something Grimoire cannot see, it is offered as a tick before the roll.
- **Rolls hidden**: the chip in the bar says **Players see rolls** or **Rolls hidden**. While rolls are hidden, the rolls you make are marked "hidden" and are not posted to the campaign chat, and neither are the rolls of a turn the app plays for you (autopilot, **Run this turn for me**). The choice is remembered on this device.

## Optional combat rules

Two rules live in **Campaign Settings → Rules** alongside the rest of the optional-rule registry, both off by default:

- **Turn Timer**: set **Seconds per turn** and a countdown shows in the runner and on every player's encounter panel, resetting at the start of each turn. It's a soft nudge: it flashes when time runs out but never force-ends a turn or takes an action for you.
- **Random Initiative Each Round**: re-rolls and re-sorts every combatant's initiative automatically at the start of each new round, with no prompts even in physical-dice mode.

Three more rules from the same list put cards on the same waiting strip as **Put rules on creatures**, only once combat has started and only while the rule is on. They use the same **Ask for saves**, **Passed** / **Failed**, **Apply** and **Skip**, and what you apply shows on the creature until you press **End** or the fight ends:

- **Massive Damage**: one hit worth half a creature's hit point maximum or more, counted as the whole hit, adds "Massive damage" with a Constitution save (DC 15) and a note to roll the System Shock effect. Nothing is asked when the hit drops the creature to 0.
- **Morale**: a monster or NPC of the opposition that first drops below half its hit points, or whose side loses a creature, adds "Morale" with a Wisdom save (DC 10). Each creature is asked once for each cause, and one fall among friends makes one card for all of them. Undead, constructs, creatures of Intelligence 3 or less, those that cannot be frightened and those you set to fight on are left out. The card only asks: you decide what breaking means, and a creature the app plays still breaks by its own tactics.
- **Lingering Injuries**: a character who takes a critical hit's damage or drops to 0 hit points adds "Lingering injury" (one per blow, no save) with a note to roll on your table's injuries.

## What is shared with players

Sharing follows your session, so there is nothing to switch on. A fight you start while a session runs is shared: your players see it from round 1 and only while a session is open. Ending the session hides it from them, and continuing the session shows it again. A test run is never shown. Your players see, in real time:

- The combatant list, filtered to what you've revealed.
- The current round and active combatant, with a pulsing "YOUR TURN!" banner on theirs.
- HP shown according to your campaign's health-visibility setting.

In a shared fight HP syncs both ways: your changes in the runner reach the party's character sheets within moments, and a player editing their own HP on their character sheet flows back into the runner just as fast.

## Ending combat

- **End fight**: syncs every player's HP, conditions, death saves and curses back to their record, then returns you to the encounter sheet. Companion HP and conditions are written back the same way. A test run writes nothing back (see **Test runs** above).
- **Abandon fight…** (under **More**): ends the fight without writing any of that back. Use it for a test combat or a false start.

Rooms the party walked into during the fight were already marked explored as they went, so ending combat asks nothing about them. It leaves the party standing where the fight left them on the site's explore screen: see [Encounter Map](#encounter-map-battle-map-fog-of-war).

## What your players see

Players who are subscribed to the campaign see a live encounter panel in their own portal (a full page on mobile, part of the sidebar on tablet and up): the round, active combatant, and a "your turn" alert; the same reveal-gated combatant list you control from the runner; HP shown per your campaign's health-visibility setting; and any event you marked **Show to players**. Hidden combatants never appear to them at all; Unseen ones show only as a "???" placeholder.

## Tips

> The runner and the map are one screen: from a wide window the map sits in the middle, the initiative list on the left and the card on the right; on a portrait tablet the card slides over the map; on a phone a **List | Map** switch picks the pane. Without a usable map the list fills the middle; see [Encounter Map](#encounter-map-battle-map-fog-of-war) for exactly what that requires, how tokens move, and the **This turn** section.

- Rolls the runner makes for you (initiative, attacks, complications) are never posted individually to chat when they'd leak a hidden combatant's presence: the order and outcome reach players through the live state instead.
- A companion marked **Elsewhere** on the party tracker or by its player is left out of the fight. Once combat starts, the roster locks.

## Related

- [Encounter Builder](#encounter-builder)
- [Monster Discovery](#monster-discovery)
- [Encounter Map: Battle Map & Fog of War](#encounter-map-battle-map-fog-of-war)
- [Party Tracker](#party-tracker)
