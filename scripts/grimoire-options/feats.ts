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
    intro: "Gadgets and workshop know-how have taught you a few tricks that look a lot like tinkering.",
    benefits: [
      "Pick one cantrip and one 1st-level spell from the Artificer list. Intelligence is your spellcasting ability for both.",
      "The 1st-level spell is free to cast once, and that use comes back after a long rest. Spell slots can power it too.",
      "Choose a type of artisan's tools and become proficient with it. Those tools also work as your focus for spells you cast with Intelligence.",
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
    intro: "Good food carries a party further than rest alone, and you know how to make it.",
    benefits: [
      "Your Constitution or Wisdom rises by 1 (no higher than 20).",
      "You are proficient with cook's utensils.",
      "Spend a short rest cooking, with utensils and ingredients to hand, and you and up to 4 plus your proficiency bonus diners heal an extra 1d8 each time they roll a Hit Die that rest.",
      "After an hour of cooking, or at the end of a long rest, you have treats equal to your proficiency bonus. Eating one takes a bonus action and grants temporary hit points equal to your proficiency bonus. A treat goes stale after 8 hours.",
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
    intro: "Your blows land with weight, and sometimes that is enough to rearrange a fight.",
    benefits: [
      "Your Strength or Constitution rises by 1 (no higher than 20).",
      "Once per turn, a hit that deals bludgeoning damage lets you slide the target 5 feet into an empty space. It can be at most one size larger than you.",
      "A critical hit that deals bludgeoning damage gives attackers advantage against that creature until the start of your next turn.",
    ],
    prerequisite: { "2024": LEVEL_FOUR },
    abilityIncrease: plusOne("str", "con"),
    mechanics: {},
  },
  {
    key: "eldritch_adept",
    name: "Eldritch Adept",
    rulesets: ["2014"],
    intro: "A fragment of forbidden lore has lodged in your mind, and you have learned to put it to work.",
    benefits: [
      "Choose one Eldritch Invocation. If it has a prerequisite, you may take it only as a warlock who meets it.",
      "Whenever you gain a level, you may trade it for a different invocation you qualify for.",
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
    intro: "The twilight courts left their mark on you, and their magic answers when you call.",
    benefits: [
      "Your Intelligence, Wisdom or Charisma rises by 1 (no higher than 20). The one you raise is your spellcasting ability for this feat's spells.",
      "You gain misty step, plus a 1st-level spell of your choice from the divination or enchantment school.",
      "Each of the two is free to cast once per long rest. Spell slots can power them too.",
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
    intro: "Hard drill left you with one fighting habit that stays sharp.",
    benefits: [
      "Pick a Fighting Style you do not already have from another source.",
      "Whenever a level gives you an Ability Score Improvement, you may swap this style for a different one.",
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
    intro: "You are at ease with powder and shot, in situations that make other people flinch.",
    benefits: [
      "Your Dexterity rises by 1 (no higher than 20).",
      "You are proficient with firearms.",
      "The loading property of firearms does not apply to you.",
      "Hostile creatures within 5 feet of you do not impose disadvantage on your ranged attack rolls.",
    ],
    abilityIncrease: plusOne("dex"),
    mechanics: {},
  },
  {
    key: "metamagic_adept",
    name: "Metamagic Adept",
    rulesets: ["2014"],
    intro: "A little sorcerous knack lets you reshape spells as you cast them.",
    benefits: [
      "Choose two Metamagic options. Unless an option says otherwise, a spell can carry only one of them.",
      "You have a pool of 2 sorcery points that can be spent on Metamagic only. A long rest refills it.",
      "At each level that grants an Ability Score Improvement, you may swap one of your options for another.",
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
    intro: "Points find gaps, and you know where to put one.",
    benefits: [
      "Your Strength or Dexterity rises by 1 (no higher than 20).",
      "Once per turn, after a hit that deals piercing damage, you may reroll one of its damage dice and keep the new result.",
      "A critical hit that deals piercing damage adds one more die of the same type to the extra damage.",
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
    intro: "Venom is a craft to you: you brew it, carry it, and make it work on bodies that resist it.",
    benefits: {
      "2014": [
        "Poison damage you deal ignores the target's resistance to poison.",
        "Putting poison on a weapon or ammunition costs a bonus action instead of an action.",
        "You are proficient with the poisoner's kit. An hour of work and 50 gp of materials brews one dose of potent poison. A creature struck by a weapon coated with it makes a DC 14 Constitution save, or takes 2d8 poison damage and is poisoned until the end of your next turn.",
      ],
      "2024": [
        "Your Dexterity or Intelligence rises by 1 (no higher than 20).",
        "Poison damage you deal ignores the target's resistance to poison.",
        "You are proficient with the poisoner's kit. An hour of work and 50 gp of materials brews doses of potent poison equal to your proficiency bonus. Coating a weapon or ammunition with a dose takes a bonus action. A creature it hits makes a Constitution save (DC 8 plus your proficiency bonus plus the ability you raised with this feat), or takes 2d8 poison damage and is poisoned until the end of your next turn.",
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
    intro: "Shadow left its mark on you, and vanishing is the least of what you picked up.",
    benefits: [
      "Your Intelligence, Wisdom or Charisma rises by 1 (no higher than 20). The one you raise is your spellcasting ability for this feat's spells.",
      "You gain invisibility, plus a 1st-level spell of your choice from the illusion or necromancy school.",
      "Each of the two is free to cast once per long rest. Spell slots can power them too.",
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
    intro: "Long practice made one skill second nature, and you picked up another along the way.",
    benefits: [
      "Any one ability score of your choice rises by 1 (no higher than 20).",
      "You become proficient in a skill of your choice.",
      "Pick a skill you are proficient in. You gain expertise in it, which doubles your proficiency bonus on its ability checks.",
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
    intro: "Your edge finds the places that slow people down.",
    benefits: [
      "Your Strength or Dexterity rises by 1 (no higher than 20).",
      "Once per turn, a hit that deals slashing damage cuts the target's speed by 10 feet until the start of your next turn.",
      "A critical hit that deals slashing damage gives the target disadvantage on attack rolls until the start of your next turn.",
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
    intro: "Things move when you will them to, and so, with a sharp thought, do people.",
    benefits: [
      "Your Intelligence, Wisdom or Charisma rises by 1 (no higher than 20).",
      "Mage hand is yours, cast with the ability you raised. It needs no spoken or gestured components, the hand can be invisible, and it reaches 30 feet further than usual.",
      "As a bonus action, pick a creature you can see within 30 feet. It makes a Strength save against DC 8 plus your proficiency bonus plus the ability you raised. On a failure you move it 5 feet toward you or away from you. A creature that wants to be moved needs no save.",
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
    intro: "Your thoughts carry, and you can reach into other minds.",
    benefits: [
      "Your Intelligence, Wisdom or Charisma rises by 1 (no higher than 20).",
      "Speak mind to mind with any creature you can see within 60 feet. It understands you only if it shares a language with you, and it cannot reply this way.",
      "Detect thoughts is yours, cast with the ability you raised and with no slot or components. You get one free cast per long rest, and spell slots cover any others.",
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
