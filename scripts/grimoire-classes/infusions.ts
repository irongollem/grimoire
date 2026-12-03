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
      "Muscle on demand: the attuned wearer can spend a charge to add their Intelligence modifier to a Strength check or Strength saving throw.",
      "Staying upright: when something would knock the wearer prone, they can spend a charge as a reaction and stay on their feet.",
      "Charges: 6, and the armor gets 1d6 of them back each dawn.",
      "Goes on a suit of armor. Needs attunement.",
    ],
  },
  {
    key: "enhanced_arcane_focus",
    name: "Enhanced Arcane Focus",
    minLevel: 2,
    intro: "For the caster who wants each bolt to land, cover or no cover.",
    benefits: [
      "Spell attacks made through it gain +1 to hit, rising to +2 when you reach 10th level as an artificer.",
      "Those spell attacks also ignore half cover.",
      "Goes on a rod, a staff or a wand. Needs attunement.",
    ],
  },
  {
    key: "enhanced_defense",
    name: "Enhanced Defense",
    minLevel: 2,
    intro: "For whoever stands at the front of the line and takes the blows meant for everyone else.",
    benefits: [
      "Whoever wears the armor or carries the shield gets +1 Armor Class, and +2 once you are a 10th-level artificer.",
      "Goes on a suit of armor or a shield.",
    ],
  },
  {
    key: "enhanced_weapon",
    name: "Enhanced Weapon",
    minLevel: 2,
    intro: "For the friend who fights with an ordinary blade and deserves a better one.",
    benefits: [
      "Attack and damage rolls with it get +1, and +2 once you are a 10th-level artificer.",
      "Goes on a simple or martial weapon.",
    ],
  },
  {
    key: "homunculus_servant",
    name: "Homunculus Servant",
    minLevel: 2,
    intro: "For the tinkerer who wants an extra pair of hands, and a small one that flies.",
    benefits: [
      "You build a tiny construct around the infused gem. It is friendly to you and your companions, obeys you, and keeps going until it drops to 0 hit points or you make another.",
      "In a fight it rolls no initiative of its own: it acts right after you. Left alone it only Dodges; spend a bonus action and it does what you tell it, including a ranged spell attack that uses your spell attack bonus and deals 1d4 + your proficiency bonus force damage.",
      "Your reach through it: when you cast a spell with a range of touch, it can deliver the spell as a reaction if it is within 120 feet of you.",
      "Its numbers: Armor Class 13, a flying speed of 30 feet, and hit points equal to 1 + your Intelligence modifier + your artificer level.",
      "Goes on a gem or crystal worth at least 100 gp.",
    ],
  },
  {
    key: "mind_sharpener",
    name: "Mind Sharpener",
    minLevel: 2,
    intro: "For the spellcaster who keeps losing hold of a spell the moment someone lands a hit.",
    benefits: [
      "When the wearer fails a Constitution saving throw to keep their concentration, they can spend a charge as a reaction to succeed instead.",
      "Charges: 4, and it gets 1d4 of them back each dawn.",
      "Goes on a suit of armor or a set of robes.",
    ],
  },
  {
    key: "repeating_shot",
    name: "Repeating Shot",
    minLevel: 2,
    intro: "For the archer who never wants to stop and reload, or reach for an empty quiver.",
    benefits: [
      "Ranged attacks with it get +1 to attack and damage rolls.",
      "It ignores the loading property, and with nothing loaded it makes its own magic ammunition as it fires. A shot it made vanishes as soon as it hits or misses.",
      "Goes on a simple or martial weapon with the ammunition property. Needs attunement.",
    ],
  },
  {
    key: "returning_weapon",
    name: "Returning Weapon",
    minLevel: 2,
    intro: "For the thrower who hates walking across the battlefield to pick their weapon back up.",
    benefits: [
      "Attack and damage rolls with it get +1.",
      "Thrown, it flies back into the thrower's hand as soon as the attack is over.",
      "Goes on a simple or martial weapon with the thrown property.",
    ],
  },
  {
    key: "many_handed_pouch",
    name: "Many-Handed Pouch",
    minLevel: 2,
    intro: "For a party that splits up but still needs to pass each other the healing potion.",
    benefits: [
      "Every infused pouch opens onto the same hidden space, which holds as much as one pouch would. Anything put into one can be taken out of any other.",
      "A pouch works only while it is within 100 miles of another of the set; further away it is empty and takes nothing in.",
      "If the infusion ends, everything in the shared space falls into one of the pouches, picked at random.",
      "Goes on two to five pouches at once.",
    ],
  },
  {
    key: "boots_of_the_winding_path",
    name: "Boots of the Winding Path",
    minLevel: 6,
    intro: "For the skirmisher who likes to step back out of a bad position as easily as they stepped in.",
    benefits: [
      "As a bonus action the wearer teleports up to 15 feet, to an unoccupied space they can see that they already stood in earlier this turn.",
      "Goes on a pair of boots. Needs attunement.",
    ],
  },
  {
    key: "radiant_weapon",
    name: "Radiant Weapon",
    minLevel: 6,
    intro: "For the frontliner who wants to light the way and dazzle whatever answers back.",
    benefits: [
      "Attack and damage rolls with it get +1.",
      "Lantern: as a bonus action the wielder makes it shed bright light for 30 feet and dim light for 30 feet beyond, or puts it out.",
      "Glare: when a creature hits the wielder with an attack, the wielder can spend a charge as a reaction. The attacker makes a Constitution saving throw against your spell save DC or is blinded until the end of its next turn.",
      "Charges: 4, and it gets 1d4 of them back each dawn.",
      "Goes on a simple or martial weapon. Needs attunement.",
    ],
  },
  {
    key: "repulsion_shield",
    name: "Repulsion Shield",
    minLevel: 6,
    intro: "For the defender who answers a blow by sending the attacker flying.",
    benefits: [
      "Whoever carries it gets +1 Armor Class.",
      "When a melee attack hits them, they can spend a charge as a reaction to push the attacker up to 15 feet away.",
      "Charges: 4, and it gets 1d4 of them back each dawn.",
      "Goes on a shield. Needs attunement.",
    ],
  },
  {
    key: "resistant_armor",
    name: "Resistant Armor",
    minLevel: 6,
    intro: "For the party that knows what is waiting for them: the dragon's breath, the lich's touch, the storm.",
    benefits: [
      "The wearer has resistance to one damage type, chosen when you infuse the armor: acid, cold, fire, force, lightning, necrotic, poison, psychic, radiant or thunder.",
      "Goes on a suit of armor. Needs attunement.",
    ],
  },
  {
    key: "spell_refueling_ring",
    name: "Spell-Refueling Ring",
    minLevel: 6,
    intro: "For the caster who always runs dry one spell too early.",
    benefits: [
      "Once a day, as an action, the wearer gets back one spent spell slot of 3rd level or lower. The ring is ready again at dawn.",
      "Goes on a ring. Needs attunement.",
    ],
  },
  {
    key: "helm_of_awareness",
    name: "Helm of Awareness",
    minLevel: 10,
    intro: "For the lookout who is never the one caught napping.",
    benefits: [
      "The wearer has advantage on initiative rolls.",
      "Nothing surprises them while they are not incapacitated.",
      "Goes on a helmet. Needs attunement.",
    ],
  },
  {
    key: "arcane_propulsion_armor",
    name: "Arcane Propulsion Armor",
    minLevel: 14,
    intro: "For the fighter who wants their armor to hit back, and the adventurer missing a limb who wants it back.",
    benefits: [
      "Its gauntlets are magic melee weapons the wearer is proficient with and can use only with an empty hand. Each deals 1d8 force damage on a hit, can be thrown (range 20/60 feet) and flies back to its place after the throw.",
      "Speed: the wearer's walking speed rises by 5 feet.",
      "Fitted for good: the armor cannot be taken off against the wearer's will, and it stands in for any missing hand, arm, foot or leg.",
      "Goes on a suit of armor. Needs attunement.",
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
