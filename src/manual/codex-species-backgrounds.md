---
title: Species and Backgrounds
section: Characters
section_order: 11
order: 2
summary: Add custom species (with subraces, traits that give spells, and a shapeshifter disguise) and backgrounds, including 2024 PHB ability scores and origin feats.
keywords: species, race, subrace, lineage, variant, background, proficiency, trait, shapeshifter, disguise, ability score increase, origin feat, tool proficiency, homebrew, sources, library, clone, open5e, spell grants, trait level
---

## Species

The **Species** tab (**Character Codex → Species**) lists all playable races for your campaign. Core species (Dwarf, Elf, Halfling, and the rest) come from a shared library maintained by Grimoire: switch books on and off with the library icon (see [Character Codex: Overview](#character-codex-overview)), and add homebrew species yourself. A library species is read-only; open it and press **Clone to customize** to get your own copy to edit. Your own species can be duplicated into another campaign with **Copy to campaign…**, and the **Select** button on the list lets you do that for several at once. Each of your own species also has a private **DM notes** box.

### Creating a species

Click **New Species**. A new species opens as a form with **Create** at the top; an existing one has **Cancel** and **Save**. Fields, left to right:

- **Name**: the large text field at the top.
- **Portrait**: with focal-point control.
- **Tags**: freeform, for filtering.
- **Scope**: this campaign, or general/all campaigns.
- **Size**: Tiny, Small, Medium or Large, or None.
- **Source**: attribution (e.g. "PHB 2024", "Homebrew").
- **Avg. Height** / **Avg. Weight**: free text (e.g. "5 ft 9 in (175 cm)").
- **Speed**: walk / fly / swim / climb / burrow, each in feet.
- **Ability Score Increases**: free text (e.g. "+2 STR, +1 to any ability score of your choice").
- **Languages**: tag list.
- **Description**: rich text.
- **Traits**: a list of named racial traits, each with a rich-text description. These appear on the player's **Features** tab. Each trait has a **Gained at level** (1 unless you change it), and a subrace's traits have one too: the character gets the trait, and what it does, from that level. What a trait does is set on the trait itself, in its **Always in effect** section, the same fields a class feature has: counting as one size larger for carrying (Powerful Build), a darkvision range, a natural armor formula (Tortle, Lizardfolk), a resistance, and so on. A trait with nothing set there is words only. To give the species a spell, add **Spells granted** to the trait: pick the spell, set its casting ability, and optionally give it free casts that come back after a short or long rest (leave them off for a spell cast with slots). The character has the spell from the trait's level, and loses it with the trait; it shows on their Innate spells tab with the trait's name, and cannot be removed by hand. For a spell of the player's choice (a High Elf's bonus cantrip), say so in the trait's text: the player adds it themselves on the Innate tab. An import, and the AI generator, set a darkvision (or blindsight, tremorsense, truesight) range there themselves when the trait's text states one.
- **Subraces / Lineages**: sub-options (e.g. High Elf, Wood Elf for "Elf"), each with its own name, ability bonus text, description, and traits.
- **DM notes**: not a field on this form. Your own species has a **DM notes** box on its page, private to you and saved as you type; see [DM Notes and the Scratchpad](#dm-notes-and-the-scratchpad).

### Generating with AI

With your campaign set to **Everything**, click **Generate** on the Species tab to open the Familiar with a species card, and describe the people you have in mind: where they live, what they are known for, what sets them apart. Optionally pick a size and choose whether to paint a portrait. Grimoire drafts a full species and opens it for you to edit, with size, speed, traits, languages and, for 2014 rules, ability score increases and subraces already filled in.

The draft follows your campaign's ruleset. A 2014 species carries its own ability score increases and may have subraces. A 2024 species has neither: its bonuses come from the background, and any lineages appear as traits. It is grounded in your campaign setting, costs credits (the card shows the cost), and needs the campaign set to **Everything**. Treat it as a starting point: read the traits and adjust anything that does not fit your table.

### Importing species

Click **Import Open5e** in the toolbar and search for a race with **Search races…**, then import the one you want. The importer deduplicates by identity: existing entries are updated, new ones inserted, and your own art and edits on existing species are preserved. For whole books, use the **Species Sources** list instead.

### Letting a species disguise itself

There is no checkbox for it. Add a trait to the species (for example "Shapechanger") and, in its **Always in effect** section, add the effect **Unlocks a capability** and choose **disguise**. Any character that has that trait, from its species or its subrace, can then disguise itself:

- Characters of that species get a "Disguise" section on their character form (Identity tab) to set an "Appears as" species and variant.
- On the Player Portal, the player has an appearance toggle to switch between true form and disguise.
- A character also holds the disguise while a spell that unlocks it is on them (Disguise Self, Alter Self) or while it wears and is attuned to an item that does (the Hat of Disguise); when the spell ends or the item comes off, the disguise ends with it.
- Every other player sees whichever form is currently active: two players at the same table can see genuinely different species for the same character, depending on what each one knows.

## Backgrounds

The **Backgrounds** tab (**Character Codex → Backgrounds**) stores starting packages of proficiencies, equipment, and features.

### Creating a background

Click **New Background**. Fields:

- **Name** and **Portrait**.
- **Skill proficiencies**: tag list.
- **Tool proficiencies**: searchable picker over the standard tool list.
- **Languages**: searchable picker.
- **Tags**: freeform.
- **Description**: rich text, the narrative hook.
- **Starting equipment** lets you pick items, set quantities and coins, and offer a second choice. Use the notes for keepsakes or instructions. Only the selected items and coins are added automatically.
- **Background feature**: a name and a rich-text description of the signature feature (e.g. "Shelter of the Faithful"), with the same effects editor a class feature has, so what the feature does at the table can be set on it.
- **Origin feat** *(2024 PHB, optional)*: pick the feat from the origin feats of the background's edition (see the [Feats Compendium](#feats-compendium)), and a variant if the feat has one (a class for Magic Initiate). The feat's name and text are the feat's own. If an older background named a feat Grimoire could not find, the grant is empty and the editor says which feat it named: pick the feat again.
- **Ability score trio** *(2024 PHB, optional)*: click exactly three of the six abilities. This is the set a 2024-ruleset character can spend their background ASI on; leave it empty for a background that grants no 2024 ASI. Picking one or two and leaving it there is an invalid half-state: pick a third or clear back to zero.
- **Suggested characteristics**: rich text: personality traits, ideals, bonds, and flaws to inspire players.

### Generating with AI

With your campaign set to **Everything**, click **Generate** on the Backgrounds tab to open the Familiar with a background card, and describe the background: what the character did before adventuring. You can also pick a skill the background should lean on. Grimoire drafts a complete background and opens it for you to edit.

The draft follows your campaign's ruleset. A 2014 background gets two skills, tools or languages, starting equipment and a signature feature. A 2024 background gets two skills, one tool, starting equipment, an origin feat and an ability score trio. Skills, tools and languages are always checked against the standard lists. It is grounded in your campaign setting, costs credits (the card shows the cost), and needs the campaign set to **Everything**. Backgrounds are text only, so there is no portrait option.

### Choosing background books

Backgrounds come from the books you switch on. Click the library icon at the top right of the Backgrounds tab to open **Background Sources** and tick the books you want; their backgrounds appear in this campaign at once, each naming its book. A background from a book is read-only: write your own to change one. The tab's source filter narrows the list to one book.

## What your players see

During character creation, a player's species and background choices apply their traits (and the spells those give), and (for a 2024-ruleset background with an ability trio set) an ASI pick directly to the new character: the picker shows only species and backgrounds visible in the active campaign (per your per-campaign content gate, Campaign Settings). Species traits and the background feature both surface on the character sheet **Features** tab. In the player's own Reliquary → Codex tab, species and backgrounds are also browsable read-only, with the same traits, ability bonuses, and feature text.

## Tips

- A background's 2024 ability trio and origin feat only apply for campaigns on the 2024 ruleset: 2014-ruleset backgrounds simply leave those fields empty.
- Disabling a species for a campaign (**Campaign Settings → Species**) hides it from new-character pickers without touching any character who already has it.

## Related

- [Character Codex: Overview](#character-codex-overview)
- [Creating Custom Classes](#creating-custom-classes)
- [Abilities Compendium](#abilities-compendium)
