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
    intro: "You spend your spare hours at a workbench, and some of what you build hums with magic.",
    benefits: [
      "What you can now cast: one cantrip and one 1st-level spell from the Artificer list, both cast with Intelligence.",
      "Once per long rest, the 1st-level spell costs no slot. Any other casting of it can be paid for with a spell slot.",
      "Tools: choose a kind of artisan's tools and become proficient with it. The same tools serve as a focus for spells you cast with Intelligence.",
    ],
    mechanics: {
      choices: [
        { key: "artificer_initiate_cantrip", label: "Artificer Initiate cantrip", pick: { kind: "spell", lists: ["Artificer"], level: 0, free_cast: false, casting_ability: "int" }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false },
        { key: "artificer_initiate_spell", label: "Artificer Initiate spell", pick: { kind: "spell", lists: ["Artificer"], level: 1, free_cast: true, casting_ability: "int" }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false },
      ],
    },
  },
  {
    key: "chef",
    name: "Chef",
    rulesets: ["2014", "2024"],
    category: "general",
    intro: "Your pot is the heart of the camp, and a hot meal from you leaves everyone steadier on their feet.",
    benefits: [
      "Between fights: take a short rest cooking, with cook's utensils and ingredients to hand, and you and up to 4 plus your proficiency bonus other diners each heal an extra 1d8 whenever they roll a Hit Die that rest.",
      "Treats: after an hour of cooking, or at the close of a long rest, you hold a number of treats equal to your proficiency bonus. Eating one is a bonus action and grants temporary hit points equal to your proficiency bonus. A treat is stale after 8 hours.",
      "You are proficient with cook's utensils.",
      "Raise Constitution or Wisdom by 1, up to a cap of 20.",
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
    intro: "You fight like a falling beam, and a good hit from you is a shove as much as a wound.",
    benefits: [
      "In a fight: the first time each turn you hit and deal bludgeoning damage, you can move the target 5 feet to an unoccupied space. A target more than one size larger than you stays where it is.",
      "On a critical hit that deals bludgeoning damage, every attack roll against that creature has advantage until your next turn begins.",
      "Raise Strength or Constitution by 1, up to a cap of 20.",
    ],
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: plusOne("str", "con"),
    mechanics: {},
  },
  {
    key: "eldritch_adept",
    name: "Eldritch Adept",
    rulesets: ["2014"],
    intro: "You dabbled in a pact's secrets without ever signing one, and some of it stuck.",
    benefits: [
      "Take one Eldritch Invocation. One with a prerequisite is open to you only if you are a warlock who meets it.",
      "Changing your mind: each time you gain a level, you can replace it with another invocation you qualify for.",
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
    intro: "A glimmer of the twilight courts clings to you, and a step through the mist is never far off.",
    benefits: [
      "What you can now cast: misty step, and one 1st-level spell of your choice from the divination or enchantment school.",
      "Each of those two spells can be cast once per long rest without a slot. Spell slots can fuel them at other times.",
      "The ability score you raise below is the one you cast these spells with.",
      "Raise Intelligence, Wisdom or Charisma by 1, up to a cap of 20.",
    ],
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: MENTAL,
    mechanics: {
      "2014": {
        grants: { spells: [{ spell_id: spellId("misty_step", "2014"), casting_ability: FEAT, free_cast: { uses: 1, resets_on: "long_rest" } }] },
        choices: [{ key: "fey_touched_spell", label: "Fey Touched spell", pick: { kind: "spell", lists: [], level: 1, free_cast: true, schools: ["divination", "enchantment"], casting_ability: "feat_ability_increase" }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false }],
      },
      "2024": {
        grants: { spells: [{ spell_id: spellId("misty_step", "2024"), casting_ability: FEAT, free_cast: { uses: 1, resets_on: "long_rest" } }] },
        choices: [{ key: "fey_touched_spell", label: "Fey Touched spell", pick: { kind: "spell", lists: [], level: 1, free_cast: true, schools: ["divination", "enchantment"], casting_ability: "feat_ability_increase" }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false }],
      },
    },
  },
  {
    key: "fighting_initiate",
    name: "Fighting Initiate",
    rulesets: ["2014"],
    intro: "Years of drill left you with one fighting habit you never lost.",
    benefits: [
      "Pick a Fighting Style that you have not already gained from another source.",
      "Whenever a level grants you an Ability Score Improvement, you can trade this style for a different one.",
    ],
    prerequisite: { "2014": { text: "Proficiency with a martial weapon", data: {} } },
    mechanics: {
      choices: [{ key: "fighting_initiate_style", label: "Fighting Style", pick: { kind: "option", set: "fighting_style" }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false }],
    },
  },
  {
    key: "gunner",
    name: "Gunner",
    rulesets: ["2014"],
    intro: "Gunfire does not rattle you, and your aim stays steady where others scramble for cover.",
    benefits: [
      "Firearms: you are proficient with them, and their loading property does not apply to you.",
      "Point blank: hostile creatures within 5 feet of you do not give you disadvantage on ranged attack rolls.",
      "Raise Dexterity by 1, up to a cap of 20.",
    ],
    abilityIncrease: plusOne("dex"),
    mechanics: {},
  },
  {
    key: "metamagic_adept",
    name: "Metamagic Adept",
    rulesets: ["2014"],
    intro: "You picked up a sorcerer's tricks without the bloodline to go with them.",
    benefits: [
      "Choose two Metamagic options. A single spell can carry only one of them, unless an option says otherwise.",
      "You have 2 sorcery points to spend on Metamagic and nothing else. A long rest restores them.",
      "Whenever a level grants you an Ability Score Improvement, you can swap one of your two options for another.",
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
    intro: "You know exactly where a point goes in, and you make the most of it when it does.",
    benefits: [
      "In a fight: once per turn, after a hit that deals piercing damage, you may reroll one of its damage dice and take the new number.",
      "On a critical hit that deals piercing damage, roll one more die of the same type for the extra damage.",
      "Raise Strength or Dexterity by 1, up to a cap of 20.",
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
    intro: "Your satchel of vials is as much a part of you as your weapon, and your enemies learn that the hard way.",
    benefits: {
      "2014": [
        "In a fight: poison damage you deal ignores the target's resistance to poison, and applying poison to a weapon or ammunition costs you a bonus action instead of an action.",
        "Brewing: you are proficient with the poisoner's kit. An hour of work and 50 gp of materials make one dose of potent poison. A creature hit by a weapon coated with it makes a DC 14 Constitution save, or takes 2d8 poison damage and is poisoned until the end of your next turn.",
      ],
      "2024": [
        "In a fight: poison damage you deal ignores the target's resistance to poison. Coating a weapon or ammunition takes a bonus action, and a creature hit by it makes a Constitution save (DC 8 plus your proficiency bonus plus the ability you raised) or takes 2d8 poison damage and is poisoned until the end of your next turn.",
        "Brewing: you are proficient with the poisoner's kit. An hour of work and 50 gp of materials make a number of doses of potent poison equal to your proficiency bonus.",
        "Raise Dexterity or Intelligence by 1, up to a cap of 20.",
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
    intro: "A thread of shadow trails behind you, and fading out of sight is only the start of what it does.",
    benefits: [
      "What you can now cast: invisibility, and one 1st-level spell of your choice from the illusion or necromancy school.",
      "Each of those two spells can be cast once per long rest without a slot. Spell slots can fuel them at other times.",
      "The ability score you raise below is the one you cast these spells with.",
      "Raise Intelligence, Wisdom or Charisma by 1, up to a cap of 20.",
    ],
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: MENTAL,
    mechanics: {
      "2014": {
        grants: { spells: [{ spell_id: spellId("invisibility", "2014"), casting_ability: FEAT, free_cast: { uses: 1, resets_on: "long_rest" } }] },
        choices: [{ key: "shadow_touched_spell", label: "Shadow Touched spell", pick: { kind: "spell", lists: [], level: 1, free_cast: true, schools: ["illusion", "necromancy"], casting_ability: "feat_ability_increase" }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false }],
      },
      "2024": {
        grants: { spells: [{ spell_id: spellId("invisibility", "2024"), casting_ability: FEAT, free_cast: { uses: 1, resets_on: "long_rest" } }] },
        choices: [{ key: "shadow_touched_spell", label: "Shadow Touched spell", pick: { kind: "spell", lists: [], level: 1, free_cast: true, schools: ["illusion", "necromancy"], casting_ability: "feat_ability_increase" }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false }],
      },
    },
  },
  {
    key: "skill_expert",
    name: "Skill Expert",
    rulesets: ["2014", "2024"],
    category: "general",
    intro: "Everyone at the table turns to you when the question is how a thing is done.",
    benefits: [
      "A new skill: you become proficient in one skill of your choice.",
      "Mastery: pick a skill you are proficient in and gain expertise in it, so your proficiency bonus is doubled on its ability checks.",
      "Raise one ability score of your choice by 1, up to a cap of 20.",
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
    intro: "Where others swing wide, you cut for the joints and tendons.",
    benefits: [
      "In a fight: once per turn, a hit that deals slashing damage slows the target. Its speed drops by 10 feet until the start of your next turn.",
      "On a critical hit that deals slashing damage, the target also has disadvantage on attack rolls until the start of your next turn.",
      "Raise Strength or Dexterity by 1, up to a cap of 20.",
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
    intro: "Small objects drift to your palm, and with a little more will, so can a person be nudged across a room.",
    benefits: [
      "In a fight: as a bonus action, choose a creature you can see within 30 feet. It makes a Strength save against DC 8 plus your proficiency bonus plus the ability you raised. On a failure you move it 5 feet closer to you or farther away. A creature that wants to be moved can skip the save.",
      "What you can now cast: mage hand, using the ability you raised. You cast it without verbal or somatic components, the hand can be invisible, and its range is 30 feet longer than normal.",
      "Raise Intelligence, Wisdom or Charisma by 1, up to a cap of 20.",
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
    intro: "Your thoughts do not stay behind your eyes, and other minds are open doors to you.",
    benefits: [
      "Talking: speak mind to mind with any creature you can see within 60 feet. It understands you only if you share a language, and it cannot answer you this way.",
      "What you can now cast: detect thoughts, using the ability you raised and with no components. One casting per long rest costs no slot, and spell slots pay for any others.",
      "Raise Intelligence, Wisdom or Charisma by 1, up to a cap of 20.",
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
  return `-- A spell a feat grants outright is named by its library id, which a database without the library (a fresh replay, CI) lacks:
-- such a grant is left out rather than written dangling (supabase/checks/content_integrity.sql). Production has every one.
create function pg_temp.known_spells(m jsonb) returns jsonb language sql stable as $$
  select case
    when jsonb_typeof(m #> '{grants,spells}') is distinct from 'array' then m
    else coalesce(
      (select jsonb_set(m, '{grants,spells}', jsonb_agg(g.value order by g.ordinality))
         from jsonb_array_elements(m #> '{grants,spells}') with ordinality g
        where exists (select 1 from public.library_spells s where s.id = g.value ->> 'spell_id')
       having count(*) > 0),
      m #- '{grants,spells}')
  end
$$;

insert into public.class_features
  (name, kind, ruleset, conceptual_key, source, source_document_key, source_record_key, feat_category, prerequisite, prerequisites, ability_increase, mechanics, description, repeatable, provenance)
select v.name, 'feat', v.ruleset, v.conceptual_key, '${SOURCE_KEY}', '${SOURCE_KEY}', v.source_record_key, v.feat_category, v.prerequisite, v.prerequisites, v.ability_increase, pg_temp.known_spells(v.mechanics), v.description, false,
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
