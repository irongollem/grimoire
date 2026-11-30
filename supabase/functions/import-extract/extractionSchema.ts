/**
 * The JSON Schema the extraction model is constrained to (#353).
 *
 * Split out of `index.ts` because it is a different kind of thing: this is the
 * *contract sent to the provider*, mirroring `src/types/documentImport.types.ts`,
 * while the handler next door is auth, credits, storage and persistence. Keeping
 * them apart means a change to the extraction shape is reviewable as a change to
 * the shape, without reading past a hundred lines of request plumbing — and it
 * keeps both files inside the 600-line soft cap.
 *
 * The mirroring is manual and has to stay that way: `documentImport.types.ts` is
 * a Vite/browser module and this is Deno, so it cannot be imported. Adding a
 * field to an `Extracted*` interface means adding it here too.
 *
 * `runImportSweep` (src/lib/documentImport/importSweep.ts) is what this
 * contract now feeds: every kind imports first, and only then does one
 * linking phase resolve every name reference this schema asks for — the new
 * `NPC_DATA.location_name`, `LOCATION_DATA.owner_npc_name`,
 * `FACTION_DATA.location_names`, and `QUEST_BEAT`'s own `location_name`/
 * `npc_names`/`monster_names`/`encounter_names`/`item_names`/`faction_names`
 * among them. Naming a kind that imports *later* in `IMPORT_ENTITY_KINDS`
 * (an NPC's `location_name`, say — `locations` extracts after `npcs`) is
 * exactly the case the old per-kind resolution could never have handled.
 */

import { SUGGESTED_KIN_RELATIONS } from "../_shared/connectionSuggestions.ts";
import { pairFor } from "../_shared/worldLinkCatalogue.ts";

// The bond and stance words the model may use, held to the World Web catalogue
// (#1084): a stance is a faction_faction link type, and each bond is a
// person_person type, or the named person's side of a directed one (a "mentor"
// is `mentor_of` stored from the named person, an "apprentice" from this NPC).
// src/lib/documentImport/importSweepWorldLinks.ts maps them to stored links.
const STANCE_TYPES = (pairFor("faction", "faction")?.pair.types ?? []).map((t) => t.key);
const BOND_TYPES = [
  "friend", "ally", "lover", "contact", "rival", "enemy", "chosen_family", "former_ally", "former_enemy",
  "mentor", "apprentice", "superior", "subordinate", "employer", "employee", "patron", "protege",
] as const;

// ── Extraction JSON Schema ───────────────────────────────────────────────────
//
// Built from the contract in src/types/documentImport.types.ts (read, not
// imported — that file is a Vite/browser module). `obj()`/`nullableObj()`
// mechanically attach `required: Object.keys(properties)` and
// `additionalProperties: false` to every object schema, which is what
// structured outputs require on *every* object, not just the top level — a
// hand-written `required` array drifts the moment a property is added and
// the array isn't; deriving it from the same `properties` object cannot.
//
// One deliberate divergence from the TS contract: `MonsterStatBlock.skills`
// is `Record<string, string>` (a free-form key map), which additionalProperties:
// false cannot express — a JSON Schema object with a closed property list has
// no way to accept an arbitrary skill name as a key. The wire schema below
// asks the model for an array of `{ skill, modifier }` pairs instead, and
// `normalizeStatBlockSkills()` below folds that array back into a
// `Record<string, string>` before anything is persisted — so the *shape this
// function stores* still matches `Partial<MonsterStatBlock>` exactly; only the
// shape asked of the model differs, and only where the contract forced it to.
//
// `spellcasting` is left out of the stat_block schema entirely on purpose:
// `SpellcastingBlock.entries[].spell_ids` is an array of foreign keys into
// `spells` rows that don't exist yet at extraction time (spells import in a
// later wizard step). Asking the model to fill it would only produce
// fabricated ids — the exact failure mode the type file's header comment
// warns against for every other FK-shaped field.
//
// A second divergence, forced by the same `required` rule: every optional
// field in the contract (`backstory?: string`) is required-but-nullable here,
// so the stored row carries `null` wherever the page was silent — not the
// omitted key the TS types describe. The client translates on read, in
// `src/lib/documentImport/sanitizeEntities.ts` (`stripNulls`); every mapper
// behind it guards `undefined` only, so a row that bypasses that function
// will throw on its first silent field.

function obj(properties: Record<string, unknown>): Record<string, unknown> {
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
}

function nullableObj(properties: Record<string, unknown>): Record<string, unknown> {
  return {
    type: ["object", "null"],
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

function nullableArrayOf(items: Record<string, unknown>): Record<string, unknown> {
  return { type: ["array", "null"], items };
}

const NULLABLE_STRING = { type: ["string", "null"] };

// Mirrors `LOCATION_TYPE_TIER`'s keys (src/lib/locations/tiers.ts), which is
// itself the TypeScript form of the DB's own `location_type_enum` (verified
// live 18 Sep 2026: `select enum_range(NULL::location_type_enum)` — 19
// members, exactly these). This file is Deno and `tiers.ts` is Vite, so the
// list has to be hand-copied rather than imported; `extractionSchemaLocationTypes.test.ts`
// (src/lib/documentImport/) pins the two lists equal so they cannot drift.
//
// Before this, `location_type` was a bare nullable string, and a real
// production extraction returned "mine", "mine room", "mountain", "underground
// region" — none of which `resolveEnum` (normalize.ts) can match, so every one
// of them silently landed as `other`. That mattered beyond cosmetics: `other`
// is not a type `private.location_can_hold_rooms` accepts, so a keyed area's
// own container could never satisfy the room-parent guard
// (`guard_location_room_parent`) no matter what the page actually said —
// constraining the wire schema to the real enum is the fix at the source.
const LOCATION_TYPE_ENUM = {
  type: ["string", "null"],
  enum: [
    "continent", "region", "country", "city", "town", "village", "district",
    "building", "room", "dungeon", "wilderness", "other", "world", "plane",
    "store", "tavern", "inn", "grounds", "wilds", null,
  ],
};
const NULLABLE_NUMBER = { type: ["number", "null"] };
const NULLABLE_INTEGER = { type: ["integer", "null"] };
const NULLABLE_BOOLEAN = { type: ["boolean", "null"] };
const NULLABLE_STRING_ARRAY = { type: ["array", "null"], items: { type: "string" } };
const CONFIDENCE = { type: "string", enum: ["complete", "partial"] };

const NAMED_DESC_ITEM = obj({ name: { type: "string" }, description: { type: "string" } });
const SKILL_ENTRY = obj({ skill: { type: "string" }, modifier: { type: "string" } });

const STAT_BLOCK_SCHEMA = nullableObj({
  armor_class: NULLABLE_INTEGER,
  hit_points: NULLABLE_STRING,
  speed: NULLABLE_STRING,
  str: NULLABLE_INTEGER,
  dex: NULLABLE_INTEGER,
  con: NULLABLE_INTEGER,
  int: NULLABLE_INTEGER,
  wis: NULLABLE_INTEGER,
  cha: NULLABLE_INTEGER,
  challenge_rating: NULLABLE_STRING,
  proficiency_bonus: NULLABLE_INTEGER,
  initiative_bonus: NULLABLE_INTEGER,
  saving_throws: NULLABLE_STRING,
  skills: nullableArrayOf(SKILL_ENTRY),
  damage_vulnerabilities: NULLABLE_STRING,
  damage_resistances: NULLABLE_STRING,
  damage_immunities: NULLABLE_STRING,
  condition_immunities: NULLABLE_STRING,
  senses: NULLABLE_STRING,
  languages: NULLABLE_STRING,
  special_abilities: nullableArrayOf(NAMED_DESC_ITEM),
  actions: nullableArrayOf(NAMED_DESC_ITEM),
  bonus_actions: nullableArrayOf(NAMED_DESC_ITEM),
  reactions: nullableArrayOf(NAMED_DESC_ITEM),
  legendary_resistance: NULLABLE_INTEGER,
  legendary_actions: nullableArrayOf(NAMED_DESC_ITEM),
  lair_actions: nullableArrayOf(NAMED_DESC_ITEM),
});

const MONSTER_DATA = obj({
  name: { type: "string" },
  monster_type: NULLABLE_STRING,
  size: NULLABLE_STRING,
  alignment: NULLABLE_STRING,
  description: NULLABLE_STRING,
  habitat: NULLABLE_STRING,
  stat_block: STAT_BLOCK_SCHEMA,
});

const NPC_BOND = obj({
  name: { type: "string" },
  type: { type: "string", enum: [...BOND_TYPES] },
});

const FACTION_STANCE = obj({
  name: { type: "string" },
  stance: { type: "string", enum: STANCE_TYPES },
});

const NPC_DATA = obj({
  name: { type: "string" },
  race: NULLABLE_STRING,
  alignment: NULLABLE_STRING,
  // A whole number of years ("45") when the page states or implies one, so the
  // importer can turn it into a birth year; otherwise the page's own wording.
  age: {
    type: ["string", "null"],
    description:
      "A whole number of years (e.g. \"45\") when the character's age is stated; otherwise a short description from the page, or null.",
  },
  occupation: NULLABLE_STRING,
  appearance: NULLABLE_STRING,
  personality: NULLABLE_STRING,
  backstory: NULLABLE_STRING,
  notes: NULLABLE_STRING,
  faction_name: NULLABLE_STRING,
  // Where this NPC is usually found → npcs.location_id, resolved by name in
  // the sweep's linking phase (documentImport.types.ts's own comment on this
  // field explains why: `locations` extracts *after* `npcs`).
  location_name: NULLABLE_STRING,
  // Family the page states, as what the NAMED person is to this NPC; resolved
  // by name in the sweep's linking phase into kin_links (#1083).
  kin: {
    type: ["array", "null"],
    description:
      "Family members of this NPC that the page names, each with what that person is to this NPC. For \"the Baron's son, Izek\", Izek's entry is { name: the Baron, relation: \"parent\" }. Only ties the page states; null if none.",
    items: obj({
      name: { type: "string" },
      relation: { type: "string", enum: [...SUGGESTED_KIN_RELATIONS] },
    }),
  },
  bonds: {
    type: ["array", "null"],
    description:
      "Ties to other named people that are not family, each with what that person is to this NPC. For \"Orsik, the smith's old mentor\", the smith's entry is { name: Orsik, type: \"mentor\" }; the named person is the mentor, employer, patron or superior for those four. Only ties the page states; null if none.",
    items: NPC_BOND,
  },
});

const LOCATION_DATA = obj({
  name: { type: "string" },
  location_type: LOCATION_TYPE_ENUM,
  description: NULLABLE_STRING,
  // A keyed area's boxed text. Most of the read-aloud prose in an adventure
  // chapter belongs to rooms rather than to narrative beats (14 of 17 blocks in
  // the reference chapter), so a location extracted without this loses the most
  // directly useful text on the page. It leads `locations.description` and
  // never `player_summary` — transcribed prose stays DM-only.
  read_aloud: NULLABLE_STRING,
  notes: NULLABLE_STRING,
  parent_name: NULLABLE_STRING,
  // Who owns/runs this place → locations.npc_owner_id.
  owner_npc_name: NULLABLE_STRING,
  // Loot found in this room → one loot_placements row per name (location_id
  // home), resolved in the sweep's linking phase. Mirrors QUEST_BEAT's own
  // item_names, which uses the same model for a beat's (non-room) loot.
  item_names: NULLABLE_STRING_ARRAY,
  // Roads out of this place to other places of the document, only where the
  // text states a distance → one location_roads row each, resolved by name in
  // the sweep's linking phase (src/lib/documentImport/importSweepRoads.ts).
  roads: {
    type: ["array", "null"],
    description:
      "Roads from this place to other named places, ONLY where the text states a distance (\"Brightwater lies 40 miles east along the coast road\"). Never estimate a distance. A travel time with no distance (\"two days by the High Road\") is skipped. `name` is the road's own name when the text gives one (\"the coast road\"), else null. `going` is road, track, river or sea; `terrain` is the ground: snow for snowbound tracks, difficult for mountain passes and marsh, sand for desert, else road (a made road) or open (open country with no road). Null if none.",
    items: obj({
      to_name: { type: "string" },
      distance: { type: "number" },
      unit: { type: "string", enum: ["mi", "km"] },
      name: NULLABLE_STRING,
      going: { type: "string", enum: ["road", "track", "river", "sea"] },
      terrain: { type: "string", enum: ["road", "open", "difficult", "sand", "snow"] },
    }),
  },
});

const ITEM_DATA = obj({
  name: { type: "string" },
  item_type: NULLABLE_STRING,
  subtype: NULLABLE_STRING,
  rarity: NULLABLE_STRING,
  requires_attunement: NULLABLE_BOOLEAN,
  attunement_requirements: NULLABLE_STRING,
  weight: NULLABLE_NUMBER,
  cost: NULLABLE_STRING,
  description: NULLABLE_STRING,
  armor_text: {
    ...NULLABLE_STRING,
    description: "Armour or shield only: the armour class exactly as printed, copied and never worked out or reworded (\"18\", \"11 + Dex modifier\", \"14 + Dex modifier (max 2)\", \"+1 (12 + Dex modifier)\", a shield's \"+2\"). Null for anything else.",
  },
  properties: NULLABLE_STRING_ARRAY,
  charges: NULLABLE_INTEGER,
  weapon_range: NULLABLE_STRING,
  versatile_damage: NULLABLE_STRING,
});

const SPELL_DATA = obj({
  name: { type: "string" },
  level: NULLABLE_INTEGER,
  school: NULLABLE_STRING,
  casting_time: NULLABLE_STRING,
  range: NULLABLE_STRING,
  duration: NULLABLE_STRING,
  components: NULLABLE_STRING_ARRAY,
  material: NULLABLE_STRING,
  concentration: NULLABLE_BOOLEAN,
  ritual: NULLABLE_BOOLEAN,
  description: NULLABLE_STRING,
  higher_levels: NULLABLE_STRING,
  classes: NULLABLE_STRING_ARRAY,
});

// A quest is a graph, not a blob (#829). Mirrors `ExtractedQuest`, which in
// turn reuses the generator's `QuestSpineBeatResult`/`QuestSpineRouteResult`/
// `QuestObjectiveResult` — one spine shape, two producers.
//
// `description`, `notes` and `rewards` are gone rather than deprecated.
// `quests.description`/`.notes` were dropped by #793 (their prose lived on a
// beat; the quest has had its own `dm_content` again since #1194, asked for as
// `dm_content` above) and `quests.rewards` by #799 (loot belongs to the beat that grants
// it). `rewards` in particular had gone on being *asked of the model* long
// after `mapExtractedQuest` stopped reading it — a field extracted, paid for
// in tokens, and dropped on the floor.
const QUEST_BEAT = obj({
  key: { type: "string" },
  title: { type: "string" },
  kind: { type: "string", enum: ["neutral", "combat", "social", "explore", "discovery"] },
  dm_content: NULLABLE_STRING,
  // Boxed text, verbatim from the page. The one field where a published
  // adventure hands the extractor a real typographic signal instead of asking
  // it to judge — see the prompt's read-aloud guidance in index.ts.
  read_aloud: NULLABLE_STRING,
  // What a player is shown of this beat: while it is rumoured, and once it is
  // revealed. Plain strings rather than NULLABLE_STRING on purpose, the only
  // two prose fields here that are: a beat with no reveal copy shows players
  // nothing at all, so "the page doesn't say" is not an answer the model may
  // give. Both are its own summary of the scene, never the source's sentences
  // (see the prompt's "What the players are shown of a beat").
  rumor_text: { type: "string" },
  reveal_text: { type: "string" },
  // Cross-entity references this scene involves, resolved by name in the
  // sweep's single linking phase (never here — see ExtractedQuestBeat's own
  // doc comment in documentImport.types.ts).
  location_name: NULLABLE_STRING,
  npc_names: NULLABLE_STRING_ARRAY,
  monster_names: NULLABLE_STRING_ARRAY,
  encounter_names: NULLABLE_STRING_ARRAY,
  item_names: NULLABLE_STRING_ARRAY,
  faction_names: NULLABLE_STRING_ARRAY,
});

// A route is a labelled way on: `kind` says whether the party takes one of
// several ways (choice) or the ways run side by side (parallel), `label` is
// what the party does, `note` what it costs. All three nullable: a page that
// only says "then the vault" has none of them.
const QUEST_ROUTE = obj({
  from: { type: "string" },
  to: { type: "string" },
  kind: { type: ["string", "null"], enum: ["choice", "parallel", null] },
  label: NULLABLE_STRING,
  note: NULLABLE_STRING,
});

const QUEST_OBJECTIVE = obj({
  description: { type: "string" },
  // The `key` of the beat that opens this objective, which is what lets an
  // unreached branch land `dormant` instead of `pending`.
  raised_by: NULLABLE_STRING,
});

const QUEST_DATA = obj({
  title: { type: "string" },
  summary: NULLABLE_STRING,
  // The quest's own notes (premise, goals, themes, prep): the DM-only prose
  // that is about the whole quest rather than one scene (#1194).
  dm_content: NULLABLE_STRING,
  beats: nullableArrayOf(QUEST_BEAT),
  routes: nullableArrayOf(QUEST_ROUTE),
  objectives: nullableArrayOf(QUEST_OBJECTIVE),
  giver_npc_name: NULLABLE_STRING,
  location_name: NULLABLE_STRING,
});

const FACTION_DATA = obj({
  name: { type: "string" },
  faction_type: NULLABLE_STRING,
  alignment: NULLABLE_STRING,
  description: NULLABLE_STRING,
  // Locations this faction operates from → one `operates_in` world link per
  // name, resolved in the sweep's linking phase.
  location_names: NULLABLE_STRING_ARRAY,
  // Locations it rules or holds by force → one `controls` world link per name.
  controlled_location_names: NULLABLE_STRING_ARRAY,
  stances: {
    type: ["array", "null"],
    description:
      "How this faction regards other named factions of the page (allied, friendly, neutral, suspicious, rival, hostile, secret_ally, secret_enemy). The stance is this faction's own view; null if none.",
    items: FACTION_STANCE,
  },
});

// A god, saint or patron (#1226 story 7). Mirrors `ExtractedDeity`.
const DEITY_DATA = obj({
  name: { type: "string" },
  titles: NULLABLE_STRING,
  alternate_names: NULLABLE_STRING_ARRAY,
  alignment: NULLABLE_STRING,
  symbol: NULLABLE_STRING,
  domains: NULLABLE_STRING_ARRAY,
  portfolio: NULLABLE_STRING,
  description: NULLABLE_STRING,
});

// One entry of the campaign's canon (#1226 story 7). Mirrors `ExtractedCanon`; the prompt's "The canon" section says
// what each part holds. `line` and `veil` premises, the chronicle, the clock and the reveal are not here: a book
// cannot say them. A place or person named in `known_to`, `quests` or a `where` is resolved by name in the sweep.
const CANON_CLUE = obj({
  title: { type: "string" },
  where: NULLABLE_STRING,
});

const CANON_PASSAGE = obj({
  title: { type: "string" },
  text: NULLABLE_STRING,
  where: NULLABLE_STRING,
});

const CANON_DATA = obj({
  title: { type: "string" },
  part: { type: "string", enum: ["premise", "truth", "force", "secret", "question", "lore"] },
  premise_kind: { type: ["string", "null"], enum: ["pitch", "theme", "table", "voice", "look", null] },
  knowledge: { type: ["string", "null"], enum: ["all", "some", "secret", null] },
  known_to: NULLABLE_STRING_ARRAY,
  text: NULLABLE_STRING,
  wants: NULLABLE_STRING,
  steps: NULLABLE_STRING_ARRAY,
  quests: NULLABLE_STRING_ARRAY,
  clues: nullableArrayOf(CANON_CLUE),
  lore_kind: { type: ["string", "null"], enum: ["history", "legend", "culture", "magic", "place", "faith", "other", null] },
  world_year: NULLABLE_INTEGER,
  world_month: NULLABLE_INTEGER,
  world_day: NULLABLE_INTEGER,
  passages: nullableArrayOf(CANON_PASSAGE),
});

// A room's occupants, when they add up to a fight (#840). Mirrors
// `ExtractedEncounter` — `combatants` is `{ name, count }` pairs, one per
// creature kind or named individual, never one per creature: `count` is what
// lets "three archers" be a single entry instead of three.
const ENCOUNTER_COMBATANT = obj({
  name: { type: "string" },
  count: { type: "integer" },
});

const ENCOUNTER_DATA = obj({
  name: { type: "string" },
  description: NULLABLE_STRING,
  location_name: NULLABLE_STRING,
  combatants: nullableArrayOf(ENCOUNTER_COMBATANT),
});

function entityArray(dataSchema: Record<string, unknown>): Record<string, unknown> {
  return nullableArrayOf(
    obj({ ref: { type: "string" }, page: NULLABLE_INTEGER, confidence: CONFIDENCE, data: dataSchema }),
  );
}

const EXTRACTION_SCHEMA = obj({
  monsters: entityArray(MONSTER_DATA),
  npcs: entityArray(NPC_DATA),
  locations: entityArray(LOCATION_DATA),
  items: entityArray(ITEM_DATA),
  spells: entityArray(SPELL_DATA),
  quests: entityArray(QUEST_DATA),
  factions: entityArray(FACTION_DATA),
  deities: entityArray(DEITY_DATA),
  canon: entityArray(CANON_DATA),
  encounters: entityArray(ENCOUNTER_DATA),
});

export { EXTRACTION_SCHEMA };
