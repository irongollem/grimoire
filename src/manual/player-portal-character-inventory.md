---
title: Character, Inventory & Spells
section: Player Portal
section_order: 15
order: 2
summary: What a player's own Character, Inventory, and Spellbook tabs show, and the Champions and Level-Up surfaces around them.
keywords: character sheet, my character, lore, about, personality, my characters, copy to my pool, retire, character menu, make my doll, redraw, ask my dm, character sheet, inventory, paper doll, coin purse, containers, spells, prepared, known, level up, champions, wild shape, hide, custom attacks
---

The **Character** tab is the player's full sheet, one tab along from **Hearth** (their home, see [Player Portal: Overview](#player-portal-overview)), with **Spellbook** and **Inventory** close by in the nav. This page covers everything a player manages about their own character: nothing here needs your intervention to work, but it's worth knowing what it looks like when a player asks you about it.

## Key ideas

| Term | Meaning |
| --- | --- |
| **Linked character** | The party member row currently active for a player's account. |
| **Champions** | All party member rows a player has ever created in this campaign: dead, retired, or alternates included. |
| **Custom Attack** | A player-defined attack button for anything not derived from equipment (a companion's bite, a save-based feature). |

## The Character sheet

Always visible at the top: portrait, name, class/subclass/level/species/background, an HP bar (colour-coded green → amber → red → grey at 0, with current/max/temp HP), AC, active condition badges, a badge for each spell that is on the character (hover it to see how long it lasts and what it does; **End** puts an end to it), a **Defenses** line when the character has any (resistances, immunities, vulnerabilities and conditions it cannot be given, from its species, class features, worn items and conditions such as Rage; hover an item to see what gives it), a tappable ability-score table with save-proficiency indicators, any custom trackers you've shared (Bardic Inspiration, Ki points…), and shapeshifter appearance controls if the character is one.

Below that, a row of tabs: **Skills**, **Features**, **Combat**, **Lore**, and **Wild Shape** for druids. (A fixed **Inventory** tab also appears when the sheet is opened from the party page.) The tabs are:

- **Skills**: every skill, tappable to roll with advantage/disadvantage auto-applied from your conditions and features. When an effect depends on something Grimoire cannot see (advantage against being frightened, say), you get a tick for it before the roll. **Long-press (touch) or right-click (desktop)** any roll button (skill, ability, save, or attack) to force Normal/Advantage/Disadvantage for that one roll; it combines with any condition-imposed mode (opposing sources cancel to normal, per 5e RAW).
- **Features**: class features, species traits and feats, each with an expandable description. A trait or feature you can use a limited number of times shows its uses, which you spend with the minus button and get back on a rest. Under **Extra features** you (or your DM) can give this one character something no class, species or background gives: a blessing, a bespoke armor rule. Pick one from the official and homebrew features of the character's edition, or choose **New feature** to make one: when you save it you come back here and it is given to this character at once (Cancel gives them nothing). Remove a feature again with its button. A feature's effects, including an Armor Class rule, count at once, and the sheet's Armor Class breakdown shows what they did. Armor Class is always worked out from the character, the gear and these features and conditions; there is nothing to type.
- **Combat**: attack actions (to-hit + damage), the weapon list, and action/bonus action/reaction economy. Also has:
  - The **Hide** button: rolls Dexterity (Stealth) and marks the character **Hidden**; the button then reads **Hidden** with a note, and attacking clears it.
  - **Custom Attacks**: player-added attack buttons for anything equipment doesn't cover, added/edited/deleted inline.
- **Lore**: **About** (the player's own description of the character, tap to edit), **Identity**, **Personality** and **Background**.
- **Wild Shape** *(Druids only)*: follows the character's edition. Usage pips (2 uses under 2014 rules; 2, 3 or 4 by level under 2024), the CR cap and movement limits for the druid's level and circle, a form picker, and active-form HP/AC tracking while shapeshifted. Under 2014 rules the picker holds beasts the party has discovered (or you've pinned), and a Circle of the Moon druid can spend a spell slot to heal their beast form. Under 2024 rules the druid keeps their own hit points and gains temporary HP, chooses their **Known Forms** here (replacing one per long rest), and from level 5 can trade spell slots and uses with **Wild Resurgence**. While shaped, your sheet uses the beast's Strength, Dexterity and Constitution and keeps your Intelligence, Wisdom and Charisma. You keep your skill and saving throw proficiencies and gain the beast's. Where the beast's printed bonus is higher than yours, it is used: under 2014 rules only for a proficiency you both have.
- **Short rest and Long rest**: a short rest lets you spend hit dice to heal (roll them on screen or with your own dice); a long rest heals you in full and gives back hit dice by the edition (half your total, at least one, in 2014; all of them in 2024). Under the **Slow Natural Healing** rule a long rest gives no hit points by itself: the dialog says so and offers the same hit dice roll, and you heal only what the dice gave. The dialog lists what the rest gives back (spent feature uses, spell slots, Wild Shape and the like), or says there is nothing to recover. When your DM calls a rest for the party, a card appears on your Hearth and your sheet says so: **Take short rest** or **Take long rest** opens the same dialog.

While a session is running the sheet opens on **Combat**, the tabs run Combat, Features, Skills, Lore, and the six ability boxes are left to the Hearth's **Checks**.

Two buttons sit above the tabs: **My Characters** (opens Champions, below) and **Export Sheet** (a printable version, see below). A **⋯** menu beside them holds **Ask someone to look after {name}** (see [Looking After Someone's Character](#looking-after-someone-s-character)) and **Retire…**.

## Champions ("My Characters")

Lists every party member row the player has created in this campaign: useful for "my wizard died, now I play a rogue" continuity. Each card shows portrait, name, species/class/subclass/level, and:

- **Set active**: switches which character the player's session controls (only shown on a non-active character). The current one is marked **Active**.
- **Level up**: only on the active character, and only while it holds a level to spend (your DM hands them out).
- **Edit**: opens the character editor.
- **More actions** menu: **Copy to my pool** (duplicates the character as a fresh one in the player's own pool) and **Leave campaign** (detaches that character from the campaign entirely).
- **New Character**: starts the creation wizard for another character in this campaign.
- **Looking after**: characters handed to this player for a session appear in their own list, with **Play** to switch to one.
- **Available from your DM**: characters the DM has prepared for the player to take up.

## Character Sheet export

The **Export Sheet** button on the character page opens a printable character sheet: a separate render from your DM-side [Character Sheet Export](#character-sheet-export) tool, but producing the same kind of output for the player's own character.

## Level-Up Wizard

Reached from Champions or the character sheet. Guides the player through gaining a level: class feature gains (with descriptions, including any you've imported), an Ability Score Increase / Feat choice at the levels that grant one, spell-slot progression, an HP roll or average, and new cantrip/spell selections for casters. A **De-Level** panel lets a player undo a level for correction purposes.

**One gate to know about:** the wizard requires the campaign to have at least one enabled spell source for any class it's leveling up a caster into. If you've disabled every spell source under **Reliquary → Sources**, the wizard tells the player so instead of leaving a dead-end "Confirm" button, rather than quietly showing an empty spell picker.

## Inventory

A full equipment system:

- **Paper doll**: your character's own figure, with the equipment slots in two columns either side of it, a thin line from each slot to its place on the body. Press **Make my doll** (**Redraw** once you have one) to have it drawn from your portrait (it takes about a minute and costs credits, shown beside the button; add a portrait first). If you have no credits, the button reads **Ask my DM** instead. Your DM sees the request on the party page and can draw the doll from their own credits; you can withdraw the request until then. Your DM can also draw your doll without being asked. Until then you see a stand-in figure. The pictures are drawn once, then swapped by what you wear: underclothes, clothes, robes (clothes carrying the tag `robes`) or light, medium or heavy armor (by the armor's category). Other worn items show in their slots. The slots are: Head, Neck, Shoulders, Body, Clothes, Gloves, Ring, Waist, Boots, plus weapon slots (main/off hand) and other equip slots beside it. Clicking a filled slot opens the item; an empty slot opens an assignment picker. An item is worn where its name says: boots on the feet, a cloak on the shoulders, a helm on the head. When nothing in your pack fits an empty slot, the picker says what goes there and that your DM can set where an item is worn on the item itself. An attunement pip indicator shows filled/empty of the character's attuned-item slots. Equipping a non-ruined shield adds its AC bonus everywhere automatically.
- **Coin purse**: one editable row per coin your table uses, with inline +/–, and a **Drop Coins to Chat** button that deducts the chosen amounts and posts a currency-drop message to Campaign Chat.
- **Carry weight**: a picture of your own character that sags under the load (unencumbered → encumbered → heavily encumbered → over encumbered), weight vs. capacity (STR × 15 lbs, following your species' size; a trait that counts you as one size larger, such as Powerful Build, doubles it for a Medium character, and the trait's name shows beside the weight), and a capacity override field (absolute value, `*2`, or `+30`).
- **Containers**: a default Backpack and Belt, plus any inventory item promoted to a container (vault items tagged "container" auto-promote on add). Each container supports add, move (to another container, stash, or "stored"), quantity/split, drop-to-chat, sell (posts an offer to chat), and drag-to-reorder. Extradimensional containers contribute zero weight.
- **Add container** to start another container, and **Stored Elsewhere** and **Party Stash** sections for untethered items.
- Clicking an item opens its detail panel: art, description, rarity, weight, an attunement toggle, charge tracking, identify/consume/sell, and, for a document item (one carrying its own written content), a Written Contents section, the same one that appears in the Journal's tome tabs.

All inventory changes sync live: anything you change on your side appears on the player's device immediately.

## Spellbook

Tabs adapt to the character's caster type:

- **Prepared**: active prepared spells, with slot tracking and cast buttons.
- **Spellbook** or **Known**: full spell list (Wizards see a spellbook; Sorcerers/Bards see known spells against their known-count max).
- **Innate**: always present; racial/feat/item spells that aren't slot-based, with a way for the player to add their own.
- **All Spells**: a searchable, paginated browse tab (search, level, school, class filters) with prepared/known status shown inline.

Spell slots, attack bonus, and save DC are computed correctly per class for multiclass characters.

## Tips

> If a player reports an empty spell picker anywhere (Spellbook or Level-Up), the near-universal cause is a disabled spell source: check **Reliquary → Sources** for this campaign before assuming it's a data problem with their character.

- **Wild Shape forms are gated by the edition's rule.** Under 2014 rules a druid can only take a beast the party has discovered (or that you pinned), even if it's in the Bestiary. Under 2024 rules they take their Known Forms, which they choose themselves from any beast their level allows. Pinned forms are always available.
- **Spells that last**: when you cast a spell that changes something about its target for as long as it lasts (Longstrider, Darkvision, Barkskin, Fly, Spider Climb, Protection from Poison, Disguise Self), Grimoire asks **Put it on** and lists the characters of the table, you first. A spell with range Self goes on the caster without asking. It ends by itself when the caster stops concentrating, or at a rest long enough to outlast it (a short rest for an hour, a long rest for eight hours); a spell that lasts a day or until dispelled stays until you press **End** on its badge. Your DM can end it too, and so can the player of whoever cast it. The sheet follows it at once: speed, senses, Armor Class and defenses are worked out with it, and the numbers on a roll name the spell. Disguise Self and Alter Self unlock the appearance controls while they last, and so does a Hat of Disguise you wear and are attuned to.
- **A shapeshifter's disguise only fools other players**: you see it as your true self any time you're not playing a character at the table.

## Related

- [Player Portal: Overview](#player-portal-overview): navigation and how the portal is organised.
- [Journal, Party & Live Play](#journal-party-live-play): the rest of the portal's tabs.
- [Character Sheet Export](#character-sheet-export): your DM-side printable export tool.
