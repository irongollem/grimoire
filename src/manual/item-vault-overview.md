---
title: "Vault: Overview"
section: Item Vault
section_order: 7
order: 0
summary: What the Vault is, how to build it, hand items to players, and what players see in their own inventory.
keywords: vault, item vault, item, items, equipment, gear, magic items, weapon, armor, overview, template, library, source, book, generate, clone, customize, copy, campaign, hand out, give item, party stash, attunement, equip, charges, quality, paper doll, coin, inventory, weight, cursed, identify
---

Use the **Vault** to build and hand out items. It is your library of item templates, mundane gear and magic items alike (**Library → Item Vault** in the sidebar, **Items** on the mobile bottom bar). Everything a character can carry, a shop can sell, or a chest can hold starts here as a template; handing one to an NPC or player creates an inventory entry that references it.

## Key ideas

| Term | Meaning |
| --- | --- |
| Vault item | The template: name, stats, art, description |
| Inventory entry | A specific carried instance of a vault item (quantity, charges, identified state, notes) |
| Scope | General (available in every campaign you run) or scoped to one active campaign |
| Shared / library item | A published item your account did not create: read-only until you clone it |
| Identification | Magic items can show players a mundane appearance/description until the DM identifies them |

## Items and Loot tables

The Vault page has two tabs: **Items | Loot tables** (Items is `/vault`, Loot tables is `/loot-tables`). In a Generic campaign, which has no Item Vault, **Loot tables** is its own page with no tab strip, and its own row in the Library group. Items is the template list described below. The **Loot tables** tab holds your drop tables (a hoard, a monster's drop), with **Generate** and **New Loot Table**. See [Vault: Loot Tables](#vault-loot-tables).

## Browsing and filtering

The list filters by:

- **Search items…** box: matches by name.
- **Item type**: weapon, armor, shield, ring, wand, staff, scroll, potion, gear, ammunition, art object, other.
- **Rarity filter**: **All rarities** or one rarity.
- **Source**: narrows to one book/source (populated from what's actually in your Vault).
- **Scope**: **Usable here** (the default: this campaign's items, your general items and the books you enabled), **This campaign**, **General**, **Books**, or **Other campaigns** to find something you made for a different campaign.

Click **Clear** (shown only once a filter is active) to reset everything. Filters persist across navigation within a session.

Each card shows the item's art, a quick stat line (damage / AC / charges), and up to four tags; rarity is shown as a badge. Owned rows show an **Edit** button on hover; shared/library rows show a **Reference** chip instead and are read-only until cloned.

## Choosing which sources appear

Click the book button in the toolbar to open **Item Sources**. This lists every published source your admin has seeded into Grimoire's shared item library, with a running count of how many items it holds. Check a source to make its items appear in your Vault **instantly**, nothing to download or import, and uncheck it to hide those items again. This choice is per campaign. The panel links to **Licenses & attribution** for the publishers you've enabled.

> Every published item lives once in Grimoire's shared library, toggled on per campaign: there's nothing to import or download.

## Creating an item

Click **New Item** to open a blank editor, or **Clone to customize** on a shared item from a book to mint your own editable copy that shadows it.

## Generating an item with AI

Click **Generate** in the toolbar to open the Familiar on the right with an item card:

1. **What to make**: describe the item in prose; the AI drafts the full record from it.
2. **Item Type** and **Rarity** (optional): pin an **Item Type** and/or **Rarity** so the result fits what you need.
3. The item art switch: also produce a portrait.
4. The **Make it cursed** switch: let the AI choose and write a curse for the item.

The card shows the credit cost before you confirm: it works the same on every plan, as long as the campaign is set to **Everything** and you can afford the cost.

## Editing an item

Open any owned item and click **Edit** (or it's already in edit mode for a new item). The editor is a two-column form:

- **Portrait**: tabbed **Identified** / **Mundane** art, each with independent focal-point control. The mundane image is what players see before identification.
- **Tags**: free-form; drives automation across the app. See [Item Tags Overview](#item-tags-overview).
- **Name, Type, Subtype, Rarity**.
- **Weight** and **Cost**: cost is freeform text in your campaign's coins (e.g. "50 gp"; a bare number is read in the default coin); a rarity-based price hint appears for magic items when the campaign uses gold pieces. **Advise on price**, beside the Cost label, opens the Familiar's Item price card with this item's rarity and type filled in. It suggests the guideline price in your campaign's coins (a consumable is worth half), and **Apply to item** writes it into the Cost field, which you can still change before you save. Nothing is spent: it uses no AI. If your coins have no gold piece, the card says so and suggests no number.
- **Weapon section** (weapons only): damage rolls, versatile damage, range, weapon properties, and (2024-ruleset campaigns only) a **Mastery** dropdown.
- **Defense section** (armor and shields only): for armor, choose a standard armor (padded to plate) to fill its category, base Armor Class, how much Dexterity counts, the Strength it asks and Stealth disadvantage, then change any of them, or choose **Something else** for homebrew armor. A shield is one number, the Armor Class it adds. These are fields, not text: the sheet works out Armor Class from them. Armor left without a type adds nothing to Armor Class until you choose one, and its sheet says so.
- **Effects** (any item but an art object): what the item does while it is held, as the same effects a feature has: a bonus to Armor Class or to saves, advantage on a roll, a resistance. Each effect can be ticked **Needs attunement** (it counts only while the wearer is attuned) or **Works without being worn** (an Ioun stone orbits you rather than being worn). A Ring of Protection is a +1 to Armor Class and a +1 to saving throws, both needing attunement. A magic bonus to a suit of armor goes here too, never into the armor numbers. An item with an effect the app cannot read is not saved, and the editor says which one.
- **Magic Properties** (non-mundane only): a **REQUIRES ATTUNEMENT** checkbox with an optional "by whom" text. This is the item's own attunement; each effect asks for attunement on its own, in the Effects section.
- **Charges / Quantity**: relabels to **Quantity** for ammunition items. Magic items also get a **Recharge** dice expression and trigger text (e.g. "dawn"). Plus **ARCANE FOCUS** and **CONTAINER** checkboxes: the Container checkbox is the same thing as adding the `container` tag. **Worn on** (under the tags) places the item on the paper doll: Head, Neck, Shoulders, Hands, Waist, Feet or Clothes. Left on None, a wondrous item or piece of gear is worn where its name says (boots on the feet, a cloak on the shoulders), and the editor tells you which slot that is. Set it to place an item the name does not, or to correct a wrong guess.
- **Bundle Contents** (pack items): a list of sub-items with quantities; adding a pack to an inventory auto-expands it into individual rows inside a container.
- **Linked Spells** (non-mundane only): search and multi-select spells from the Spellbook, e.g. for a staff that can cast specific spells.
- **Mundane Description** (non-mundane only): rich text shown to players before identification.
- **Description**: rich text shown after identification (or always, for mundane items).
- **Written Contents**: optional in-world text the item itself carries (a ledger's pages, a scroll's text). Folded behind a **HAS WRITING** toggle; unfolding it exposes the editor, a **PLAYER WRITABLE** checkbox letting campaign members append their own entries, and the entry thread itself.
- **Curse** (non-mundane only): a **CURSED** toggle plus rich text description. Reveal it to players from the item's inventory detail panel once triggered.
- **Scope**: **General · all campaigns** or **Campaign · its name**. New items default to your active campaign.
- **Source**: freeform for custom items; a read-only link for imported ones.

Your own items also have a **DM notes** box on their page: private to you, never shown to players, saved as you type. It is not a field on this form; see [DM Notes and the Scratchpad](#dm-notes-and-the-scratchpad).

## Handing items to players

On an item's **view page**, **Give to…** puts it in front of the table:

- **Free to grab**: posts it to the campaign chat and to every player's Hearth; the first to tap takes one.
- **Roll Need or Greed**: shown when your table uses that rule.
- **Party stash**: adds it to the shared party inventory.
- **One hero**: straight into that character's backpack.

**How many** sets the count, and **Quality** the state it arrives in. Free to grab and Need or Greed post a claim card in the chat, where a magic item shows only its mundane appearance and description until it is identified; a give to the stash or one hero is quiet and simply appears in the pack. The same menu is on encounter loot, an NPC's pack and the party's packs.

A shared/library item is cloned into your own Vault automatically the first time you give it this way, so the inventory entry always points at something you own.

## Copying and re-scoping in bulk

Click **Select** (it becomes **Done**) to turn the grid into a selection surface (a checkbox appears on every card). With items selected, a bar above the grid offers:

- **Move**: re-scope the selection to the active campaign, or to "all campaigns" (general). This changes where the *same* row lives.
- **Copy to campaign…**: create independent duplicates of the selection in another campaign, picked from a target list that excludes every campaign a selected item already occupies. A copy is a second row you can then let diverge from the original: art, quota, and cross-references travel with it; a reference to another entity (like a linked spell) is dropped only if it would otherwise point at something the target campaign can't see, and you're told which references that affects before confirming.

The same **Copy to campaign…** action is available for a single item from its edit-mode **Send to…** menu, alongside **Scriptorium** export.

## Header actions on an existing item

- **View mode**: **Give to…** (above), then **Edit**.
- **Edit mode**: **View** (back to reading), **Send to…** (Scriptorium export, Copy to campaign…), **Clone** (a same-scope duplicate, suffixed "- Clone"), **Delete**, and **Save**.
- **Shared item from a book**: only **Clone to customize** is offered (plus **Copy to campaign…**); it can't be edited or deleted directly.

## What your players see

Players manage everything they carry from **Inventory** in the Player Portal:

- **The Paper Doll**: a character silhouette with eleven equip slots (Head, Neck, Shoulders, Body, Gloves, Ring, Waist, Clothes, Boots, Main Hand, Off Hand). Each slot accepts items by what they are: an item's **Worn on** setting, a tag such as `helmet`/`hat`/`hood`/`crown`, or its name decides the Head, and an item **Type** of Armor decides the Body. Tapping an empty slot with nothing to wear says what goes there. Clicking a filled slot opens its detail panel; clicking an empty one lists eligible items to equip. Equipping part of a stack splits off one unit automatically. The silhouette itself switches art depending on whether the Clothes slot is filled.
- **Attunement tracker**: pip dots showing how many of the player's three attunement slots are used; hovering a filled pip names the item.
- **Coin Purse**: one row per coin of the campaign's currency, each editable inline. **Drop Coins to Chat** posts a currency drop the party can see.
- **Carry Weight bar**: shows load against capacity (STR × 15, scaled by the species' size: a Large character carries double, a Tiny one half; a trait that says the character counts as one size larger, such as Powerful Build, doubles it for a Medium character; a DM marks such a trait on a homebrew species in the species editor), with Unencumbered/Encumbered/Heavily Encumbered/Over Encumbered bands. The capacity figure is click-to-override with an absolute value, a multiplier (`*2`), or an addition (`+30`); a reset control restores the default. Items in a container tagged `extradimensional` contribute zero weight.
- **Backpack, Belt, and custom containers**: see [Containers](#containers) for how a container is created and how it affects ranged-ammo selection.
- **Stored Elsewhere** and **Party Stash** sections for items not on the character's person or not assigned to anyone.
- **Add item form**: a sticky search box at the bottom of the page adds any item from the Vault your character can see, by name and quantity.

Clicking any item row or slot opens its **detail panel**, which, once identified, for magic items, shows the stat block, a quantity stepper, action buttons for the item: **Equip** / **Unequip**, **Attune** / **End attunement** (blocked once all attunement slots are used), **Spend a charge (N left)** with a **Recharge** button on the charge tracker, **Consume** for things you use up, **Drop to chat**, and **Cast** for any linked spells. Below those are a **Quantity** stepper, a **Notes** field (**Add a note**), the item's Written Contents thread if it has one, and **List for Sale**, which posts an offer to chat with **Post to Chat**. A DM (not playing a character at the table) additionally sees **Identify** / **Unidentify**, an item **Quality** menu (Ruined, Poor, Standard, Fine, Masterwork: it feeds Workshop crafting rolls) and, for a cursed item, a reveal toggle controlling whether the curse text is shown to the player.

## Tips

> A magic item's mundane appearance and description are what players see until you flip it to Identified from the inventory detail panel: set both before handing it out if you want the surprise to land.

- The Scope filter starts on *Usable here*, so a busy multi-campaign account doesn't drown the active campaign's list in unrelated homebrew.
- The bulk **Copy to campaign…** picker only offers campaigns the selection *isn't* already in: if you don't see a destination you expected, check whether the item is already general (visible everywhere).
- Cloning a shared item never changes the original: your clone is a new row that shadows it in your own Vault from then on.

## Related

- [Vault: Loot Tables](#vault-loot-tables)
- [Item Tags Overview](#item-tags-overview)
- [Ranged Weapons & Ammunition](#ranged-weapons-ammunition)
- [Containers](#containers)
- [Spellbook: Overview](#spellbook-overview)
- [Workshop Overview](#workshop-overview)
