import type { OptionalRuleDef } from "@/types/rule.types";

// ── Built-in optional D&D 5e rule registry ────────────────────────────────────
// Add new rules here. They appear in Campaign Settings → Rules and the Reliquary
// once the DM enables them. Players see nothing if the rule is off.

const REGISTRY = new Map<string, OptionalRuleDef>();

export function registerOptionalRule(def: OptionalRuleDef): void {
  REGISTRY.set(def.key, def);
}

export function listOptionalRules(): OptionalRuleDef[] {
  return Array.from(REGISTRY.values());
}

export function getOptionalRule(key: string): OptionalRuleDef | undefined {
  return REGISTRY.get(key);
}

// ── Turn Timer ────────────────────────────────────────────────────────────────
registerOptionalRule({
  key: "turn_timer",
  name: "Turn Timer",
  summary:
    "Put a clock on each combatant's turn. The DM sets how long a turn lasts; a countdown shows in the runner and on every player's encounter panel.",
  description:
    "Keeps combat moving by giving each combatant a fixed amount of time to decide and take their turn.\n\n" +
    "The DM sets the duration in **Campaign Settings → Rules**. When combat is live, a countdown appears in the encounter runner and on each player's encounter panel; it **resets automatically at the start of every turn**.\n\n" +
    "It's a *soft* timer; it flashes red when time runs out, but it never force-ends a turn or takes an action for you. Use it as a gentle nudge, not a hard cut-off.",
  dmOnly: false,
  defaultEnabled: false,
  config: [
    { key: "seconds", label: "Seconds per turn", type: "number", default: 60, min: 5, max: 600, unit: "seconds" },
  ],
});

// ── Need or Greed ─────────────────────────────────────────────────────────────
registerOptionalRule({
  key: "need_or_greed",
  name: "Need or Greed",
  summary:
    "When the DM hands out an item, they choose: a short roll window where each character picks Need, Greed or Pass, free to grab, or straight to one character.",
  description:
    "Settles who gets a drop without a scramble for the Grab button.\n\n" +
    "Every time the DM drops an item in chat, including quest and encounter loot, they are asked how it goes: **Roll Need or Greed**, **Free to grab**, or **Give to** one character, straight into their pack.\n\n" +
    "A roll window stays open for the number of seconds set in **Campaign Settings → Rules**. Each seated character picks **Need**, **Greed** or **Pass** once. Need and Greed roll a d100 on the spot, and everyone sees the rolls straight away.\n\n" +
    "When time runs out, or once every character has picked, **Need beats Greed and the highest roll wins**, with ties settled at random. A stack is shared among the winners in rank order. If everyone passes, the item stays free to grab as usual. The DM can end a roll early.\n\n" +
    "Items a player drops themselves and thrown weapons are never rolled.",
  dmOnly: false,
  defaultEnabled: false,
  config: [
    { key: "seconds", label: "Seconds to roll", type: "number", default: 30, min: 10, max: 300, unit: "seconds" },
  ],
});

// ── Random Initiative ─────────────────────────────────────────────────────────
registerOptionalRule({
  key: "random_initiative",
  name: "Random Initiative Each Round",
  summary:
    "Re-roll everyone's initiative at the start of every round, so the turn order is never the same twice.",
  description:
    "By default initiative is rolled once and the order holds for the whole fight. With this rule enabled, **every combatant's initiative is re-rolled and the order re-sorted at the start of each new round**, keeping combat unpredictable and tense.\n\n" +
    "The re-rolls happen automatically when the turn wraps back to the top of the order: no prompts, even in physical-dice mode, and each new round starts from the top of the freshly-shuffled order.",
  dmOnly: false,
  defaultEnabled: false,
});

// ── Multiclass prerequisites ──────────────────────────────────────────────────
registerOptionalRule({
  key: "ignore_multiclass_prereqs",
  name: "Ignore Multiclass Prerequisites",
  summary:
    "Waive the PHB ability-score thresholds for multiclassing. Players don't need STR 13 to take a Fighter level, etc.",
  description:
    "By default, multiclassing requires meeting minimum ability scores for both the class you're leaving and the one you're entering (PHB p.163).\n\n" +
    "With this rule enabled, those thresholds are ignored: any character can take a level in any class regardless of their ability scores.",
  dmOnly: true,
  defaultEnabled: false,
});

// ── Alternative class features ────────────────────────────────────────────────
registerOptionalRule({
  key: "alternative_class_features",
  name: "Alternative Class Features",
  summary:
    "Let 2014 characters swap a class feature for an alternative one, at level up or later from the sheet.",
  description:
    "Some class features have an *alternative* a character may take **in place of** the default: a ranger's Favored Foe instead of Favored Enemy, Deft Explorer instead of Natural Explorer, Primal Awareness instead of Primeval Awareness.\n\n" +
    "This rule is for **2014 characters** only; a 2024 character never sees these swaps. The alternatives come from the **Grimoire Options** book, once you enable it in your campaign's sources, and from any ability **you add in the Codex** that *replaces* another feature of its class.\n\n" +
    "With the rule on, a character who may edit their sheet can take an alternative instead of the feature it replaces at **Level Up**, or later from the **Features** tab of the character sheet, and can go back to the original there. Some of these features grant spells that are **always prepared and don't count against your prepared limit**, with any once-per-long-rest free casting tracked for you.\n\n" +
    "Leaving it off keeps every class on its default features.",
  dmOnly: true,
  defaultEnabled: false,
});

// ── Feats (2014) ──────────────────────────────────────────────────────────────
registerOptionalRule({
  key: "feats_2014",
  name: "Feats (2014)",
  summary:
    "Let 2014 characters take a feat in place of an Ability Score Improvement when they level up. The 2014 Player's Handbook makes feats an optional rule.",
  description:
    "In the 2014 Player's Handbook, feats are an *optional* rule: whenever a class grants an Ability Score Improvement, the player may take a feat instead.\n\n" +
    "With this rule enabled, a 2014 character's **Level Up** offers a feat as the third choice next to +2 to one ability and +1 to two. Turn it off if your table plays without feats.\n\n" +
    "It only affects 2014 characters. In the 2024 rules feats are part of the core game and are always available.",
  dmOnly: false,
  defaultEnabled: true,
});

// ── Experience Points (XP levelling) ──────────────────────────────────────────
registerOptionalRule({
  key: "xp_levelling",
  name: "Experience Points",
  summary:
    "Track earned XP per character. Level-up unlocks automatically when a character crosses the XP threshold for their level, instead of milestone levelling.",
  description:
    "By default Grimoire uses milestone levelling: the DM names the quests each level waits on (Party screen, Levels), and when the story reaches one the party level rises and every player levels up their own character. With this rule enabled, each character tracks **earned experience points** instead.\n\n" +
    "Your character sheet shows an XP bar with how far you are from the next level. When you reach the XP threshold for your current level, the **Level Up** button unlocks automatically (PHB p.15 advancement table).\n\n" +
    "A fight the party wins gives the XP of the foes defeated, shared equally among the characters in it. Your DM awards any other XP from the Party screen.",
  dmOnly: false,
  defaultEnabled: false,
});

// ── Awareness Rolls ───────────────────────────────────────────────────────────
registerOptionalRule({
  key: "awareness_rolls",
  name: "Awareness Rolls",
  summary:
    "Each character gets a secret Perception roll at the start of the session, kept until a Perception check is due, so a trap is never given away by saying 'roll this'.",
  description:
    "Keeps trap awareness dynamic without announcing it. When a session starts, Grimoire rolls a **Perception d20 for every character** and keeps it, shown to you beside passive Perception on the Dashboard's Party widget and on the Party page.\n\n" +
    "When a Perception check is due, **click the number** (or **Use all awareness** for the whole party) instead of asking the players to roll. That roll is used, its result appears in a notice for a few seconds, and a **new roll is made for that character at once**.\n\n" +
    "Only the dice are kept, two of them, so the number is read as the character stands when it is used: the current Perception bonus, the lower die while Poisoned or Frightened (or exhausted under the 2014 rules), and the 2024 Exhaustion penalty. Players never see these numbers.",
  dmOnly: true,
  defaultEnabled: false,
});

// ── Crafting (Workshop) ───────────────────────────────────────────────────────
registerOptionalRule({
  key: "crafting",
  name: "Crafting",
  summary:
    "Players can craft items, consumables, and equipment between sessions using recipes.",
  description: `The Workshop lets players gather recipes, manage crafting queues, and track material costs between sessions.\n\n
    Your DM controls which recipes are available and can set custom material requirements. Crafting time, tool requirements, and costs follow the Workshop recipes.\n\n
    Head to the **Workshop** tab in the sidebar to browse recipes and start crafting.`,
  dmOnly: false,
  defaultEnabled: true,
});

// ── Near-miss hints (experiment bench, #1103) ─────────────────────────────────
// Read server-side by craft_experiment from campaign_rules; no row means on.
registerOptionalRule({
  key: "crafting_near_miss_hints",
  name: "Near-miss hints",
  summary:
    "When a player's experiment is one ingredient away from a discoverable recipe, tell them they are close (never what is missing).",
  description:
    "On the experiment bench a player lays out materials and tries them. When the set is **one ingredient short of, or one item over,** a recipe you marked *discoverable*, they are told \"You're close\" and whether something is missing or something doesn't belong.\n\n" +
    "The hint never names the ingredient or the recipe. Turn the rule off and a wrong guess only ever answers \"Nothing comes of it\".",
  dmOnly: true,
  defaultEnabled: true,
});

// ── AI invention (experiment bench, #1103) ────────────────────────────────────
// Read server-side by craft_invention_context and the invent-recipe edge function from
// campaign_rules; no row means on, with value_multiple 2.
registerOptionalRule({
  key: "crafting_ai_invention",
  name: "AI invention",
  summary:
    "Players can ask an AI what their materials could make, or describe an invention; you approve every draft.",
  description:
    "On the experiment bench a player can ask what the materials they laid out could make, or describe something they want to build. An AI drafts the item, its rules, its value and a recipe. Nothing exists in the campaign until **you approve it**.\n\n" +
    "**Rarity and value are paid for in materials.** An invention is never rarer than its rarest ingredient, and is worth at most the **value multiple** times what its ingredients are worth. Set the multiple below: an invention may be worth at most this many times its materials. Its effects must also fit what its rarity allows in the Dungeon Master's Guide.\n\n" +
    "Each draft reaches you in the Workshop. Approve it and the recipe (and any new item or material) is created and shared with the character, or send it back with a note and the player can revise it. It needs AI turned on for the campaign, and the asking player spends one AI credit per draft.",
  dmOnly: true,
  defaultEnabled: true,
  config: [
    { key: "value_multiple", label: "Worth at most this many times its materials", type: "number", default: 2, min: 1, max: 5, unit: "times" },
  ],
});

// ── The Interlude (downtime activities) ───────────────────────────────────────
registerOptionalRule({
  key: "downtime",
  name: "The Interlude",
  summary:
    "Between sessions, players spend DM-granted downtime draws on activity cards (carousing, crafting, lying low), and the results become real campaign content.",
  description: `The Interlude turns the quiet weeks between sessions into play.\n\n
    **How you get a draw.** Downtime is a *gift your DM gives*, not a meter that fills. When the story says there's a lull (a season passes, you winter in town, a patron pays you off), your DM grants you one or more **downtime draws**. You'll see your balance in the **Interlude** tab.\n\n
    **Spending it.** Each draw lets you lay down one **activity card**: Carouse, Craft & Enchant, Research & Scribe, Train, Run a Business, Pit Fighting, Lie Low, or Pull a Job. Pick the card, and the draw goes to your DM.\n\n
    **What comes back.** Your DM resolves the draw and you get a short **vignette**, a beat of fiction, plus something real: a contact you now know, an item you made, a page you copied. It becomes an actual entity in the campaign, not a throwaway line.\n\n
    **Consequences.** A card may propose a cost: coin spent, a bruised rib, a night that catches up with you. Nothing touches your character sheet until your DM ticks it off. The world stays theirs to run.`,
  dmOnly: false,
  defaultEnabled: true,
});

// ── Rations ───────────────────────────────────────────────────────────────────
registerOptionalRule({
  key: "rations",
  name: "Rations on the Road",
  summary:
    "Count food on a journey: a day's ration for each traveller, and hunger by the book when it runs out.",
  description:
    "Most tables do not count meals. With this rule on, a journey says how much food it takes: **one ration for each traveller for each day on the road**.\n\n" +
    "Going without follows your edition. **2014** (PHB, Food and Water): a character can go 3 + their Constitution modifier days without food (at least 1), then takes one level of exhaustion at the end of each further day; a normal day of eating resets the count. **2024** (PHB, Malnutrition): eating nothing for five days gives one Exhaustion level at the end of the fifth day and one more each day after; eating less than half a day's food calls for a DC 10 Constitution save at the day's end.\n\n" +
    "When the party **Sets out** from a place's journey line, each traveller eats a ration a day from their own pack, then from the party's stash, and anyone who goes without counts the days and gains Exhaustion by the book. At a slow pace the DM may have travellers **forage**: a Wisdom (Survival) check a day against the terrain's DC (10, 15 or 20), finding 1d6 + Wisdom modifier pounds of food on a success. Undo puts every ration back.",
  dmOnly: false,
  defaultEnabled: false,
});

// ── Off the Road ──────────────────────────────────────────────────────────────
registerOptionalRule({
  key: "off_road",
  name: "Off the Road",
  summary: "With no road between two places, the straight line on a map is not the way anyone walks.",
  description:
    "Where no road joins two places, the app measures the straight line between them on the map. Nobody walks a straight line across hills, rivers and woods, so with this rule on the **distance is multiplied** by the number below.\n\n" +
    "The ground that line crosses is the campaign's **Land with no road**, set in Campaign Settings, Travel (difficult going unless you change it). Off: the straight line as measured.",
  dmOnly: true,
  defaultEnabled: true,
  config: [{ key: "factor", label: "Distance travelled for each mile on the map", type: "number", default: 1.5, min: 1, max: 3 }],
});

// ── Encumbrance ───────────────────────────────────────────────────────────────
// The effects are the system's own, in code (`systems/dnd5e/optionalRules/encumbranceEffects.ts`); this row only says whether the table plays with it.
registerOptionalRule({
  key: "encumbrance",
  name: "Encumbrance",
  summary: "A heavy pack slows a character down and hampers their Strength, Dexterity and Constitution rolls.",
  description:
    "The variant rule from the Player's Handbook: what a character carries matters. The weight is the one the Inventory screen adds up, and it counts for **characters only**: monsters carry no weight here.\n\n" +
    "**Encumbered** (more than 5 x Strength): Speed drops by 10 feet.\n" +
    "**Heavily encumbered** (more than 10 x Strength): Speed drops by 20 feet, and the character has disadvantage on ability checks, attack rolls and saving throws that use Strength, Dexterity or Constitution. A weapon or unarmed attack counts; a spell attack, made with the spellcasting ability, does not.\n" +
    "**Over capacity** (more than 15 x Strength): Speed 0, on top of the above.\n\n" +
    "Large creatures use twice those numbers, and a trait that counts a character as one size larger for carrying (Powerful Build and the like) moves them up one step. A capacity the DM has set on the character's pack moves the bands with it.\n\n" +
    "With the rule on, the effects reach every roll and speed the character has: the sheet, the runner, the AI table and the fight the server plays, each naming the reason (\"Disadvantage: Heavily encumbered\"). The Inventory screen shows the burden's name, picture and bands. With it off, the Inventory shows the weight and the capacity and no burden, and nothing changes in play.",
  dmOnly: false,
});

// ── Flanking ──────────────────────────────────────────────────────────────────
// The geometry is in code (`rules/fight/terrain/flanking.ts`); this row only says whether the table plays with it.
registerOptionalRule({
  key: "flanking",
  name: "Flanking",
  summary:
    "A creature has advantage on melee attacks against an enemy when an ally of its stands opposite, on the other side of that enemy.",
  description:
    "The optional rule from the Dungeon Master's Guide. A creature has **advantage on melee attack rolls** against an enemy when it and an ally of its are each within 5 feet of that enemy and stand on **opposite sides or opposite corners** of its space. The ally must be able to act (not incapacitated) and able to see the enemy.\n\n" +
    "It works for any creature of any size, monsters and characters alike: for a larger creature the line between the two centres has to cross the enemy's space from one side, or corner, to the opposite one. It is for melee attacks only, and advantage never stacks: with another advantage it counts once, and it cancels against a disadvantage as usual.\n\n" +
    "**On a map with places,** it applies by itself and the roll says who flanks (\"Flanking: Brenna\"). It applies in the runner, in the fights the server plays and at the AI table, and the AI weighs it: a creature picks a square that flanks when it can. **With no map, or when someone has no place on it,** the roll prompt of a melee attack offers it as a tick, off until the attacker chooses it. A character's own attack from the sheet offers it the same way during a live fight.",
  dmOnly: false,
});

// ── Massive Damage ────────────────────────────────────────────────────────────
registerOptionalRule({
  key: "massive_damage",
  name: "Massive Damage",
  summary: "Taking half your max HP in one hit forces a CON save or drop to 0.",
  description:
    "When a creature takes damage from a single source equal to or greater than **half its hit point maximum**, it must succeed on a **DC 15 Constitution saving throw** or suffer a random effect on the System Shock table.\n\n" +
    "**In a fight the runner starts,** a single hit of that size that leaves the creature standing adds a waiting card, \"Massive damage\", with the Constitution save (DC 15) and a note to roll the System Shock effect. It is judged on the whole hit (all its damage parts added up), never on two small hits, and not when the hit drops the creature to 0. Ask for the save, roll it or mark it, then apply the note or skip it, as with any waiting event.",
  dmOnly: false,
});

// ── Morale ────────────────────────────────────────────────────────────────────
registerOptionalRule({
  key: "morale",
  name: "Morale",
  summary:
    "NPCs and monsters may flee or surrender when things go badly for them.",
  description:
    "Whenever a significant threat occurs (a monster's ally is slain, the monster drops below half HP, or the situation clearly turns against it), the DM may call for a **DC 10 Wisdom saving throw**.\n\n" +
    "On a failure the creature attempts to flee, surrenders, or becomes frightened at DM discretion. Mindless creatures, undead, and creatures immune to the frightened condition are unaffected.\n\n" +
    "**In a fight the runner starts,** the card \"Morale\" waits for you when a monster or NPC on the opposition first drops below half its hit points, and when one of its side is slain. Each creature is asked once for each of the two causes, and a death among friends makes **one** card that lists every friend asked. Constructs, undead, creatures of Intelligence 3 or less, creatures that cannot be frightened and creatures whose morale you set to fight on are left out. The card only asks: a creature the app plays still breaks by its own tactics at its own point, and you decide what a failed save means.",
  dmOnly: false,
});

// ── Lingering Injuries ────────────────────────────────────────────────────────
registerOptionalRule({
  key: "lingering_injuries",
  name: "Lingering Injuries",
  summary: "Critical hits and dropping to 0 HP can leave lasting wounds.",
  description:
    "When a character suffers a critical hit or is reduced to 0 hit points, the DM may roll on the **Lingering Injuries** table (DMG p.272) to determine a lasting consequence.\n\n" +
    "Injuries heal when a character regains all their hit points, unless the description specifies otherwise. They add grim realism and make combat consequences feel lasting.\n\n" +
    "**In a fight the runner starts,** a character who takes the damage of a critical hit, or is reduced to 0 hit points, adds a waiting card \"Lingering injury\" (at most one for each blow) with a note to roll on your table's injuries. There is no save; apply the note to keep it on the character for the fight, or skip it.",
  dmOnly: false,
});

// ── Slow Natural Healing ──────────────────────────────────────────────────────
registerOptionalRule({
  key: "slow_natural_healing",
  name: "Slow Natural Healing",
  summary:
    "Characters don't regain HP at the end of a long rest without spending Hit Dice.",
  description:
    "With this rule, characters regain Hit Dice (not hit points) at the end of a long rest. To regain hit points, a character must spend Hit Dice during or after a long rest (the normal benefit of rolling them during a short rest).\n\n" +
    "**In the rest dialog,** a long rest then shows the hit dice roll of a short rest (roll them on screen or with your own dice), says \"You regain no hit points from the rest itself\", and heals only what the dice gave. The dice are spent first and the edition then gives back its share of them: half of the character's total, at least one, in 2014; every spent die in 2024. A short rest is as it was.\n\n" +
    "This makes healing resources more precious and encourages players to seek out healers, potions, and safe resting places.",
  dmOnly: false,
});
