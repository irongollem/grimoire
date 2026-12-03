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
  intro: "For the cleric whose god goes with every swing and every cantrip, whichever domain they serve.",
  benefits: [
    "In a fight: once per turn, when a weapon attack or a cantrip of yours damages a creature, it takes 1d8 radiant damage on top.",
    "This comes at 8th level and stands where Divine Strike or Potent Spellcasting would, whichever one your domain grants.",
  ],
  mechanics: {
    riders: [
      { label: "Blessed Strikes", dice: { kind: "fixed" as const, expression: "1d8" }, damage_type: "radiant", applies_to: "weapon" as const, once_per_turn: true },
      { label: "Blessed Strikes", dice: { kind: "fixed" as const, expression: "1d8" }, damage_type: "radiant", applies_to: "cantrip" as const, once_per_turn: true },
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
    intro: "For the ranger who never settled on one stretch of wild country and learned instead to be at home wherever the road runs.",
    benefits: [
      "On the road, from 6th level: you move 5 feet farther each turn on foot, and rivers and rock faces no longer slow you down.",
      "Worn down, from 10th level: each short rest clears one level of exhaustion. In a fight, an action steadies you for 1d8 + your Wisdom modifier temporary hit points (never less than 1), a number of times equal to your proficiency bonus before a long rest restores them.",
      "Words and know-how, from 1st level: you learn two languages of your choice, and a skill you are already proficient in becomes one of your expertises.",
    ],
    mechanics: {
      // The two languages stay in the words: no pick chooses a language, as with Artificer Initiate's tools (feats.ts).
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
    intro: "For the hunter who reads the fight in front of them and picks out the one creature that has to fall first.",
    benefits: [
      "In a fight: the first time each turn that you hit your quarry and damage it, add one more die of that damage type, a d4 at first, a d6 from 6th level and a d8 from 14th.",
      "Picking a quarry: when one of your attack rolls hits a creature, you can make it your quarry. It stays your quarry for a minute at most and ends early if your concentration breaks. You can do this as many times as your proficiency bonus, and a long rest gives them all back.",
    ],
    mechanics: {
      uses: perLongRest("favored_foe", "Favored Foe"),
      scaling: { label: "Favored Foe", values: { "1": "1d4", "6": "1d6", "14": "1d8" } },
      // Any attack roll that hits counts: a weapon, a bare fist, or a spell (`spell` is any spell's roll, the nearest target to a spell attack).
      riders: [
        { label: "Favored Foe", dice: { kind: "scaling" }, applies_to: "weapon", once_per_turn: true },
        { label: "Favored Foe", dice: { kind: "scaling" }, applies_to: "unarmed", once_per_turn: true },
        { label: "Favored Foe", dice: { kind: "scaling" }, applies_to: "spell", once_per_turn: true },
      ],
    },
  },
  {
    key: "primal_awareness",
    conceptualKey: "primal_awareness",
    name: "Primal Awareness",
    replacesClass: "Ranger",
    replaces: "primeval_awareness",
    intro: "For the ranger who listens to the wild instead of scouting it, and finds it answers more plainly with every year.",
    benefits: [
      "Spells you gain as you rise, on top of the ranger spells you know and never needing to be learned: speak with animals at 3rd level, speak with plants at 9th, locate creature at 13th and commune with nature at 17th.",
      "Casting them: each one works once without a slot and comes back after a long rest. Past that, a slot casts it like any of your other ranger spells.",
      "Beast sense, the spell for borrowing an animal's senses, joins them at 5th level. Grimoire's open spell lists lack it, so a table that plays with it adds it to the character's spells by hand.",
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
    intro: "For the ranger who would rather not be seen at all, and whom leaf, mist and shadow are glad to hide.",
    benefits: [
      "In a fight: as a bonus action you vanish from sight, invisible until the start of your next turn. You can do this as many times as your proficiency bonus, all of them back after a long rest.",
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
