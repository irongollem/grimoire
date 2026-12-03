/**
 * The Artificer's infusions (#1296 wave 3): one `class_features` row each, in Grimoire Classes (`grimoire-system`), the
 * book the Artificer's own features come from. Written for Dungeon Grimoire from what each infusion does, under the
 * Grimoire Options authoring rules (`../grimoire-options/feats.ts`): our own words and order, never a page.
 *
 * How the app reads them: `mechanics.option_of` says the row is one option of the `artificer_infusion` set and from
 * which artificer level it is offered. Infuse Item's `infusions_known` choice lists every such row (a DM's own row with
 * `option_of` is a homebrew infusion and is listed too), and a character stores the row ids it picked.
 *
 * They are not gated by an enabled book: the Artificer itself is not, and an Artificer with nothing to infuse is a
 * broken class, not a missing option.
 *
 * What an infusion does happens to the item, not the artificer, so the rows carry no engine mechanics beyond the set
 * and the level: the words say it, and the player applies it to the item.
 *
 *   npx tsx --tsconfig tsconfig.node.json scripts/grimoire-classes/infusions.ts > body.sql
 */
import { pathToFileURL } from "node:url";
import type { FeatureMechanics } from "../../src/rules/features/mechanics.types.ts";
import { descriptionOf, notYetHeldSql, provenanceSql, q, qj, recordKey } from "../grimoire-options/rows.ts";

export const INFUSION_BOOK = "grimoire-system" as const;

export interface GrimoireInfusion {
  key: string;
  name: string;
  /** The artificer level it is offered from. */
  minLevel: number;
  intro: string;
  benefits: string[];
}

const REPLICATE_INTRO = "For the artificer who would rather build a well-known wonder than wait to stumble on one.";
const replicate = (key: string, item: string, minLevel: number): GrimoireInfusion => ({
  key: `replicate_${key}`,
  name: `Replicate Magic Item: ${item}`,
  minLevel,
  intro: REPLICATE_INTRO,
  benefits: [
    `You can make a ${item}, and it works exactly as the magic item of that name does, attunement included if that item needs it.`,
    "Each item you can replicate is a separate infusion to learn.",
  ],
});

export const INFUSIONS: readonly GrimoireInfusion[] = [
  {
    key: "armor_of_magical_strength",
    name: "Armor of Magical Strength",
    minLevel: 2,
    intro: "For the slight or the bookish who still have to haul, climb and keep their footing in a brawl.",
    benefits: [
      "Made from a suit of armor, which its wearer attunes to. It holds 6 charges and regains 1d6 of them each dawn.",
      "Staying upright: when a shove, a trip or anything else would leave the wearer prone, they spend a charge and their reaction and keep standing.",
      "Borrowed brawn: on any Strength check or Strength saving throw, the wearer can spend a charge to add their Intelligence modifier.",
    ],
  },
  {
    key: "enhanced_arcane_focus",
    name: "Enhanced Arcane Focus",
    minLevel: 2,
    intro: "For the caster who wants each bolt to land, cover or no cover.",
    benefits: [
      "A target crouched behind half cover gets no protection from it against spell attacks made through this focus, and those attacks have +1 to hit (+2 once you reach artificer level 10).",
      "Made from a rod, a staff or a wand, which its holder attunes to.",
    ],
  },
  {
    key: "enhanced_defense",
    name: "Enhanced Defense",
    minLevel: 2,
    intro: "For whoever stands at the front of the line and takes the blows meant for everyone else.",
    benefits: [
      "Infuse a suit of armor or a shield and its bearer's Armor Class improves by 1, or by 2 once you reach artificer level 10.",
    ],
  },
  {
    key: "enhanced_weapon",
    name: "Enhanced Weapon",
    minLevel: 2,
    intro: "For the friend who fights with an ordinary blade and deserves a better one.",
    benefits: [
      "Infuse any simple or martial weapon and its attack and damage rolls improve by 1, or by 2 once you reach artificer level 10.",
    ],
  },
  {
    key: "homunculus_servant",
    name: "Homunculus Servant",
    minLevel: 2,
    intro: "For the tinkerer who wants an extra pair of hands, and a small one that flies.",
    benefits: [
      "Its heart is a gem or crystal worth at least 100 gp, around which you build a tiny flying construct that serves you and counts your allies as friends. It lasts until it falls to 0 hit points or you build another.",
      "Your long reach: a touch spell you cast can travel through it, delivered with its reaction while it is no more than 120 feet from you.",
      "Your bonus action gives it orders, a ranged spell attack among them (your spell attack bonus, 1d4 + your proficiency bonus force damage on a hit). Without orders it takes the Dodge action. It has no initiative of its own and takes its turn immediately after yours.",
      "Sturdiness: Armor Class 13, a flying speed of 30 feet, and hit points of 1 + your Intelligence modifier + your artificer level.",
    ],
  },
  {
    key: "mind_sharpener",
    name: "Mind Sharpener",
    minLevel: 2,
    intro: "For the spellcaster who keeps losing hold of a spell the moment someone lands a hit.",
    benefits: [
      "A spell that should have slipped stays held: the wearer turns a failed Constitution save to keep concentration into a success, at the cost of a charge and their reaction.",
      "Made from a suit of armor or a set of robes, with 4 charges and 1d4 of them back each dawn.",
    ],
  },
  {
    key: "repeating_shot",
    name: "Repeating Shot",
    minLevel: 2,
    intro: "For the archer who never wants to stop and reload, or reach for an empty quiver.",
    benefits: [
      "No more reloading: the weapon ignores the loading property, and when nothing is nocked or chambered it conjures a magic shot of its own, gone the moment the attack is decided.",
      "Its ranged attacks have +1 to the attack and damage rolls.",
      "Made from a simple or martial weapon that uses ammunition, which its wielder attunes to.",
    ],
  },
  {
    key: "returning_weapon",
    name: "Returning Weapon",
    minLevel: 2,
    intro: "For the thrower who hates walking across the battlefield to pick their weapon back up.",
    benefits: [
      "A simple or martial weapon with the thrown property that comes home: right after a thrown attack it returns to the hand that threw it.",
      "+1 to its attack and damage rolls.",
    ],
  },
  {
    key: "many_handed_pouch",
    name: "Many-Handed Pouch",
    minLevel: 2,
    intro: "For a party that splits up but still needs to pass each other the healing potion.",
    benefits: [
      "Two to five pouches, infused together, share one inside with the room of a single pouch: drop something into one and it can be drawn out of any of the others.",
      "Carried too far apart, more than 100 miles from the rest of its set, a pouch is an empty bag that takes nothing in until it comes closer.",
      "End the infusion and whatever the pouches held lands in one of them; roll to see which.",
    ],
  },
  {
    key: "boots_of_the_winding_path",
    name: "Boots of the Winding Path",
    minLevel: 6,
    intro: "For the skirmisher who likes to step back out of a bad position as easily as they stepped in.",
    benefits: [
      "Retrace a step: with a bonus action the wearer teleports up to 15 feet back to an unoccupied space they stood in earlier this turn, if they can see it.",
      "Made from a pair of boots, which their wearer attunes to.",
    ],
  },
  {
    key: "radiant_weapon",
    name: "Radiant Weapon",
    minLevel: 6,
    intro: "For the frontliner who wants to light the way and dazzle whatever answers back.",
    benefits: [
      "Blinding flare: when an attack hits the wielder, they can spend a charge and their reaction to make the attacker save with Constitution against your spell save DC. On a failure it is blinded until the end of its next turn.",
      "It has 4 charges and recovers 1d4 at dawn.",
      "A light to carry: a bonus action wakes it to bright light for 30 feet and dim light 30 feet past that, and another puts it out.",
      "Made from a simple or martial weapon, which its wielder attunes to. Its attack and damage rolls have +1.",
    ],
  },
  {
    key: "repulsion_shield",
    name: "Repulsion Shield",
    minLevel: 6,
    intro: "For the defender who answers a blow by sending the attacker flying.",
    benefits: [
      "Answering a blow: after a melee attack hits its bearer, they can spend a charge and their reaction to throw the attacker back as far as 15 feet.",
      "Made from a shield, which its bearer attunes to: +1 Armor Class while it is carried, 4 charges, and 1d4 of them back each dawn.",
    ],
  },
  {
    key: "resistant_armor",
    name: "Resistant Armor",
    minLevel: 6,
    intro: "For the party that knows what is waiting for them: the dragon's breath, the lich's touch, the storm.",
    benefits: [
      "As you infuse the armor, name one damage type: acid, cold, fire, force, lightning, necrotic, poison, psychic, radiant or thunder. Its attuned wearer has resistance to that type.",
    ],
  },
  {
    key: "spell_refueling_ring",
    name: "Spell-Refueling Ring",
    minLevel: 6,
    intro: "For the caster who always runs dry one spell too early.",
    benefits: [
      "Its attuned wearer can take an action to recover one spent spell slot, 3rd level at most. After that the ring sleeps until the next dawn.",
    ],
  },
  {
    key: "helm_of_awareness",
    name: "Helm of Awareness",
    minLevel: 10,
    intro: "For the lookout who is never the one caught napping.",
    benefits: [
      "Its attuned wearer cannot be surprised while they are not incapacitated, and rolls initiative with advantage.",
      "Made from a helmet.",
    ],
  },
  {
    key: "arcane_propulsion_armor",
    name: "Arcane Propulsion Armor",
    minLevel: 14,
    intro: "For the fighter who wants their armor to hit back, and the adventurer missing a limb who wants it back.",
    benefits: [
      "Part of the wearer: once attuned, the armor stays on until its wearer chooses to take it off, and it stands in for any lost hand, arm, foot or leg.",
      "Force gauntlets: with an empty hand, the wearer strikes with a magic weapon they are proficient with for 1d8 force damage on a hit, or hurls it (range 20/60 feet) and it flies back to the armor afterwards.",
      "Its wearer walks 5 feet faster.",
    ],
  },
  replicate("alchemy_jug", "Alchemy Jug", 2),
  replicate("bag_of_holding", "Bag of Holding", 2),
  replicate("goggles_of_night", "Goggles of Night", 2),
  replicate("rope_of_climbing", "Rope of Climbing", 2),
  replicate("sending_stones", "Sending Stones", 2),
  replicate("wand_of_magic_detection", "Wand of Magic Detection", 2),
  replicate("boots_of_elvenkind", "Boots of Elvenkind", 6),
  replicate("cloak_of_elvenkind", "Cloak of Elvenkind", 6),
  replicate("gloves_of_thievery", "Gloves of Thievery", 6),
  replicate("helm_of_comprehending_languages", "Helm of Comprehending Languages", 6),
  replicate("lantern_of_revealing", "Lantern of Revealing", 6),
  replicate("cloak_of_protection", "Cloak of Protection", 10),
];

/** One infusion as it is stored: a 2014 feature of Grimoire Classes. */
export function infusionRow(infusion: GrimoireInfusion) {
  const mechanics: FeatureMechanics = { option_of: { set: "artificer_infusion", min_level: infusion.minLevel } };
  return {
    name: infusion.name,
    ruleset: "2014" as const,
    conceptual_key: `infusion_${infusion.key}`,
    source_record_key: recordKey(`infusion_${infusion.key}`, "2014", INFUSION_BOOK),
    mechanics,
    description: descriptionOf(infusion.intro, infusion.benefits),
  };
}

export const infusionRows = () => INFUSIONS.map(infusionRow);

export function infusionsSql(): string {
  const values = infusionRows()
    .map((r) => `  (${q(r.name)}, ${q(r.conceptual_key)}, ${q(r.source_record_key)}, ${qj(r.mechanics)}, ${q(r.description)})`)
    .join(",\n");
  return `insert into public.class_features
  (name, kind, ruleset, conceptual_key, source, source_document_key, source_record_key, mechanics, description, tags, provenance)
select v.name, 'feature', '2014', v.conceptual_key, '${INFUSION_BOOK}', '${INFUSION_BOOK}', v.source_record_key, v.mechanics, v.description,
       array['artificer', 'infusion'], ${provenanceSql(INFUSION_BOOK)}
  from (values
${values}
  ) as v(name, conceptual_key, source_record_key, mechanics, description)
${notYetHeldSql(INFUSION_BOOK)}
`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.stdout.write(infusionsSql());
}
