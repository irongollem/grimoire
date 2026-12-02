/**
 * Grimoire Options, wave 1 (#1296): the feats players most often ask for that the open books do not carry, written for
 * Dungeon Grimoire from what each feat does.
 *
 * Authoring rules (the issue's, kept here so the next author meets them before writing a line):
 * - Written from the mechanics, never from a page: fresh wording, our own order and examples.
 * - Everything a sheet or a fight uses is data (`mechanics`, `ability_increase`, `prerequisites`); the description is a
 *   short read for people.
 * - A common option name is fine. No named characters, places or books, and nothing that says or implies where else the
 *   option appears.
 * - A 2014 row and a 2024 row where the rules differ; a 2014 row only where the 2024 rules have no such feat or cover it
 *   another way (the Fighting Style feats, Eldritch Invocations, Metamagic as a class feature).
 *
 *   npx tsx --tsconfig tsconfig.node.json scripts/grimoire-options/feats.ts > body.sql
 */
import { pathToFileURL } from "node:url";
import type { FeatAbilityIncrease, FeatPrerequisites, FeatureMechanics } from "../../src/rules/features/mechanics.types.ts";

export const SOURCE_KEY = "grimoire-options";

type Ruleset = "2014" | "2024";

export interface GrimoireFeat {
  key: string;
  name: string;
  /** The editions this feat has a row in. */
  rulesets: readonly Ruleset[];
  /** 2024's category; 2014 has none. */
  category?: "general" | "origin";
  /** Paragraphs, then the benefits as a list. Per edition where the wording must differ. */
  intro: string;
  benefits: string[] | Record<Ruleset, string[]>;
  prerequisite?: Partial<Record<Ruleset, { text: string; data: FeatPrerequisites }>>;
  abilityIncrease?: FeatAbilityIncrease | Partial<Record<Ruleset, FeatAbilityIncrease>>;
  mechanics: FeatureMechanics | Partial<Record<Ruleset, FeatureMechanics>>;
}

const MENTAL: FeatAbilityIncrease = { abilities: ["int", "wis", "cha"], amount: 1, split: false, max: 20 };
const plusOne = (...abilities: FeatAbilityIncrease["abilities"]): FeatAbilityIncrease => ({ abilities, amount: 1, split: false, max: 20 });
const LEVEL_FOUR = { text: "Level 4+", data: { level: 4 } as FeatPrerequisites };
const FEAT = "feat_ability_increase" as const;

/** The library's id of a spell in one edition. */
const spellId = (slug: string, ruleset: Ruleset) => (ruleset === "2014" ? `srd_srd_${slug}` : `srd_srd_2024_${slug}`);

export const FEATS: readonly GrimoireFeat[] = [
  {
    key: "artificer_initiate",
    name: "Artificer Initiate",
    rulesets: ["2014"],
    intro: "You have picked up enough of the tinkerer's craft to coax a little magic out of tools and gadgets.",
    benefits: [
      "You learn one cantrip of your choice from the Artificer spell list.",
      "You learn one 1st-level spell of your choice from the Artificer spell list. You can cast it once without a spell slot and regain that use when you finish a long rest; you can also cast it with any spell slots you have.",
      "Intelligence is your spellcasting ability for these spells.",
      "You gain proficiency with one type of artisan's tools of your choice, and you can use those tools as a spellcasting focus for any spell you cast that uses Intelligence.",
    ],
    mechanics: {
      choices: [
        { key: "artificer_initiate_cantrip", label: "Artificer Initiate cantrip", pick: { kind: "spell", lists: ["Artificer"], level: 0, free_cast: false }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false },
        { key: "artificer_initiate_spell", label: "Artificer Initiate spell", pick: { kind: "spell", lists: ["Artificer"], level: 1, free_cast: true }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false },
      ],
    },
  },
  {
    key: "chef",
    name: "Chef",
    rulesets: ["2014", "2024"],
    category: "general",
    intro: "A warm meal on the road does more than fill a stomach. You know how to cook one that puts the heart back into tired companions.",
    benefits: [
      "Increase your Constitution or Wisdom by 1, to a maximum of 20.",
      "You gain proficiency with cook's utensils.",
      "At the end of a short rest, if you spent it cooking with your utensils and ingredients at hand, you and up to four plus your proficiency bonus companions who eat what you made each regain an extra 1d8 hit points when they spend Hit Dice.",
      "After an hour of cooking, or at the end of a long rest, you can make a number of treats equal to your proficiency bonus. A creature can eat one as a bonus action to gain temporary hit points equal to your proficiency bonus. The treats lose their savour after 8 hours.",
    ],
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: plusOne("con", "wis"),
    mechanics: {
      grants: { tools: ["Cook's Utensils"] },
      uses: { key: "chef_treats", label: "Treats", amount: { kind: "proficiency" }, recharge: "long", pool: false },
    },
  },
  {
    key: "crusher",
    name: "Crusher",
    rulesets: ["2014", "2024"],
    category: "general",
    intro: "You hit hard enough to move people, and you know where to land a blow so that it leaves an opening.",
    benefits: [
      "Increase your Strength or Constitution by 1, to a maximum of 20.",
      "Once on each of your turns, when you hit a creature with an attack that deals bludgeoning damage, you can shove it 5 feet to an unoccupied space, provided it is no more than one size larger than you.",
      "When you score a critical hit that deals bludgeoning damage, attack rolls against that creature have advantage until the start of your next turn.",
    ],
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: plusOne("str", "con"),
    mechanics: {},
  },
  {
    key: "eldritch_adept",
    name: "Eldritch Adept",
    rulesets: ["2014"],
    intro: "A scrap of forbidden lore has stuck with you: a single eldritch trick, bent to your will.",
    benefits: [
      "You learn one Eldritch Invocation of your choice. If it has a prerequisite, you can choose it only if you are a warlock and meet it.",
      "When you gain a level, you can replace the invocation with another one you could choose.",
    ],
    prerequisite: { "2014": { text: "The Spellcasting or Pact Magic feature", data: { spellcasting: true } } },
    mechanics: {
      choices: [
        { key: "eldritch_adept_invocation", label: "Eldritch Adept invocation", pick: { kind: "option", set: "eldritch_invocation" }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: true },
      ],
    },
  },
  {
    key: "fey_touched",
    name: "Fey Touched",
    rulesets: ["2014", "2024"],
    category: "general",
    intro: "A brush with the twilight courts left a trace on you: a step that skips through space, and a second gift of their kind of magic.",
    benefits: [
      "Increase your Intelligence, Wisdom or Charisma by 1, to a maximum of 20. That ability is your spellcasting ability for this feat's spells.",
      "You learn misty step and one 1st-level spell of your choice from the divination or enchantment school.",
      "You can cast each of these spells once without a spell slot, regaining that use when you finish a long rest. You can also cast them with any spell slots you have.",
    ],
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: MENTAL,
    mechanics: {
      "2014": {
        grants: { spells: [{ spell_id: spellId("misty_step", "2014"), casting_ability: FEAT, free_cast: { uses: 1, resets_on: "long_rest" } }] },
        choices: [{ key: "fey_touched_spell", label: "Fey Touched spell", pick: { kind: "spell", lists: [], level: 1, free_cast: true, schools: ["divination", "enchantment"] }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false }],
      },
      "2024": {
        grants: { spells: [{ spell_id: spellId("misty_step", "2024"), casting_ability: FEAT, free_cast: { uses: 1, resets_on: "long_rest" } }] },
        choices: [{ key: "fey_touched_spell", label: "Fey Touched spell", pick: { kind: "spell", lists: [], level: 1, free_cast: true, schools: ["divination", "enchantment"] }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false }],
      },
    },
  },
  {
    key: "fighting_initiate",
    name: "Fighting Initiate",
    rulesets: ["2014"],
    intro: "Drill and hard practice have given you one fighting habit that a trained soldier would recognise.",
    benefits: [
      "You learn one Fighting Style of your choice. You cannot take a style you already have from another feature.",
      "When you gain a level that grants you an Ability Score Improvement, you can swap this style for another one.",
    ],
    prerequisite: { "2014": { text: "Proficiency with a martial weapon", data: {} } },
    mechanics: {
      choices: [{ key: "fighting_style", label: "Fighting Style", pick: { kind: "option", set: "fighting_style" }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false }],
    },
  },
  {
    key: "gunner",
    name: "Gunner",
    rulesets: ["2014"],
    intro: "Powder, shot and a steady hand: you are at home with weapons most people are wary of standing near.",
    benefits: [
      "Increase your Dexterity by 1, to a maximum of 20.",
      "You gain proficiency with firearms.",
      "Loading a firearm never slows you down: you ignore its loading property.",
      "Being within 5 feet of a hostile creature does not give you disadvantage on ranged attack rolls.",
    ],
    abilityIncrease: plusOne("dex"),
    mechanics: {},
  },
  {
    key: "metamagic_adept",
    name: "Metamagic Adept",
    rulesets: ["2014"],
    intro: "You have learned to twist the shape of a spell as it leaves your hands, the way some sorcerers do by instinct.",
    benefits: [
      "You learn two Metamagic options of your choice. You can use only one Metamagic option on a spell when you cast it, unless an option says otherwise.",
      "You gain 2 sorcery points to spend on Metamagic only. You regain them when you finish a long rest.",
      "When you gain a level that grants you an Ability Score Improvement, you can replace one of these options with another.",
    ],
    prerequisite: { "2014": { text: "The Spellcasting or Pact Magic feature", data: { spellcasting: true } } },
    mechanics: {
      choices: [{ key: "metamagic_adept_options", label: "Metamagic Adept options", pick: { kind: "option", set: "metamagic" }, count: { kind: "per_grant", amount: 2 }, replace_on_level_up: false }],
      uses: { key: "metamagic_adept_points", label: "Metamagic points", amount: { kind: "fixed", value: 2 }, recharge: "long", pool: true },
    },
  },
  {
    key: "piercer",
    name: "Piercer",
    rulesets: ["2014", "2024"],
    category: "general",
    intro: "You know where the gaps in a guard are, and how to find them with a point.",
    benefits: [
      "Increase your Strength or Dexterity by 1, to a maximum of 20.",
      "Once on each of your turns, when you hit with an attack that deals piercing damage, you can reroll one of its damage dice and must use the new roll.",
      "When you score a critical hit that deals piercing damage, roll one additional damage die of the same kind when you work out the extra damage.",
    ],
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: plusOne("str", "dex"),
    mechanics: {},
  },
  {
    key: "poisoner",
    name: "Poisoner",
    rulesets: ["2014", "2024"],
    category: "general",
    intro: "You treat venom as a craft: you know how to brew it, how to carry it, and how to make it bite through a hardy constitution.",
    benefits: {
      "2014": [
        "When you deal poison damage, you ignore the target's resistance to poison damage.",
        "You can coat a weapon or a piece of ammunition with poison as a bonus action rather than an action.",
        "You gain proficiency with the poisoner's kit. With an hour of work and 50 gp of materials you can brew a dose of potent poison. A creature hit by a weapon coated with it must succeed on a DC 14 Constitution saving throw or take 2d8 poison damage and be poisoned until the end of your next turn.",
      ],
      "2024": [
        "Increase your Dexterity or Intelligence by 1, to a maximum of 20.",
        "When you deal poison damage, you ignore the target's resistance to poison damage.",
        "You gain proficiency with the poisoner's kit. With an hour of work and 50 gp of materials you can brew doses of potent poison equal to your proficiency bonus. Coating a weapon or a piece of ammunition with a dose is a bonus action, and a creature it hits must succeed on a Constitution saving throw (DC 8 plus your proficiency bonus and the ability you increased with this feat) or take 2d8 poison damage and be poisoned until the end of your next turn.",
      ],
    },
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: { "2024": plusOne("dex", "int") },
    mechanics: { grants: { tools: ["Poisoner's Kit"] } },
  },
  {
    key: "shadow_touched",
    name: "Shadow Touched",
    rulesets: ["2014", "2024"],
    category: "general",
    intro: "Time spent in the realm of shadow taught you to fade from sight, and left a darker gift beside it.",
    benefits: [
      "Increase your Intelligence, Wisdom or Charisma by 1, to a maximum of 20. That ability is your spellcasting ability for this feat's spells.",
      "You learn invisibility and one 1st-level spell of your choice from the illusion or necromancy school.",
      "You can cast each of these spells once without a spell slot, regaining that use when you finish a long rest. You can also cast them with any spell slots you have.",
    ],
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: MENTAL,
    mechanics: {
      "2014": {
        grants: { spells: [{ spell_id: spellId("invisibility", "2014"), casting_ability: FEAT, free_cast: { uses: 1, resets_on: "long_rest" } }] },
        choices: [{ key: "shadow_touched_spell", label: "Shadow Touched spell", pick: { kind: "spell", lists: [], level: 1, free_cast: true, schools: ["illusion", "necromancy"] }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false }],
      },
      "2024": {
        grants: { spells: [{ spell_id: spellId("invisibility", "2024"), casting_ability: FEAT, free_cast: { uses: 1, resets_on: "long_rest" } }] },
        choices: [{ key: "shadow_touched_spell", label: "Shadow Touched spell", pick: { kind: "spell", lists: [], level: 1, free_cast: true, schools: ["illusion", "necromancy"] }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false }],
      },
    },
  },
  {
    key: "skill_expert",
    name: "Skill Expert",
    rulesets: ["2014", "2024"],
    category: "general",
    intro: "You have put in the hours on something until it became second nature, and picked up a new knack along the way.",
    benefits: [
      "Increase one ability score of your choice by 1, to a maximum of 20.",
      "You gain proficiency in one skill of your choice.",
      "Choose one skill you are proficient in. You gain expertise in it: your proficiency bonus is doubled for any ability check you make with it.",
    ],
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: plusOne("str", "dex", "con", "int", "wis", "cha"),
    mechanics: {
      choices: [
        { key: "skill_expert_proficiency", label: "Skill Expert skill", pick: { kind: "skill", from: [] }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false },
        { key: "skill_expert_expertise", label: "Skill Expert expertise", pick: { kind: "expertise", thieves_tools: false }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false },
      ],
    },
  },
  {
    key: "slasher",
    name: "Slasher",
    rulesets: ["2014", "2024"],
    category: "general",
    intro: "Your cuts go where they hurt the most: behind the knee, across the sword arm.",
    benefits: [
      "Increase your Strength or Dexterity by 1, to a maximum of 20.",
      "Once on each of your turns, when you hit a creature with an attack that deals slashing damage, you can reduce its speed by 10 feet until the start of your next turn.",
      "When you score a critical hit that deals slashing damage, the creature has disadvantage on attack rolls until the start of your next turn.",
    ],
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: plusOne("str", "dex"),
    mechanics: {},
  },
  {
    key: "telekinetic",
    name: "Telekinetic",
    rulesets: ["2014", "2024"],
    category: "general",
    intro: "You can move things without touching them, and with a sharp thought you can move people too.",
    benefits: [
      "Increase your Intelligence, Wisdom or Charisma by 1, to a maximum of 20.",
      "You learn the mage hand cantrip, using the ability you increased as your spellcasting ability. You can cast it without verbal or somatic components, the hand can be invisible, and its range is 30 feet longer.",
      "As a bonus action, you can push one creature you can see within 30 feet of you. It must succeed on a Strength saving throw (DC 8 plus your proficiency bonus and the ability you increased) or be moved 5 feet toward or away from you. A creature can choose to fail.",
    ],
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: MENTAL,
    mechanics: {
      "2014": {
        activation: "bonus_action",
        effect: { kind: "save", area: "one creature within 30 ft", save: { ability: "str", success: "none", dc_ability: FEAT } },
        grants: { spells: [{ spell_id: spellId("mage_hand", "2014"), casting_ability: FEAT }] },
      },
      "2024": {
        activation: "bonus_action",
        effect: { kind: "save", area: "one creature within 30 ft", save: { ability: "str", success: "none", dc_ability: FEAT } },
        grants: { spells: [{ spell_id: spellId("mage_hand", "2024"), casting_ability: FEAT }] },
      },
    },
  },
  {
    key: "telepathic",
    name: "Telepathic",
    rulesets: ["2014", "2024"],
    category: "general",
    intro: "Your thoughts carry. You can speak straight into another mind, and listen in when you need to.",
    benefits: [
      "Increase your Intelligence, Wisdom or Charisma by 1, to a maximum of 20.",
      "You can speak telepathically to any creature you can see within 60 feet of you. It understands you only if it knows a language you speak, and it cannot answer you this way.",
      "You can cast detect thoughts without a spell slot or components, using the ability you increased as your spellcasting ability. You regain that use when you finish a long rest, and you can also cast it with any spell slots you have.",
    ],
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: MENTAL,
    mechanics: {
      "2014": { grants: { spells: [{ spell_id: spellId("detect_thoughts", "2014"), casting_ability: FEAT, free_cast: { uses: 1, resets_on: "long_rest" } }] } },
      "2024": { grants: { spells: [{ spell_id: spellId("detect_thoughts", "2024"), casting_ability: FEAT, free_cast: { uses: 1, resets_on: "long_rest" } }] } },
    },
  },
];

const perRuleset = <T extends object>(value: T | Partial<Record<Ruleset, T>> | undefined, ruleset: Ruleset, isPer: (v: object) => boolean): T | undefined => {
  if (value === undefined) return undefined;
  return isPer(value) ? (value as Partial<Record<Ruleset, T>>)[ruleset] : (value as T);
};
const isPerRuleset = (v: object): boolean => Object.keys(v).length > 0 && Object.keys(v).every((k) => k === "2014" || k === "2024");

/** One feat, one edition: the row as it is stored. */
export function featRow(feat: GrimoireFeat, ruleset: Ruleset) {
  const benefits = Array.isArray(feat.benefits) ? feat.benefits : feat.benefits[ruleset];
  const description = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: feat.intro }] },
      { type: "bulletList", content: benefits.map((b) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: b }] }] })) },
    ],
  };
  const prerequisite = feat.prerequisite?.[ruleset];
  return {
    name: feat.name,
    ruleset,
    conceptual_key: feat.key,
    source_record_key: `${SOURCE_KEY}_${feat.key}_${ruleset}`,
    feat_category: ruleset === "2024" ? (feat.category ?? "general") : null,
    prerequisite: prerequisite?.text ?? null,
    prerequisites: prerequisite !== undefined && Object.keys(prerequisite.data).length > 0 ? prerequisite.data : null,
    ability_increase: perRuleset(feat.abilityIncrease, ruleset, (v) => isPerRuleset(v) && !("abilities" in v)) ?? null,
    mechanics: perRuleset(feat.mechanics, ruleset, isPerRuleset) ?? {},
    description: JSON.stringify(description),
  };
}

export function allRows() {
  return FEATS.flatMap((f) => f.rulesets.map((r) => featRow(f, r)));
}

const q = (s: string): string => `'${s.replace(/'/g, "''")}'`;
const qj = (v: unknown): string => (v === null ? "null" : `${q(JSON.stringify(v))}::jsonb`);

export function featsSql(): string {
  const values = allRows()
    .map((r) => `  (${q(r.name)}, ${q(r.ruleset)}, ${q(r.conceptual_key)}, ${q(r.source_record_key)}, ${r.feat_category === null ? "null" : q(r.feat_category)}, ${r.prerequisite === null ? "null" : q(r.prerequisite)}, ${qj(r.prerequisites)}, ${qj(r.ability_increase)}, ${qj(r.mechanics)}, ${q(r.description)})`)
    .join(",\n");
  return `insert into public.class_features
  (name, kind, ruleset, conceptual_key, source, source_document_key, source_record_key, feat_category, prerequisite, prerequisites, ability_increase, mechanics, description, repeatable, provenance)
select v.name, 'feat', v.ruleset, v.conceptual_key, '${SOURCE_KEY}', '${SOURCE_KEY}', v.source_record_key, v.feat_category, v.prerequisite, v.prerequisites, v.ability_increase, v.mechanics, v.description, false,
       jsonb_build_object('document', jsonb_build_object('key', '${SOURCE_KEY}', 'publisher', jsonb_build_object('name', 'Dungeon Grimoire')))
  from (values
${values}
  ) as v(name, ruleset, conceptual_key, source_record_key, feat_category, prerequisite, prerequisites, ability_increase, mechanics, description)
 where not exists (select 1 from public.class_features f
                    where f.user_id is null and f.source_document_key = '${SOURCE_KEY}' and f.source_record_key = v.source_record_key);
`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.stdout.write(featsSql());
}
