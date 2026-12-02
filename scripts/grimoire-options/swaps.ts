/**
 * Grimoire Options, wave 2 (#1296): alternative class features, each one a feature a 2014 character may take in place
 * of one their class gives them. Written for Dungeon Grimoire from what each one does, under the same authoring rules as
 * the feats (`feats.ts`): our own words and order, worked out from the numbers, never from a page.
 *
 * How the app uses them (#1286): a row is a `class_features` feature whose `mechanics.replaces` names the replaced
 * feature's `conceptual_key` and `mechanics.replaces_class` its class. It is offered only while the campaign's
 * `alternative_class_features` rule is on and this book is enabled, only to a 2014 character, and it stands where the
 * feature it replaces stood, at the same levels. So everything a later level adds must be a level-keyed amount
 * (`by_level`, a spell grant's `level`); a one-off pick is a `known` count of 1, never `per_grant`, which would ask
 * again at every level the replaced feature is listed.
 *
 * Only replacements are here: an alternative that adds a feature without taking one away has no home in the engine yet.
 *
 *   npx tsx --tsconfig tsconfig.node.json scripts/grimoire-options/swaps.ts > body.sql
 */
import { pathToFileURL } from "node:url";
import type { FeatureMechanics, FeatureUses } from "../../src/rules/features/mechanics.types.ts";
import { NOT_YET_HELD_SQL, PROVENANCE_SQL, SOURCE_KEY, descriptionOf, knownSpellsFunctionSql, q, qj, recordKey, spellId } from "./rows.ts";

export interface GrimoireSwap {
  /** The row's own record key part. Two rows share a `conceptualKey` when one option replaces either of two features. */
  key: string;
  conceptualKey: string;
  name: string;
  /** The class whose feature it replaces, and that feature's `conceptual_key`. */
  replacesClass: string;
  replaces: string;
  intro: string;
  benefits: string[];
  /** Everything but `replaces` and `replaces_class`, which come from the fields above. */
  mechanics: Omit<FeatureMechanics, "replaces" | "replaces_class">;
}

const perLongRest = (key: string, label: string): FeatureUses => ({ key, label, amount: { kind: "proficiency" }, recharge: "long", pool: false });
const rangerSpell = (slug: string, level: number) => ({ spell_id: spellId(slug, "2014"), level, casting_ability: "wis" as const, free_cast: { uses: 1, resets_on: "long_rest" as const } });

const BLESSED_STRIKES = {
  conceptualKey: "blessed_strikes",
  name: "Blessed Strikes",
  replacesClass: "Cleric",
  intro: "Whatever your domain, your god's favour now rides on both your blade and your cantrips.",
  benefits: [
    "One extra 1d8 radiant damage a turn: add it to a weapon attack or a cantrip that has just damaged a creature.",
    "Taken at 8th level, in place of the Divine Strike or the Potent Spellcasting your domain would give you.",
  ],
  mechanics: {
    riders: [
      { label: "Blessed Strikes", dice: { kind: "fixed" as const, expression: "1d8" }, damage_type: "radiant", applies_to: "weapon" as const, once_per_turn: true },
      { label: "Blessed Strikes", dice: { kind: "fixed" as const, expression: "1d8" }, damage_type: "radiant", applies_to: "spell" as const, once_per_turn: true },
    ],
  },
};

export const SWAPS: readonly GrimoireSwap[] = [
  {
    key: "deft_explorer",
    conceptualKey: "deft_explorer",
    name: "Deft Explorer",
    replacesClass: "Ranger",
    replaces: "natural_explorer",
    intro: "No single stretch of country raised you. You learned the road by walking it, and each year on it makes you harder to stop.",
    benefits: [
      "1st level: two more languages of your choice, and expertise in one skill you are already proficient in (double your proficiency bonus on checks with it).",
      "6th level: +5 feet of walking speed, and you climb and swim as fast as you walk.",
      "10th level: spend an action for 1d8 + your Wisdom modifier temporary hit points (at least 1), as many times between long rests as your proficiency bonus. Every short rest also takes one level of exhaustion off you.",
    ],
    mechanics: {
      choices: [{ key: "deft_explorer_expertise", label: "Deft Explorer expertise", pick: { kind: "expertise", thieves_tools: false }, count: { kind: "known", values: { "1": 1 } }, replace_on_level_up: false }],
      // The climbing and swimming speeds stay in the words: an `as_walk` speed has no level to wait for.
      passive: [{ kind: "speed", mode: "walk", op: "add", value: [{ kind: "by_level", values: { "1": 0, "6": 5 } }] }],
      // The proficiency bonus as the ranger's level reads it (+4 at 10th, +5 at 13th, +6 at 17th), and none before 10th.
      uses: { key: "deft_explorer_tireless", label: "Tireless", amount: { kind: "by_level", values: { "1": 0, "10": 4, "13": 5, "17": 6 } }, recharge: "long", pool: false },
    },
  },
  {
    key: "favored_foe",
    conceptualKey: "favored_foe",
    name: "Favored Foe",
    replacesClass: "Ranger",
    replaces: "favored_enemy",
    intro: "You don't spend years studying one kind of enemy. You choose the one in front of you, and it learns what that means.",
    benefits: [
      "Land an attack roll on a creature and you may mark it. It stays marked for up to a minute while you hold your focus on it, exactly as you would hold a concentration spell.",
      "Once a turn, when your attack damages the marked creature, roll one more die of the same damage type: a d4, a d6 from 6th level, a d8 from 14th.",
      "Marks between long rests: your proficiency bonus.",
    ],
    mechanics: {
      uses: perLongRest("favored_foe", "Favored Foe"),
      scaling: { label: "Favored Foe", values: { "1": "1d4", "6": "1d6", "14": "1d8" } },
      riders: [{ label: "Favored Foe", dice: { kind: "scaling" }, applies_to: "weapon", once_per_turn: true }],
    },
  },
  {
    key: "primal_awareness",
    conceptualKey: "primal_awareness",
    name: "Primal Awareness",
    replacesClass: "Ranger",
    replaces: "primeval_awareness",
    intro: "The wild has many tongues, and as you grow you come to speak more of them.",
    benefits: [
      "Spells that join your ranger spells: speak with animals at 3rd level, speak with plants at 9th, locate creature at 13th, commune with nature at 17th. Each is always prepared and does not count against the ranger spells you know.",
      "Each of them has one free casting, no slot needed, back after a long rest. Your spell slots can cast them too.",
      "At 5th level the spell beast sense, which lets you borrow an animal's senses, belongs here as well. Grimoire's open spell lists do not carry it, so a table that uses it adds it to the character's spells by hand.",
    ],
    mechanics: {
      grants: { spells: [rangerSpell("speak_with_animals", 3), rangerSpell("speak_with_plants", 9), rangerSpell("locate_creature", 13), rangerSpell("commune_with_nature", 17)] },
    },
  },
  {
    key: "natures_veil",
    conceptualKey: "natures_veil",
    name: "Nature's Veil",
    replacesClass: "Ranger",
    replaces: "hide_in_plain_sight",
    intro: "Leaf, mist and shadow close around you at a thought.",
    benefits: [
      "Bonus action: you are invisible until your next turn begins.",
      "Uses between long rests: your proficiency bonus.",
    ],
    mechanics: { activation: "bonus_action", uses: perLongRest("natures_veil", "Nature's Veil") },
  },
  // One option, two rows: a domain gives either Divine Strike or Potent Spellcasting, and a row replaces one key.
  { key: "blessed_strikes_divine_strike", replaces: "divine_strike", ...BLESSED_STRIKES },
  { key: "blessed_strikes_potent_spellcasting", replaces: "potent_spellcasting", ...BLESSED_STRIKES },
];

/** One alternative as it is stored: a 2014 feature of this book. */
export function swapRow(swap: GrimoireSwap) {
  const mechanics: FeatureMechanics = { ...swap.mechanics, replaces: swap.replaces, replaces_class: swap.replacesClass };
  return {
    name: swap.name,
    ruleset: "2014" as const,
    conceptual_key: swap.conceptualKey,
    source_record_key: recordKey(swap.key, "2014"),
    mechanics,
    description: descriptionOf(swap.intro, swap.benefits),
  };
}

export const swapRows = () => SWAPS.map(swapRow);

export function swapsSql(): string {
  const values = swapRows()
    .map((r) => `  (${q(r.name)}, ${q(r.conceptual_key)}, ${q(r.source_record_key)}, ${qj(r.mechanics)}, ${q(r.description)})`)
    .join(",\n");
  return `${knownSpellsFunctionSql("create or replace")}
-- An alternative stands in for a feature an official 2014 row has. A database without the library (a fresh replay, CI)
-- has none of them, so the option is left out there rather than written pointing at nothing (content_integrity.sql).
insert into public.class_features
  (name, kind, ruleset, conceptual_key, source, source_document_key, source_record_key, mechanics, description, provenance)
select v.name, 'feature', '2014', v.conceptual_key, '${SOURCE_KEY}', '${SOURCE_KEY}', v.source_record_key, pg_temp.known_spells(v.mechanics), v.description,
       ${PROVENANCE_SQL}
  from (values
${values}
  ) as v(name, conceptual_key, source_record_key, mechanics, description)
${NOT_YET_HELD_SQL.replace(/;$/, "")}
   and exists (select 1 from public.class_features t
                where t.user_id is null and t.kind = 'feature' and t.ruleset = '2014'
                  and t.conceptual_key = v.mechanics ->> 'replaces' and not (t.mechanics ? 'replaces'));
`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.stdout.write(swapsSql());
}
