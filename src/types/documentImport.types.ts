/**
 * The document importer's extraction contract (#353).
 *
 * A DM uploads a PDF or a batch of page photos; an AI pass reads it and returns
 * game entities; an eight-step wizard reviews them before anything lands in a
 * content table. This file is the shape that pass returns and every downstream
 * consumer — extractor prompt, review card, mapper, wizard — reads.
 *
 * ── Why these payloads are narrower than the app's Insert types ──────────────
 *
 * The obvious design is "extract straight into `MonsterInsert`". It is wrong in
 * both directions. An Insert type carries fields a document cannot possibly
 * supply (`campaign_id`, `player_visible_to`, focal points, FK ids to rows that
 * do not exist yet), and asking a model to fill them produces confident
 * fabrication rather than a blank. It also omits the things a *review* step
 * needs and a finished row does not: which page a statblock came from, and
 * whether the extractor thinks it got all of it.
 *
 * So the payloads below say only what a page can honestly say, the envelope
 * carries the review metadata, and `src/lib/documentImport/normalize.ts` is the
 * one place that widens a payload into a real Insert with defaults applied.
 *
 * ── Why prose is capped ─────────────────────────────────────────────────────
 *
 * Mechanics — AC, speeds, damage dice, DCs, spell components, CR — are
 * unprotectable facts in every jurisdiction we operate in (US 17 §102(b); in
 * the EU they fail the *Infopaq* originality threshold). Descriptive prose is
 * the protected expression, and reproducing it verbatim is the one thing that
 * would turn a neutral extraction pipe into a copying machine.
 *
 * `PROSE_FIELD_LIMIT` is therefore load-bearing rather than cosmetic: the
 * extractor is instructed to *paraphrase* descriptive text into a DM-usable
 * summary, and the cap is what makes "paraphrase" checkable instead of
 * aspirational. It is also just better product — a wall of transcribed flavour
 * text is not what a DM wants sitting in Grimoire at the table.
 *
 * Mechanical fields are deliberately NOT capped. A statblock's action text is
 * a rules statement, and truncating "Hit: 7 (1d8 + 3) piercing damage" to fit
 * a prose budget would corrupt the one thing the import exists to get right.
 */

import type { KinRelation } from "@/types/kinship.types";
import type { AiProvenance } from "@/ai/provenance";
import type { MonsterStatBlock } from "@/types/monster.types";
import type { ProseStatBlockFields } from "@/rules/statBlock/structureStatBlock";
import type { QuestObjectiveResult, QuestSpineBeatResult, QuestSpineRouteResult } from "@/ai/types";
import type { ArchiveManifest } from "@/lib/archiveImport/archiveManifest";

// ── Entity kinds ─────────────────────────────────────────────────────────────

/**
 * The eight kinds, in wizard step order.
 *
 * Before #893 this was also a **dependency order**: the wizard resolved each
 * kind's links immediately after importing it, so a kind had to come after
 * everything it pointed at, and `factions` led specifically because an NPC's
 * `faction_name` needed it to already exist. An earlier revision put
 * `factions` last, which reads more naturally, and the consequence was that
 * an NPC's faction link could never resolve — nothing failed, nothing
 * errored, the link was simply always dropped, and it took importing a real
 * document to notice.
 *
 * `runImportSweep` (`src/lib/documentImport/importSweep.ts`, #893) changed
 * that: every kind now imports first, in this order, and only afterward does
 * one linking phase resolve every cross-entity reference against a registry
 * built from the *whole* sweep. A link can now resolve against a kind that
 * imports **later** — an NPC's `location_name` (`locations` imports after
 * `npcs`) and a quest beat's `encounter_names` (`encounters` is last) both
 * depend on exactly that. So this order is no longer required for
 * correctness; it stays fixed because `runImportSweep` still imports kind by
 * kind (for deterministic, attributable per-kind quota accounting — see
 * `runImportKind.ts`'s own header) and the wizard still reviews one kind at a
 * time, not because reordering it would break a link.
 *
 * `dependencyOrder.test.ts` still pins `factions` before `npcs` and
 * `encounters` last, as the two pairings a past reordering actually got
 * wrong — not because either is load-bearing today, but because "we already
 * fixed this once" is worth keeping visible.
 */
export const IMPORT_ENTITY_KINDS = [
  "factions",
  "deities",
  "monsters",
  "npcs",
  "locations",
  "items",
  "spells",
  "quests",
  "canon",
  "encounters",
] as const;

export type ImportEntityKind = (typeof IMPORT_ENTITY_KINDS)[number];

// ── Review metadata ──────────────────────────────────────────────────────────

/**
 * The extractor's own read on how complete an entry is.
 *
 * `partial` is not a failure — a statblock split across a page break, or a
 * creature mentioned in prose without full stats, is still worth importing with
 * the gaps visible. The review card surfaces it so the DM knows which entries
 * to look at rather than trusting the batch uniformly. There is no `low`: a
 * model asked to grade itself on a three-point scale spreads its answers across
 * it regardless of the evidence, whereas "did I get the whole thing or not" is
 * a question about the page and it can answer honestly.
 */
export const IMPORT_CONFIDENCE = ["complete", "partial"] as const;

export type ImportConfidence = (typeof IMPORT_CONFIDENCE)[number];

/** Cap on any paraphrased descriptive field. See the file header for why. */
export const PROSE_FIELD_LIMIT = 600;

// ── Extracted payloads ───────────────────────────────────────────────────────

/**
 * Every payload's `name` is required and every other field optional — a page
 * that yields nothing but a name is still a real result the DM may want as a
 * stub, and a required field the document does not contain is an invitation to
 * invent one.
 */
/**
 * A stat block as a model or a document gives it: prose. The four damage and
 * condition modifier lines are strings and every action is `{ name, description }`;
 * code turns that into the stored `MonsterStatBlock` with `structureStatBlock`
 * (#1017), never the model.
 */
export type ExtractedStatBlock = Partial<Omit<MonsterStatBlock, keyof ProseStatBlockFields>> &
  ProseStatBlockFields;

export interface ExtractedMonster {
  name: string;
  /** Free text as printed ("Large fiend (demon)"); the mapper resolves it to the enum. */
  monster_type?: string;
  size?: string;
  alignment?: string;
  /** Paraphrased, capped. Mechanical text belongs in `stat_block`. */
  description?: string;
  habitat?: string;
  /** Partial: a page break can cost the reactions block without costing the rest. */
  stat_block?: ExtractedStatBlock;
}

/**
 * What a bond's NAMED person is to the NPC the entry sits on. Mostly the World
 * Web person-to-person link keys (#1084); the directed ones are worded from the
 * named person's side, so "Orsik, the smith's mentor" on the smith is
 * `{ name: "Orsik", type: "mentor" }`, which the sweep stores as `mentor_of`
 * from Orsik.
 */
export const EXTRACTED_BOND_TYPES = [
  "friend", "ally", "lover", "contact", "rival", "enemy", "chosen_family", "former_ally", "former_enemy",
  "mentor", "apprentice", "superior", "subordinate", "employer", "employee", "patron", "protege",
] as const;
export type ExtractedBondType = (typeof EXTRACTED_BOND_TYPES)[number];

/** A non-family tie the page states for an NPC, to another person of the same document. */
export interface ExtractedNpcBond {
  name: string;
  type: ExtractedBondType;
}

/** A faction's stance toward another faction of the document, held by this faction for itself. */
export const EXTRACTED_STANCES = [
  "allied", "friendly", "neutral", "suspicious", "rival", "hostile", "secret_ally", "secret_enemy",
] as const;
export type ExtractedStance = (typeof EXTRACTED_STANCES)[number];

export interface ExtractedFactionStance {
  name: string;
  stance: ExtractedStance;
}

/** A family tie the page states for an NPC. `relation` is what the NAMED person is to this NPC. */
export interface ExtractedNpcKin {
  name: string;
  relation: KinRelation;
}

export interface ExtractedNpc {
  name: string;
  race?: string;
  alignment?: string;
  age?: string;
  occupation?: string;
  /** All four are paraphrased and capped. */
  appearance?: string;
  personality?: string;
  backstory?: string;
  notes?: string;
  /** Name of a faction in the same document, resolved against `factions` at import. */
  faction_name?: string;
  /**
   * Name of the location this NPC is usually found at, resolved against this
   * same document's `locations` → `npcs.location_id`. `locations` imports
   * *after* `npcs` in `IMPORT_ENTITY_KINDS` order, so this is exactly the
   * "link to a kind imported later" case the single sweep-wide linking phase
   * exists to handle — the old per-kind link resolution could never have
   * resolved this field.
   */
  location_name?: string;
  /**
   * Family the page names, resolved by name in the sweep's linking phase and
   * written as `kin_links` (#1083). On "the Baron's son, Izek", Izek's entry is
   * `{ name: "Baron Vargas Vallakovich", relation: "parent" }`.
   */
  kin?: ExtractedNpcKin[];
  /**
   * Non-family ties to other people the page names (friends, rivals, a mentor),
   * written as `world_links` (#1084) with the type the named person is to this NPC.
   */
  bonds?: ExtractedNpcBond[];
}

export interface ExtractedLocation {
  name: string;
  /** Free text as printed ("a walled city"); the mapper resolves it to `location_type_enum`. */
  location_type?: string;
  description?: string;
  /**
   * The boxed text for a keyed area, read out when the party first enters.
   *
   * It leads `locations.description` and pointedly NOT `player_summary`:
   * transcribed publisher prose must never reach a player-visible field. See
   * the note in `mapExtractedLocation` — this is the bound on the one exception
   * to the extractor's summarise-don't-copy policy.
   *
   * This exists because of where the boxed text in an adventure chapter
   * actually lives. Measured on the reference chapter: of 17 read-aloud
   * blocks, 3 belonged to narrative beats and **14 to keyed rooms**. Extracting
   * rooms without it would discard the majority of the most directly useful
   * prose on the page — the part a DM would otherwise retype at the table.
   *
   * Same prose cap and same private lock as `ExtractedQuest.read_aloud`.
   */
  read_aloud?: string;
  notes?: string;
  /**
   * Name of another location in the same document. Unlike every other
   * deferred name reference (`giver_npc_name`, `faction_name`, …), this one is
   * resolved AT INSERT rather than in the sweep's post-import linking phase —
   * `guard_location_room_parent`, a live BEFORE INSERT trigger, requires an
   * interior row (`room`/`grounds`) to already carry a valid parent the
   * moment it's created. See `runLocationsImportKind` (src/lib/documentImport/
   * runImportKind.ts).
   */
  parent_name?: string;
  /** Name of the NPC who owns/runs this location, resolved against this same
   *  document's `npcs` → `locations.npc_owner_id`. */
  owner_npc_name?: string;
  /**
   * Loot found in this room, resolved against this same document's `items` →
   * one `loot_placements` row per name (`location_id` home, `kind: "item"`).
   * The design (context/features/quests.md, quoting the Sites sheet) is that a
   * dungeon's loot lives in the room that holds it, not on a beat staged at
   * the site — "a dungeon needs no beats inside it… rooms are places, not
   * events." Mirrors `ExtractedQuestBeat.item_names`, which uses the same
   * loot-placement model for a beat's own (non-room) loot; a
   * shared-library item is placed by reference (`library_item_id`).
   */
  item_names?: string[];
  /**
   * Roads out of this place to other places of the document, only where the
   * text states a distance. Resolved by name in the sweep's linking phase
   * (`importSweepRoads.ts`) and written as `location_roads` rows.
   */
  roads?: ExtractedRoad[];
}

/** The ways a road can go, as `location_roads.going` holds them. */
export const EXTRACTED_ROAD_GOINGS = ["road", "track", "river", "sea"] as const;
export type ExtractedRoadGoing = (typeof EXTRACTED_ROAD_GOINGS)[number];

/** The ground a stated road goes over: the keys of the terrain presets (`rules/travelSpeed.ts`), as `location_roads.terrain` holds them. */
export const EXTRACTED_ROAD_TERRAINS = ["road", "open", "difficult", "sand", "snow"] as const;
export type ExtractedRoadTerrain = (typeof EXTRACTED_ROAD_TERRAINS)[number];

/** A road the page states, from the place whose entry it sits in to `to_name`. */
export interface ExtractedRoad {
  to_name: string;
  distance: number;
  unit: "mi" | "km";
  /** The road's own name when the page gives one ("the coast road"). */
  name?: string;
  going: ExtractedRoadGoing;
  terrain: ExtractedRoadTerrain;
}

export interface ExtractedItem {
  name: string;
  item_type?: string;
  subtype?: string;
  rarity?: string;
  requires_attunement?: boolean;
  attunement_requirements?: string;
  weight?: number;
  cost?: string;
  /** Mechanical, uncapped. */
  description?: string;
  /** The armour class as printed ("14 + Dex modifier (max 2)"). Read once by `armorFromImportedText` when the row is built; never stored. */
  armor_text?: string;
  properties?: string[];
  charges?: number;
  weapon_range?: string;
  versatile_damage?: string;
}

export interface ExtractedSpell {
  name: string;
  level?: number;
  school?: string;
  casting_time?: string;
  range?: string;
  duration?: string;
  /** As printed: ["V", "S", "M"]. */
  components?: string[];
  material?: string;
  concentration?: boolean;
  ritual?: boolean;
  /** Mechanical, uncapped — a spell's description IS its rules text. */
  description?: string;
  higher_levels?: string;
  classes?: string[];
}

/**
 * A quest as a *graph*, not a prose blob (#829).
 *
 * The beat/route/objective shape is imported from the AI generator's contract
 * rather than redeclared, and that is the point: `quest_beats` is one table
 * with one meaning, so its two producers — the hook generator (#822) and this
 * importer — emit the same spine and share `src/lib/quests/spine.ts` to plan
 * the writes. A parallel importer-only beat type would be the second quest
 * generation epic #780 exists to delete.
 *
 * ── Why an adventure page suits this and a generated hook barely does ───────
 *
 * Published adventures are already written as events with branches, and they
 * mark boxed text typographically — so `read_aloud` here is transcription,
 * where for the generator it would be invention. See `QuestSpineBeatResult`.
 *
 * ── read_aloud is prose, and obeys the prose rule above ─────────────────────
 *
 * Boxed text is protected expression in exactly the way this file's header
 * describes — more purely so than a statblock, which is mostly unprotectable
 * fact. It therefore goes through `capProse` like every other descriptive
 * field, with no carve-out for being useful. What makes transcribing it
 * defensible is not the cap but the lock: per `project_content_licensing` and
 * #353, imported material stays private to the importing account, is never
 * promoted to `library_*`, and is never reused as seed or training data.
 */
/**
 * One of `ExtractedQuest.beats` — the generator/importer's shared
 * `QuestSpineBeatResult` (src/ai/types.ts), widened with the cross-entity
 * references a *page* can name that a generated hook never could: the room a
 * scene happens in, and the NPCs/monsters/encounters/items/factions it
 * involves. Every one of these is a name, resolved against this same sweep's
 * own entities (or the campaign's existing rows) in `importSweep.ts`'s single
 * linking phase — never here, and never by `mapExtractedQuest`, for the same
 * reason every other cross-entity field in this file is deferred (file
 * header): the beat this field lives on may not have a real id yet, and the
 * entity it names may not either.
 *
 * Deliberately NOT a new beat type. `QuestSpineBeatResult` is shared with the
 * AI generator (#822); adding these fields to a parallel importer-only shape
 * would be the same fork epic #780 exists to undo. The generator simply never
 * populates them.
 */
export interface ExtractedQuestBeat extends QuestSpineBeatResult {
  /** Name of the room this beat is staged at → `quest_beats.staged_at_location_id`. */
  location_name?: string;
  /** Named individuals present at this beat → a `quest_beat_attachments` row
   *  per name (`attachment_type: "npc"`). */
  npc_names?: string[];
  /**
   * Creatures involved in this beat → a `quest_beat_attachments` row per name
   * (`attachment_type: "monster"`). A match on a *shared library* creature
   * is attached by its library text id: the attachment references the
   * library row, it never clones it into the DM's own `monsters`.
   */
  monster_names?: string[];
  /** Encounters that happen at this beat → a `quest_beat_attachments` row per
   *  name (`attachment_type: "encounter"`). */
  encounter_names?: string[];
  /**
   * Items found or given at this beat. Resolved against `loot_placements`
   * (`beat_id`+`quest_id` home, `kind: "item"`) rather than a
   * `quest_beat_attachments` row — see `context/features/document-import.md`
   * for why a beat's loot uses the loot-placement model instead of the
   * generic attachment table. A library item is placed by reference
   * (`loot_placements.library_item_id`), never cloned.
   */
  item_names?: string[];
  /** Factions with a stake in this beat → a `quest_beat_attachments` row per
   *  name (`attachment_type: "faction"`). */
  faction_names?: string[];
}

export interface ExtractedQuest {
  title: string;
  /**
   * One line, player-facing. Not the page — `quests_summary_is_one_line`
   * (migration 20260906160921) caps this at 280 characters with no line
   * breaks, and `splitQuestSummary` sends the remainder to the quest's `dm_content`
   * rather than truncating. A cut sentence is a lie (#799).
   */
  summary?: string;
  /**
   * The quest's own DM notes (premise, goals, themes, prep) as plain or
   * markdown text. The summary's overflow is prepended to it, then it is
   * stored as rich-text JSON in `quests.dm_content` (#1194).
   */
  dm_content?: string | null;
  /**
   * The scenes the page describes, in source order. Absent or empty is not an
   * error and never manufactures a placeholder beat: a page that yields no
   * usable spine imports as a quest with no beats, which the DM can then
   * author by hand. Inventing an "Opening beat" to fill the hole is how the
   * generation-one shape would survive its own deletion (#822).
   */
  beats?: ExtractedQuestBeat[];
  /** Directed edges between `beats`, by `key`. Optional for the same reason. */
  routes?: QuestSpineRouteResult[];
  /**
   * The ledger of what the party is trying to do. `raised_by` names the beat
   * that opens each one, which is what lets `deriveObjectiveStatuses` land a
   * branch the party has not reached yet as `dormant` rather than `pending`.
   */
  objectives?: QuestObjectiveResult[];
  /** Names, resolved against the same import's NPCs and locations at insert. */
  giver_npc_name?: string;
  location_name?: string;
}

export interface ExtractedFaction {
  name: string;
  faction_type?: string;
  alignment?: string;
  description?: string;
  /** Locations this faction operates from, resolved against this same
   *  document's `locations` → one `operates_in` world link per name. */
  location_names?: string[];
  /** Locations this faction controls → one `controls` world link per name. */
  controlled_location_names?: string[];
  /** This faction's stance toward other factions of the document → one stance link per name. */
  stances?: ExtractedFactionStance[];
}

/**
 * A god, saint or patron the source names (#1226 story 7). One row in `deities`;
 * a deity names no other entity, so it carries no link of its own.
 */
export interface ExtractedDeity {
  name: string;
  titles?: string;
  alternate_names?: string[];
  alignment?: string;
  symbol?: string;
  domains?: string[];
  /** What the power rules over, in a line. */
  portfolio?: string;
  /** Paraphrased, capped, like every descriptive field. */
  description?: string;
}

/**
 * The parts of the canon a book can say (#1226). `chronicle` is what happened at the table and `line`/`veil` are
 * agreed with the players, so none of those can be read from a book.
 */
export const IMPORT_CANON_PARTS = ["premise", "truth", "force", "secret", "question", "lore"] as const;
export type ImportCanonPart = (typeof IMPORT_CANON_PARTS)[number];

/** Premise kinds a book can say: the pitch, its themes, what it is like to play, its voice and its look. */
export const IMPORT_PREMISE_KINDS = ["pitch", "theme", "table", "voice", "look"] as const;

/** A clue to a secret; `where` names one place, person or quest beat, when the source says. */
export interface ExtractedCanonClue {
  title: string;
  where?: string;
}

/** One passage of a lore entry; `where` names one place, person or quest beat where a later passage comes out. */
export interface ExtractedCanonPassage {
  title: string;
  text?: string;
  where?: string;
}

/**
 * One entry of the campaign's canon (#1226): a row in `canon_entries` plus the children and ties the `part` takes.
 * `title` is the entry's line (a truth, a theme) and `text` its longer body (the pitch, a secret's answer, lore).
 * Names in `known_to`, `quests`, `where` are resolved in the sweep's linking phase; one that matches nothing is
 * reported, never linked.
 */
export interface ExtractedCanon {
  title: string;
  part: ImportCanonPart;
  /** Only for a premise. */
  premise_kind?: string;
  /** Only for a truth: all, some or secret. */
  knowledge?: string;
  /** Only for a truth known to some: the people or factions who know it, by name. */
  known_to?: string[];
  text?: string;
  /** Only for a force: what it wants, in a line. */
  wants?: string;
  /** Only for a force: its next steps, in order. */
  steps?: string[];
  /** Only for a force: the quests where the party meets it, by name. */
  quests?: string[];
  /** Only for a secret. */
  clues?: ExtractedCanonClue[];
  /** Only for lore: history, legend, culture, magic, place, faith or other. */
  lore_kind?: string;
  /** Only for lore, when the source gives a date in the world. */
  world_year?: number;
  world_month?: number;
  world_day?: number;
  /** Only for lore. */
  passages?: ExtractedCanonPassage[];
}

/**
 * A room's occupants, when they add up to a fight (#840). Deliberately the
 * last kind: it names creatures from `monsters`/`npcs` and a room from
 * `locations`, all resolved by name against rows those earlier steps already
 * produced — see the ordering note on `IMPORT_ENTITY_KINDS`.
 *
 * `encounters` needed no schema change at all — `encounters.combatants`
 * (jsonb `CombatantDef[]`) already has `count`, so "three archers" is one
 * combatant with `count: 3`, never three rows, and `encounters.location_id`
 * already is the room link. See `CombatantDef` (encounter.types.ts).
 */
export interface ExtractedEncounter {
  name: string;
  /** Paraphrased, capped — same prose rule as every other descriptive field. */
  description?: string;
  /**
   * Name of the room this fight happens in, resolved against this same
   * document's `locations` at import — same deferred-FK idiom as
   * `ExtractedQuest.location_name`.
   */
  location_name?: string;
  /**
   * The creatures in the fight, one entry per creature kind or named
   * individual — never one entry per creature. Each `name` is matched at
   * import against this same extraction's `monsters` and `npcs` entries (an
   * NPC name first, since a named individual is more specific than a
   * creature kind; `resolve_monster_references` (#837) next) to fill a real
   * `monster_id`/`npc_id` on the resulting `CombatantDef`. A name matching
   * neither imports as a named stub the DM can link by hand — never dropped,
   * since an unresolved creature name is meaningful and must stay visible.
   */
  combatants?: { name: string; count: number }[];
}

/**
 * Kind → payload. A map rather than a union so `ExtractedEntity<K>` and the
 * mapper table can both index it by kind and stay exhaustive: adding a ninth
 * kind to `IMPORT_ENTITY_KINDS` without adding it here is a compile error, not
 * a silently-skipped wizard step.
 */
export interface ExtractedPayloadMap {
  monsters: ExtractedMonster;
  npcs: ExtractedNpc;
  locations: ExtractedLocation;
  items: ExtractedItem;
  spells: ExtractedSpell;
  quests: ExtractedQuest;
  factions: ExtractedFaction;
  deities: ExtractedDeity;
  canon: ExtractedCanon;
  encounters: ExtractedEncounter;
}

// ── Envelope ─────────────────────────────────────────────────────────────────

/** One extracted entity, plus what the review step needs to show about it. */
export interface ExtractedEntity<K extends ImportEntityKind = ImportEntityKind> {
  /**
   * Stable identity for the lifetime of the wizard — minted by the extractor,
   * never a database id. Selection state, edits and the imported/skipped tally
   * key on this, so it must survive the round trip through `document_imports`.
   */
  ref: string;
  /** 1-based page (or photo index) this came from; null when the model could not say. */
  page: number | null;
  confidence: ImportConfidence;
  data: ExtractedPayloadMap[K];
}

/**
 * A whole extraction. Every kind optional: a bestiary chapter legitimately
 * yields monsters and nothing else, and an absent key is meaningfully different
 * from an empty array — absent means the pass did not run for that kind (a
 * failure worth retrying), empty means it ran and found none (a step to skip).
 */
export type ExtractionResult = {
  [K in ImportEntityKind]?: ExtractedEntity<K>[];
};

// ── The staging row ──────────────────────────────────────────────────────────

/**
 * How the source reached us. `pdf` and `images` arrive as objects in the
 * `import-documents` bucket; `text` (#829) is pasted straight in and carries no
 * storage object at all — `document_imports_source_shape_check` binds each kind
 * to its own `source_paths` cardinality and to whether `source_text` is set.
 */
export const DOCUMENT_IMPORT_SOURCE_KINDS = ["pdf", "images", "text", "archive"] as const;

export type DocumentImportSourceKind = (typeof DOCUMENT_IMPORT_SOURCE_KINDS)[number];

/**
 * The three kinds an AI pass reads. A wiki export (`archive`, #932) is the
 * fourth: read by the DM's own browser, never extracted, never marked as AI.
 */
export type AiDocumentImportSourceKind = Exclude<DocumentImportSourceKind, "archive">;

export const DOCUMENT_IMPORT_STATUSES = [
  "pending",
  "extracting",
  "review",
  "failed",
  "complete",
] as const;

export type DocumentImportStatus = (typeof DOCUMENT_IMPORT_STATUSES)[number];

/**
 * Mirrors `public.document_imports` (migration 20260824204224).
 *
 * `extracted` is typed as `ExtractionResult` here while the column is opaque
 * jsonb, which is the deliberate arrangement recorded in that migration: the
 * shape lives in TypeScript because a SQL copy of it would drift the first time
 * a payload gained a field.
 *
 * Readers must therefore treat it as untrusted, and there is **no single
 * validating gate** — an earlier revision of this comment named a
 * `parseExtractionResult` that has never existed, which is worse than saying
 * nothing, because it tells the next reader a check happened somewhere. What
 * actually holds:
 *
 *   * the provider is constrained by `EXTRACTION_SCHEMA` with `strict: true`,
 *     so a well-formed response cannot carry an unknown key or omit a declared
 *     one (`supabase/functions/import-extract/extractionSchema.ts`);
 *   * the edge function checks the envelope before persisting, and passes the
 *     per-entity `data` through rather than re-walking it;
 *   * every mapper in `normalize.ts` treats each field as absent-by-default,
 *     which is why they read `payload.x` with a fallback rather than asserting.
 *
 * So the safety is per-field and distributed, not a gate. Do not add one on the
 * strength of this comment alone — decide whether it is wanted first.
 */
export interface DocumentImportBase {
  id: string;
  user_id: string;
  campaign_id: string;
  /** Storage paths under `{userId}/` in `import-documents`, in page order. */
  source_paths: string[];
  display_name: string;
  page_count: number;
  status: DocumentImportStatus;
  /** The DM wrote this themselves: the import keeps their words rather than rewriting them. */
  own_writing: boolean;
  /**
   * Kind → how many rows that step imported. Absent means "not reviewed yet",
   * 0 means "reviewed and skipped everything" — the wizard resumes on the
   * difference, so the two must not be collapsed.
   */
  rights_attested_at: string;
  error: string | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

/** An import an AI pass reads (`pdf`, `images`, `text`): `extracted` is the model's output. */
export interface AiDocumentImport extends DocumentImportBase {
  source_kind: AiDocumentImportSourceKind;
  extracted: ExtractionResult;
  /**
   * Kind → how many rows that step imported. Absent means "not reviewed yet",
   * 0 means "reviewed and skipped everything" — the wizard resumes on the
   * difference, so the two must not be collapsed.
   */
  imported_counts: Partial<Record<ImportEntityKind, number>>;
  ai_provenance: AiProvenance | null;
}

/**
 * A wiki export (#932): `extracted` holds only the manifest (which pages, and
 * the kind the DM settled for each), never a page body. Never AI: the
 * database holds `ai_provenance` null for this kind with a CHECK.
 */
export interface ArchiveDocumentImport extends DocumentImportBase {
  source_kind: "archive";
  extracted: ArchiveManifest;
  /** Notes are counted too; they are not an extraction kind. */
  imported_counts: Partial<Record<ImportEntityKind | "notes", number>>;
  ai_provenance: null;
}

/** Discriminated by `source_kind`, so a reader of `extracted` has to say which shape it expects. */
export type DocumentImport = AiDocumentImport | ArchiveDocumentImport;

export function isArchiveImport(row: DocumentImport): row is ArchiveDocumentImport {
  return row.source_kind === "archive";
}

export type DocumentImportInsert = Omit<
  DocumentImportBase,
  "id" | "user_id" | "status" | "error" | "expires_at" | "created_at" | "updated_at" | "own_writing"
> & {
  source_kind: DocumentImportSourceKind;
  /** Omit to take the column default of false. */
  own_writing?: boolean;
  status?: DocumentImportStatus;
  expires_at?: string;
};
