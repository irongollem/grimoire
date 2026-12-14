---
title: Party Tracker
section: Running the Table
section_order: 1
order: 4
summary: Track your heroes' and companions' HP, conditions, and passive skills, roll death saves, and keep a shared group portrait.
keywords: party, party tracker, long rest, short rest, rest call, select, group damage, tracker, hp, health, damage, heal, temp hp, initiative, passive, passive perception, companion, familiar, pet, mount, hero, add character, death saves, dead, revive, conditions, curse, inspiration, level up, milestone, xp, experience, deeds, portrait, group portrait, awareness, approval
---

Use the Party Tracker to keep an eye on your players' characters at the table: who is hurt, who is poisoned, who has the best passive Perception, and who is ready to level up. It is your roster of player characters and companions, with the running HP, conditions and passive-skill numbers you need between and during sessions. Find it under **Campaign → Party** in the sidebar. It is hidden in a Generic campaign, which has no characters.

## Key ideas

| Term | Meaning |
| --- | --- |
| Hero | A full party member: the complete character sheet (abilities, inventory, spells, proficiencies). |
| Companion | A lighter entry for an animal companion, hireling or familiar: HP, AC, speed and conditions, but no initiative tracking or full sheet. |
| Durable character | A hero a player owns and can bring between campaigns. Detach it here to let the player take it elsewhere; attaching or cloning one is done from the player's own side (their portal Home), not here. |

## Adding characters

1. Click **Add Hero** (at the top right, or **Add first hero** on an empty page) to create a full party member and open its editor. Players can also build their own characters from the Player Portal and join through your invite: see [Inviting Players](#inviting-players).
2. Click **Add Companion** (or **+ Add Companion** / **+ Add** on a hero's card) to create a lighter-weight entry: pick a **companion type** (Familiar, Animal Companion, Mount, Ally, Sidekick, Pet) and give it HP, AC and speed. A companion can optionally be built **From Monster**, **From NPC** or **Custom**, and is marked **With the party** (it joins new encounters) or **Elsewhere** (it sits out; click the **With Party** / **Elsewhere** switch on its card to change it). A **Pet** is a small, loved creature that lives with a character. It has stats so you can answer what happens to it, but it ignores combat: it never joins an encounter, never counts toward difficulty, and nobody commands it, not even its owner.
3. A companion nests under its owning hero's card once you assign one; an unowned companion sits in its own "Unassigned Companions" section.

Note: the tracker sorts by rolled initiative once **every** member has one recorded; until then it falls back to the order you've arranged. There's no roll-all-initiative control on this page. Roll initiative from the character sheet or the encounter runner, and it will be reflected here.

## Cards and compact rows

The Party page has two layouts, switched with the **List view** / **Grid view** buttons at the top right:

- **Cards** show everything about a hero. This is what you get while preparing.
- **Compact rows** show one line per hero, so the whole party fits on screen: hit points, **−** (damage), **+** (heal), **Temp**, AC, passive Perception (**PP**) and conditions. **−** and **+** change one point, or the amount you typed. A hero at 0 HP shows their death saves under the row. This is what you get while a session runs.

Each choice is remembered on its own: changing the layout during a session leaves your preparation layout as it was. Companions, the shared journal, inspiration and location are shown on the cards.

## Rests and experience for the whole party

The buttons above the roster (and on the Dashboard while a session runs) act on several heroes at once. Each opens a list of heroes: the ones you picked with **Select**, or everyone.

- **Long rest** applies straight away to every ticked hero, exactly as if they had slept from their own sheet. Under the **Slow Natural Healing** rule it is called instead, because the hero has hit dice to spend.
- **Short rest** calls it: each hero's sheet says so and they spend their own hit dice. **Take it now, no dice** skips that and applies the rest at once.
- While a call is open you see who is still waiting. **Take it for them** rests that hero yourself, hit dice included, and **Cancel** withdraws the call. Use these for a hero with no player, or one whose player is away.
- **Award XP** (only with the Experience Points rule) gives the number to **Each** ticked hero, or **Split** between them.

If a rest fails for someone, the message says whether to try again (nothing happened) or to set their hit points on the sheet (the rest was taken). Dead heroes are not rested, from here or from their own sheet, and start unticked for **Award XP**.

## Acting on several heroes

Press **Select** above the roster, tick the heroes, and type an amount to **Damage** or **Heal** them together. With an amount typed you can mark who saved, and they take half. You can also add one condition to all of them. Critical hits and resistances are not worked out here; change those one hero at a time. **Done** leaves the selection.

## Tracking HP and conditions

Hit points are measured against the maximum the rules give: the hit dice number plus what the character's features and gear add, halved while a 2014 character has Exhaustion level 4 or more. Hover the maximum to see where it comes from. A **Heal** and a long rest stop at it, and the hit points shown never pass it.

On each character's card:

1. Enter an amount in the numeric field and click **Damage** or **Heal** to adjust current HP (damage draws from temporary HP first, and asks a concentrating hero for a Constitution save; at 0 HP concentration ends). **Heal** also clears recorded death saves.
2. Click **+Temp** to grant temporary HP: it takes whichever is higher, the existing amount or the new one, rather than stacking them.
3. When a character drops to 0 HP, three success pips and three failure pips appear: click them to record death saves. Three successes shows **Stable**. Three failures shows **Dead** with two buttons: **Revive**, and **Mark as fallen…**, which opens the Hall of the Fallen dialog. Nobody is marked fallen on their own: see [Hall of the Fallen](#hall-of-the-fallen). A **Critical hit** checkbox appears beside the HP controls while a character is at 0 HP, so a hit that counts double adds two failures.
4. Click **Condition** to open the list of conditions not already applied, and add one. Under the heading **Spell effects**, the list also offers **Mage Armor**: put it on a character and their Armor Class becomes 13 plus Dexterity while they wear no armor (a shield is fine), and the Armor Class breakdown says so. Taking the chip off ends it. Pick **Cursed…** from the bottom of that list to name a custom curse and add it as its own chip.
5. Toggle **Inspiration** with the sparkle icon on the card.
6. Under the character's name, a **with [name]** tag shows when another player is looking after the character for the evening, and the eye icon previews the player's view (see [Inviting Players](#inviting-players)).

Passive skills (AC, Speed, Perception, Insight, Investigation, Arcana, History, Nature, Religion) and any saving-throw proficiencies are shown read-only on the card: they're calculated from the character sheet, not edited here. Speed counts what the character wears and holds (Fast Movement, heavy armor that is too heavy for them, a species' wings or fins) and any condition on them; hover it to see why, and a shaped druid shows the beast's speeds.

## Editing a character

Click a hero's name to open their character sheet, the same sheet the player sees plus your own **DM notes** box, the character's connections and everything that mentions them. From there **Edit** opens the full editor across four tabs: **Identity**, **Stats**, **Proficiencies**, **Persona** (**Export Sheet** prints it, and the **⋯** menu has **Retire…** and **Mark as fallen…**). The Stats tab is where you set ability scores, max HP from hit dice (what a feature or an item adds, such as Dwarven Toughness or Tough, is added on top wherever hit points are shown, so type only the hit dice part), current and temp HP, AC, speed, initiative bonus, a carry-capacity override, and spell slots.

- Save with **Save Changes** (editing) or **Add to Party** (creating).
- **Detach from party** appears instead of **Remove from party** when the character is a durable one a player owns: detaching hands it back to them rather than deleting it.

## Characters waiting for your approval

When a player's character joins with something this table does not have (their own homebrew, a book you have not enabled, or content you have blocked), a **Waiting for your approval** box appears above the roster. The character stays benched until you decide. Each line says why, with **View** to read it where there is something to read, and choices to allow it for this table or remove it from the character. Content made at another table cannot be approved here and has to be changed by the player. The **Members & Invites** tab in Campaign Settings shows a count while any are waiting.

## Levels and deeds

Unless the campaign uses the **Experience Points** rule, the party levels by milestone, and the **Levels** card below the roster is where you say when. A milestone reads "The party reaches level 4 when any 3 of these are done": pick the quests, or single objectives inside a quest, that should count, and how many of them it takes. They count in whatever order the party does them, so a level that comes after "three of the five big quests" needs no planning of which three.

When the count is reached the milestone shows **reached**, the **party level** rises to it, and the table hears it in chat. You then hand out the level (see below). A character that joins the campaign arrives holding levels up to the party level. The party level never drops by itself; set it by hand at the top of the card, for example to start the campaign at level 3. Your players never see the milestones or the quests they wait on, only the level they bring.

**You hand out levels.** Open **Level up** at the top of the page, or the **Level up** card on your dashboard: **Give a level** to one character, **Bring to level** for one that is behind, or **Level up everyone**. Each character's line says what state it is in: a level to spend, a level earned by experience, or below the party's level. The player then spends it through **Level up** on their own sheet, choosing what it gives. **Take back** removes a level that is not spent yet; a spent one stays.

With the **Experience Points** rule on instead, there is no Levels card: when you end a fight the party won, the XP of the foes brought down is shared equally among the characters who were in it, and the table hears it in chat. A quest with a **Worth** set pays it by itself the first time it is completed, shared the same way. Use **Award XP** above the roster only for XP nothing else gives: a quest with no Worth, a clever escape, good roleplay. Passing a threshold does not level a character by itself: **Level up** shows who has earned a level, and you give it.

**Deeds** are separate: what the party has earned along the way, such as renown, a title or a promise. A quest's **Deed** payoff adds one, or you add one by hand.

## Group Portrait

Below the roster, the **Group Portrait** card lets you **Upload** a photo, or **Generate**/**Regenerate** an AI-illustrated shot of the whole party, billed in credits like any other AI generation, on every plan, once the campaign's AI Assistant is on. Reference it with `@Party` inside Chronicler scenes (Scriptorium) instead of dropping in every individual portrait: it saves both tokens and effort when illustrating group scenes.

## What your players see

Players see and manage their own character through the Player Portal's character sheet, not this tracker: the Party Tracker itself is a DM-only page. Damage, healing, conditions and death saves you record here are reflected on their own view.

## The Hall of the Fallen

The **Hall of the Fallen** button at the top of the page opens the memorial wall for characters who fell or retired: see [Hall of the Fallen](#hall-of-the-fallen).

## Awareness rolls

With the **Awareness Rolls** rule on (Campaign Settings, Rules), every character gets a secret Perception roll when a session starts. It shows as a small number beside passive Perception, on the Party page and on the Dashboard's Party widget, and only you can see it. The number is the die plus the character's current Perception bonus.

When a Perception check is due, click the number instead of asking the player to roll. It is used, a notice shows what it was for a few seconds, and a new one is rolled for that character straight away. **Use all awareness** does the same for the whole party. The number is read as the character stands when you look: a level-up is picked up, a Poisoned or Frightened character (or an exhausted one under the 2014 rules) gets the lower of two dice rolled for that, and 2024 Exhaustion takes its penalty. Hover the number to see how it is made. Continuing a session keeps the numbers; starting a new one rolls fresh ones.

## Tips

> Companions don't track initiative: if you need one to act in combat order, add it as a combatant in the Encounter Builder instead.

- A character's current location isn't edited here: it's set by moving them at a location, a calendar travel event, or "Rejoin the party" elsewhere in the app.
- Online presence (a dot showing which players are currently connected) shows on the Dashboard's Party widget, not on this page.

## Related

- [Character Codex: Overview](#character-codex-overview): the full character-build side of a party member.
- [Scriptorium: Document Publisher](#scriptorium-document-publisher): where `@Party` and individual portrait references are used.
- [Dashboard](#dashboard): Party and Table Vitals widgets summarize this roster.
- [Encounter Builder](#encounter-builder): where companions act as combatants.
