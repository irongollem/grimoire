/**
 * Widens a narrow `Extracted*` payload (src/types/documentImport.types.ts)
 * into a real Insert row for the entity's own table, applying the same
 * defaults a hand-created row would get, resolving free text into the app's
 * closed enums, and enforcing the prose cap on descriptive fields.
 *
 * Pure by design: no Supabase client, no network, no Vue. Every mapper is a
 * plain function of (payload, campaignId, provenance) → { row, links }, so
 * the wizard can call it synchronously while building the review cards and
 * the same function is trivially unit-testable without mocking anything.
 *
 * ── Why campaign_id and ai_provenance are parameters, not extracted ─────────
 *
 * Neither can come from the document: campaign_id is which campaign the DM
 * is importing into, not a fact a page can state, and ai_provenance records
 * that *this* extraction pass produced the row (generator, model, timestamp)
 * — constructing it here would be the mapper vouching for its own inputs.
 * The caller (the wizard, driving the actual extraction call) builds it once
 * and this module stamps it onto every row unchanged.
 *
 * ── Why cross-entity name references never become uuids here ────────────────
 *
 * `ExtractedNpc.faction_name`, `ExtractedQuest.giver_npc_name` / `location_name`,
 * and `ExtractedEncounter.location_name` name another entity in the same
 * document, which may not have a row yet — the wizard imports kinds in
 * `IMPORT_ENTITY_KINDS` order, but even within a kind, insert order isn't
 * guaranteed to match reference order. Resolving them here would mean
 * silently dropping a link whenever the referent hasn't been inserted yet,
 * which is worse than always deferring the resolution. So a mapper leaves
 * the FK column null and returns the raw name in `links`; a second pass over
 * the *already-inserted* rows for that document does the name → id lookup.
 *
 * `ExtractedLocation.parent_name` is the one exception, and deliberately not
 * part of this scheme: `guard_location_room_parent` (a live BEFORE INSERT
 * trigger on `locations`) requires an interior row (`room`/`grounds`) to
 * already carry a valid `parent_id` on the very insert that creates it, which
 * is long before the sweep's second pass ever runs. `mapExtractedLocation`
 * still leaves `parent_id: null` here — this module has no database lookup to
 * resolve it with — but `payload.parent_name` is read directly off the raw
 * entity and resolved by `runLocationsImportKind` (runImportKind.ts)
 * immediately before each row's insert, never through `links`/`EntityLinks`.
 *
 * `ExtractedEncounter.combatants` names entities too (#840) but does NOT go
 * through `EntityLinks`/`links` — each combatant needs one of *two* possible
 * target tables (`monsters`/`library_monsters` via `resolve_monster_references`,
 * or this campaign's `npcs`) depending on which one the name actually
 * resolves to, and `EntityLinks` only ever describes one fixed target per
 * field. `mapExtractedEncounter` below builds every combatant slot with its
 * name preserved as `custom_name` and both ids null; `resolveEncounterCombatants`
 * is the second pass, called by the wizard once it has fetched both
 * candidate sets, exactly like `resolveLinks` but for an array field instead
 * of a scalar FK column.
 */
import { bornYearFromAge } from "@edge-shared/npcAge";
import type { AiProvenance } from "@/ai/provenance";
import type { QuestObjectiveResult, QuestSpineRouteResult } from "@/ai/types";
import type {
  ExtractedEncounter,
  ExtractedFaction,
  ExtractedItem,
  ExtractedLocation,
  ExtractedMonster,
  ExtractedStatBlock,
  ExtractedNpc,
  ExtractedCanon,
  ExtractedCanonClue,
  ExtractedCanonPassage,
  ExtractedDeity,
  ExtractedFactionStance,
  ExtractedNpcBond,
  ExtractedRoad,
  ExtractedNpcKin,
  ExtractedPayloadMap,
  ExtractedQuest,
  ExtractedQuestBeat,
  ExtractedSpell,
  ImportEntityKind,
} from "@/types/documentImport.types";
import { structureStatBlock } from "@/rules/statBlock/structureStatBlock";
import { IMPORT_CANON_PARTS, IMPORT_PREMISE_KINDS, PROSE_FIELD_LIMIT } from "@/types/documentImport.types";
import { KNOWLEDGE_MARKS, LORE_KINDS, type CanonEntry } from "@/types/canon.types";
import type { DeityInsert } from "@/types/deity.types";
import type { CombatantDef, EncounterInsert } from "@/types/encounter.types";
import { DEFAULT_FACTIONS } from "@/types/encounter.types";
import type { FactionInsert } from "@/types/faction.types";
import type { ItemInsert } from "@/types/item.types";
import { ITEM_RARITIES, ITEM_TYPES } from "@/types/item.types";
import type { LocationInsert, LocationType } from "@/types/location.types";
import { LOCATION_TYPE_LABELS } from "@/types/location.types";
import type { MonsterInsert, MonsterSize, MonsterStatBlock, MonsterType } from "@/types/monster.types";
import { MONSTER_SIZES, MONSTER_TYPES } from "@/types/monster.types";
import type { NpcInsert } from "@/types/npc.types";
import type { QuestInsert } from "@/types/quest.types";
import { deriveWornSlot } from "@/lib/inventory/wornSlot";
import { isRationName, withLauncherAmmoTag } from "@/lib/library/open5eImport";
import { armorFromImportedText } from "@/lib/items/armorFromText";
import { splitQuestSummary } from "@/lib/quests/summary";
import { toTiptapJson } from "@/lib/tiptap/markdownToTiptap";
import type { SpellInsert, SpellSchool } from "@/types/spell.types";
import { SPELL_SCHOOLS } from "@/types/spell.types";
import { normalizeEntityName } from "./entityName";
import { cleanRoads } from "./importSweepRoads";

// ── The return envelope ──────────────────────────────────────────────────────

/** Kind → the Insert type its mapper produces. */
export interface ImportRowMap {
  /** The mapper always builds the stat block, so a reader of the mapped row never sees it absent. */
  monsters: MonsterInsert & { stat_block: MonsterStatBlock };
  npcs: NpcInsert;
  locations: LocationInsert;
  items: ItemInsert;
  spells: SpellInsert;
  quests: QuestInsert;
  factions: FactionInsert;
  deities: DeityInsert;
  canon: CanonImportRow;
  /** The mapper always builds the combatants and the faction set, so a reader of the mapped row never sees them absent. */
  encounters: EncounterInsert & { combatants: CombatantDef[]; factions: NonNullable<EncounterInsert["factions"]> };
}

/**
 * What an imported canon entry writes: the columns a book can say. `line` and `veil` premise kinds, `chronicle`,
 * `revealed_at`, the clock and the picture are never read from a book, so they are not here and stay at their
 * column defaults.
 */
export type CanonImportRow = Pick<
  CanonEntry,
  "campaign_id" | "part" | "premise_kind" | "knowledge" | "title" | "body" | "wants" | "lore_kind" | "world_year" | "world_month" | "world_day" | "ai_provenance"
>;

/**
 * Raw names for entities this row refers to that could not be resolved to a
 * uuid (see the file header). All optional: most kinds produce no links at
 * all, and even the kinds that can rarely produce every one of theirs.
 */
export interface EntityLinks {
  /** NPC → faction, by name. */
  faction_name?: string;
  /** Quest → quest-giver NPC, by name. */
  giver_npc_name?: string;
  /** Quest → location, by name. */
  location_name?: string;
  /**
   * Encounter → room, by name. Named distinctly from Quest's `location_name`
   * above rather than reusing it: `LINK_TARGETS` (importPlan.ts) is a flat
   * map keyed by field name across every kind, one fixed `apply` target per
   * key, and this kind's location link targets a different column
   * (`encounters.location_id` vs `quests.location_id`).
   */
  encounter_location_name?: string;
  /**
   * NPC → the location they're usually found at, by name. Named distinctly
   * from Quest's `location_name` for the same reason `encounter_location_name`
   * is — this one targets `npcs.location_id`. `locations` extracts *after*
   * `npcs` in `IMPORT_ENTITY_KINDS` order, so this field is only resolvable at
   * all once the whole sweep (not just this kind) has finished importing —
   * see `importSweep.ts`.
   */
  npc_location_name?: string;
  /** Location → the NPC who owns/runs it, by name → `locations.npc_owner_id`. */
  owner_npc_name?: string;
}

/**
 * NPC → family the page names. Rides in `links` at runtime like every other raw
 * name, but is deliberately not an `EntityLinks` field: those are the scalar
 * names `LINK_TARGETS` (importPlan.ts) resolves one-to-one, and a kin entry
 * writes `kin_links`, which a column or a join row cannot describe. The
 * sweep's own kin pass (`importSweepKin.ts`) reads it.
 */
export interface EntityKinLinks {
  kin?: ExtractedNpcKin[];
}

/**
 * World Web ties (#1084) the page states for an NPC or a faction. Like `kin`,
 * they ride in `links` at runtime but are not `EntityLinks` fields: each entry
 * writes a `world_links` row with a catalogue type, which a column or a join
 * row cannot describe. The sweep's own pass (`importSweepWorldLinks.ts`) reads
 * them.
 */
export interface EntityWorldLinks {
  /** NPC → bonds with other people, by name. */
  bonds?: ExtractedNpcBond[];
  /** Faction → the places it operates from, by name. */
  location_names?: string[];
  /** Faction → the places it controls, by name. */
  controlled_location_names?: string[];
  /** Faction → its stance toward other factions, by name. */
  stances?: ExtractedFactionStance[];
  /** Location → the roads its entry states to other places, by name → `location_roads` (`importSweepRoads.ts`). */
  roads?: ExtractedRoad[];
}

/**
 * A quest's story spine, carried alongside its row rather than inserted here:
 * every beat needs the quest's own id, which does not exist until the wizard's
 * insert returns one (same reason `EntityLinks` defers cross-entity ids — see
 * file header). Only `mapExtractedQuest` ever populates this.
 *
 * This replaced a single `QuestOpeningBeatPayload` in #829. The importer used
 * to emit exactly one beat holding all of a quest's prose, which is the
 * generation-one shape epic #780 exists to delete — a quest was a blob, and
 * the blob simply moved from `quests.description` onto one beat when #793
 * dropped the column. A published adventure page is already written as events
 * with branches, so there is no reason to flatten it on the way in.
 *
 * Deliberately the model's raw spine rather than a pre-planned one: the
 * hardening (dropping blank keys, dangling routes, duplicate pairs, unknown
 * kinds) lives in `src/lib/quests/spine.ts` and is shared with the AI
 * generator. Doing it here as well would be two validators for one contract.
 */
/**
 * What a canon entry carries besides its own row (#1226): who knows a truth, a force's steps and quests, a secret's
 * clues, a lore entry's passages. Names are resolved in the sweep's linking phase (`importSweepCanon.ts`), and only
 * the children of the entry's own `part` are kept, so a stray `steps` on a truth never becomes a row.
 */
export interface EntityCanonLinks {
  canon?: {
    part: CanonEntry["part"];
    known_to: string[];
    steps: string[];
    quests: string[];
    clues: ExtractedCanonClue[];
    passages: (ExtractedCanonPassage & { bodyJson: string | null })[];
  };
}

export interface QuestSpinePayload {
  /**
   * `ExtractedQuestBeat[]`, not the bare `QuestSpineBeatResult[]` this
   * carried before — every beat still has everything `writeQuestSpine`
   * (src/lib/quests/spineWrite.ts) needs to create the row, plus the raw
   * cross-entity name references (`location_name`, `npc_names`, …) that
   * `importSweep.ts`'s linking phase resolves once the beat has a real id.
   */
  beats: ExtractedQuestBeat[];
  routes: QuestSpineRouteResult[];
  objectives: QuestObjectiveResult[];
}

export interface MappedEntity<K extends ImportEntityKind = ImportEntityKind> {
  row: ImportRowMap[K];
  links: EntityLinks & EntityKinLinks & EntityWorldLinks & EntityCanonLinks;
  questSpine?: QuestSpinePayload;
}

// ── Shared helpers ───────────────────────────────────────────────────────────

/**
 * Truncates a paraphrased descriptive field to `limit` on a word boundary,
 * marking the cut with an ellipsis instead of chopping mid-word. Absent or
 * blank input becomes `null` — there is no schema default for these columns,
 * so that is the honest "nothing here," not an invented value. See the types
 * file header for why prose (and only prose) is capped at all.
 */
export function capProse(text: string | undefined, limit: number = PROSE_FIELD_LIMIT): string | null {
  if (text === undefined) return null;
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length <= limit) return trimmed;
  const slice = trimmed.slice(0, limit);
  const lastSpace = slice.lastIndexOf(" ");
  const boundary = lastSpace > 0 ? slice.slice(0, lastSpace) : slice;
  return `${boundary}…`;
}

/**
 * Resolves free text as printed in a document ("Large fiend (demon)", "a
 * walled city") to one of a closed set of values the schema expects, by
 * case-insensitive substring match. Underscored candidates ("very_rare",
 * "wondrous_item") are matched against their space-separated form, since
 * nothing is ever printed with an underscore in it. Falls back to the
 * schema/type default when nothing matches — inventing a value here is
 * exactly the "confident fabrication" the narrow payload contract
 * (documentImport.types.ts) exists to avoid.
 *
 * **Longest match wins, and that is load-bearing.** 5e's vocabularies nest one
 * term inside another: "uncommon" contains "common", "very rare" contains
 * "rare". Scanning for the *first* candidate the text contains therefore
 * downgraded every Very Rare item to Rare and every Uncommon item to Common,
 * decided purely by the order `ITEM_RARITIES` happens to be declared in. That
 * failure is invisible in review — the field is populated, plausible, and
 * wrong — so it is fixed here rather than left to the DM to catch. Any future
 * candidate list with a shared stem (a `damage_type`, a `school`) inherits the
 * correct behaviour for free.
 */
export function resolveEnum<T extends string>(
  raw: string | undefined,
  candidates: readonly T[],
  fallback: T,
): T {
  if (!raw) return fallback;
  const haystack = raw.toLowerCase();

  let best: T | null = null;
  let bestLength = 0;
  for (const candidate of candidates) {
    const needle = candidate.toLowerCase().replace(/_/g, " ");
    if (haystack.includes(needle) && needle.length > bestLength) {
      best = candidate;
      bestLength = needle.length;
    }
  }
  return best ?? fallback;
}

/**
 * `location.types.ts` exports `LOCATION_TYPE_LABELS` (a `Record`) but no
 * plain array of `LocationType` values the way `monster.types.ts` exports
 * `MONSTER_TYPES`. Deriving from the label map's keys avoids hand-duplicating
 * the enum's membership a second time here, which would drift the moment a
 * type is added to one and not the other.
 */
export const LOCATION_TYPES = Object.keys(LOCATION_TYPE_LABELS) as LocationType[];

/**
 * `Monster.stat_block` is a full `MonsterStatBlock`, not a partial one, even
 * though the `monsters` table's own default is the bare `{}` jsonb — every
 * other write path (`MonsterDetail.vue`'s create form) always fills a
 * complete block before saving, so the column default exists only as a
 * last-resort safety net, not something callers are meant to rely on.
 *
 * `ExtractedMonster.stat_block` is a partial, prose-shaped `ExtractedStatBlock` because a page
 * break can cost the extractor the reactions block without costing the rest.
 * Any required field it didn't recover is filled here with a value chosen to
 * read as obviously placeholder rather than plausible — average ability
 * scores, CR 0 — so a DM reviewing the import isn't misled into thinking the
 * extractor actually read a stat off the page that it did not.
 */
const BLANK_MONSTER_STAT_BLOCK = {
  armor_class: 10,
  hit_points: "1",
  speed: "30 ft.",
  str: 10,
  dex: 10,
  con: 10,
  int: 10,
  wis: 10,
  cha: 10,
  challenge_rating: "0",
};

/**
 * Widens the extractor's partial stat block into a complete one, and repairs the
 * one field whose wire shape differs from the app's.
 *
 * `MonsterStatBlock.skills` is `Record<string, string>` — a free-form key map,
 * which structured outputs cannot express, because it requires
 * `additionalProperties: false` on every object. So the extraction schema asks
 * the model for an array of `{ skill, modifier }` pairs instead, and something
 * has to fold that back.
 *
 * The edge function already does, before it writes `extracted`. This does it
 * again, deliberately: `normalize.ts` is the single place a `MonsterInsert` is
 * constructed, so the guarantee that `stat_block` matches its declared type
 * belongs here rather than depending on an earlier step in a different runtime
 * having run. The two cannot share a module — one is Deno, one is Vite — so the
 * choice is between duplicating six lines and trusting a remote invariant. A row
 * that reaches `monsters.stat_block` with an array where the app expects a map
 * renders wrong everywhere and fails nothing.
 *
 * Already-correct map form passes through untouched, so running twice is safe.
 */
function coerceStatBlock(partial: ExtractedStatBlock | undefined): MonsterStatBlock {
  const merged: ExtractedStatBlock & typeof BLANK_MONSTER_STAT_BLOCK = { ...BLANK_MONSTER_STAT_BLOCK, ...partial };
  const skills: unknown = merged.skills;
  if (Array.isArray(skills)) {
    const record: Record<string, string> = {};
    for (const entry of skills) {
      if (
        typeof entry === "object" && entry !== null &&
        typeof (entry as { skill?: unknown }).skill === "string" &&
        typeof (entry as { modifier?: unknown }).modifier === "string"
      ) {
        record[(entry as { skill: string }).skill] = (entry as { modifier: string }).modifier;
      }
    }
    merged.skills = record;
  }
  // Prose in, structured out (#1017): every action gets its checked structure and
  // the four modifier lines become `defenses`. The extractor never produces either.
  return structureStatBlock(merged);
}

// ── Monsters ─────────────────────────────────────────────────────────────────

/**
 * `sourceTitle` is the DM-chosen "Source book" for this whole sweep (#site-
 * workbench decision, 18 Sep 2026) — `ImportSweepInput.sourceTitle`, threaded
 * down through `buildImportPlan`/`mapEntity` rather than read from module
 * state, so this stays a pure function of its arguments like every other
 * mapper here. It is `null` when the DM left the field blank, which is the
 * honest "no book on file" a hand-created row can also carry — never
 * coerced to `""`.
 */
export function mapExtractedMonster(
  payload: ExtractedMonster,
  campaignId: string,
  provenance: AiProvenance,
  sourceTitle: string | null = null,
): MappedEntity<"monsters"> {
  const row: ImportRowMap["monsters"] = {
    campaign_id: campaignId,
    name: payload.name,
    monster_type: resolveEnum<MonsterType>(payload.monster_type, MONSTER_TYPES, "humanoid"),
    size: resolveEnum<MonsterSize>(payload.size, MONSTER_SIZES, "medium"),
    alignment: payload.alignment ?? "unaligned", // schema default (monsters.alignment)
    habitat: payload.habitat ?? null,
    source: sourceTitle, // the DM's chosen "Source book" for this sweep — see this function's own doc comment
    tags: [], // schema default '{}'; not extracted
    stat_block: coerceStatBlock(payload.stat_block),
    description: capProse(payload.description),
    notes: null, // no corresponding field in ExtractedMonster
    image_url: null,
    cutout_url: null, // no corresponding field in ExtractedMonster (#917 story 1)
    ai_provenance: provenance,
  };
  return { row, links: {} };
}

// ── NPCs ─────────────────────────────────────────────────────────────────────

export function mapExtractedNpc(
  payload: ExtractedNpc,
  campaignId: string,
  provenance: AiProvenance,
  _sourceTitle: string | null = null,
  /** The campaign's current year; lets a plain stated age become a birth year. */
  currentYear: number | null = null,
): MappedEntity<"npcs"> {
  const row: NpcInsert = {
    campaign_id: campaignId,
    name: payload.name,
    race: payload.race ?? null,
    alignment: payload.alignment ?? null, // NPC alignment is free text, no schema default
    age: payload.age ?? null,
    // A plain "45 years" in the source becomes a birth year (never a birthday).
    born_year: currentYear === null ? null : bornYearFromAge(payload.age, currentYear),
    occupation: payload.occupation ?? null,
    location_id: null, // resolved from links.npc_location_name in the sweep's linking phase, see file header
    appearance: capProse(payload.appearance),
    personality: capProse(payload.personality),
    voice: null, // extraction does not read how someone sounds
    backstory: capProse(payload.backstory),
    notes: capProse(payload.notes),
    status: "alive", // schema default; not extracted (ExtractedNpc has no status field)
    // Matches the live column default: `npcs.relationship` is an
    // `npc_relationship` enum defaulting to 'unknown', not the free-text
    // 'neutral' the squashed schema shows — 20260519000001_npc_relationship_5e_scale
    // converted the column to the 5e attitude scale. It is also the honest read
    // for a freshly imported NPC: the party has not met them, so no attitude is
    // known yet.
    relationship: "unknown",
    portrait_url: null,
    cutout_url: null,
    disguise_name: null,
    disguise_portrait_url: null,
    is_revealed: false, // schema default
    tags: [], // schema default '{}'; not extracted
    stat_block: null, // no schema default; NPC statblocks aren't part of this payload
    scriptorium_doc_id: null,
    audience: "nobody", // schema default
    audience_members: [],
    player_visible_fields: [], // schema default '{}'
    ai_provenance: provenance,
  };
  return {
    row,
    links: {
      faction_name: payload.faction_name,
      npc_location_name: payload.location_name,
      ...(payload.kin && payload.kin.length > 0 ? { kin: payload.kin } : {}),
      ...(payload.bonds && payload.bonds.length > 0 ? { bonds: payload.bonds } : {}),
    },
  };
}

// ── Locations ────────────────────────────────────────────────────────────────

export function mapExtractedLocation(
  payload: ExtractedLocation,
  campaignId: string,
  provenance: AiProvenance,
): MappedEntity<"locations"> {
  const row: LocationInsert = {
    campaign_id: campaignId,
    // NOT resolved from `links` the way every other deferred name is (file
    // header) — `guard_location_room_parent` (a BEFORE INSERT trigger) needs
    // this column already correct on the very insert that creates an interior
    // row, which is before the sweep's post-import linking phase has even
    // started. `runLocationsImportKind` (runImportKind.ts) resolves
    // `payload.parent_name` itself, immediately before this row is inserted,
    // and overwrites this field — `null` here is only the value a `link`- or
    // `ignore`-decided sibling (never inserted, so never mutated) would keep.
    parent_id: null,
    name: payload.name,
    location_type: resolveEnum<LocationType>(payload.location_type, LOCATION_TYPES, "other"),
    // Boxed text leads the description: in an adventure it *is* what the room
    // looks like, and the surrounding DM prose is contents and mechanics.
    description: capProse(joinRoomProse(payload.read_aloud, payload.description)),
    notes: capProse(payload.notes),
    tags: [], // not extracted
    image_url: null,
    map_url: null,
    map_pins: [], // schema default '[]'
    is_map_shared: false, // schema default
    audience: "nobody", // schema default
    audience_members: [],
    // Deliberately NOT where a keyed area's boxed text goes (#829), even though
    // "the passage read to players" is close to what this column means.
    //
    // Transcribed publisher prose must never reach a player-visible field. The
    // extractor's standing policy is to summarise narrative text rather than
    // copy it, precisely so this tool cannot become a copying machine; boxed
    // text is the one exception, because a summarised read-aloud box cannot be
    // read at the table. The exception is bounded by keeping it DM-only —
    // `description` above, and `quest_beats.read_aloud`, which
    // `get_player_visible_quest_beats` does not return.
    //
    // `player_summary` is player-facing by definition, so it stays the DM's own
    // words. Do not "fix" this by moving the boxed text here.
    player_summary: null,
    is_description_shared: false, // schema default
    is_npcs_shared: false, // schema default
    is_inventory_shared: false, // schema default
    npc_owner_id: null, // resolved from links.owner_npc_name in the sweep's linking phase, see file header
    related_location_ids: [], // schema default '{}'
    source_map_id: null,
    is_battle_map: false, // schema default
    grid_calibration: null,
    era_start: null,
    era_end: null,
    ai_provenance: provenance,
    // audio_theme omitted — its own type comment says to omit for the column
    // default of null, which is exactly what applies here.
  };
  const roads = cleanRoads(payload.roads);
  return { row, links: { owner_npc_name: payload.owner_npc_name, ...(roads.length > 0 ? { roads } : {}) } };
}

/**
 * A keyed area's boxed text ahead of the DM prose around it, blank line
 * between, skipping either when absent. Not coalesced to "": an absent field
 * stays absent rather than becoming an empty paragraph.
 */
function joinRoomProse(readAloud: string | undefined, description: string | undefined): string | undefined {
  const boxed = readAloud?.trim();
  const prose = description?.trim();
  if (boxed && prose) return `${boxed}\n\n${prose}`;
  return boxed || prose || undefined;
}

// ── Items ────────────────────────────────────────────────────────────────────

/** `sourceTitle` — see `mapExtractedMonster`'s own doc comment. */
export function mapExtractedItem(
  payload: ExtractedItem,
  campaignId: string,
  provenance: AiProvenance,
  sourceTitle: string | null = null,
): MappedEntity<"items"> {
  const itemType = resolveEnum(payload.item_type, ITEM_TYPES, "gear");
  const printed = armorFromImportedText(payload.armor_text, itemType);
  const row: ItemInsert = {
    name: payload.name,
    item_type: itemType,
    subtype: payload.subtype ?? null,
    // The book says what it is called, not always where it is worn; read from the words once, here (#1305).
    worn_slot: deriveWornSlot({ name: payload.name, item_type: itemType, subtype: payload.subtype ?? null, tags: [] }),
    rarity: resolveEnum(payload.rarity, ITEM_RARITIES, "mundane"),
    requires_attunement: payload.requires_attunement ?? false, // schema default
    attunement_requirements: payload.attunement_requirements ?? null,
    weight: payload.weight ?? null,
    cost: payload.cost ?? null,
    damage_rolls: null, // structured damage isn't part of this payload
    armor: printed.armor,
    mechanics: printed.mechanics,
    properties: payload.properties ?? [], // schema default '{}'
    charges: payload.charges ?? null,
    recharge: null,
    spell_ids: [], // schema default '{}'; not extracted
    weapon_range: payload.weapon_range ?? null,
    versatile_damage: payload.versatile_damage ?? null,
    description: payload.description ?? "", // schema default ''; MECHANICAL — never capped, see file header of documentImport.types.ts
    source: sourceTitle,
    // Not extracted, except a launcher's ammo tag, which `weaponAmmoTag` no longer reads from the name (#1305).
    tags: withLauncherAmmoTag([], payload.properties ?? [], payload.name),
    is_ration: isRationName(payload.name),
    image_url: null,
    is_arcane_focus: false, // schema default
    curse_description: null, // no schema default; not extracted
    campaign_id: campaignId,
    ai_provenance: provenance,
    // mastery, source_title/url, bundle_items, image_focal_point, mundane_*,
    // dm_notes, content, content_player_writable omitted — none has a
    // corresponding field in ExtractedItem, so there is nothing to set and
    // each is optional on ItemInsert; the DB applies its own default.
  };
  return { row, links: {} };
}

// ── Spells ───────────────────────────────────────────────────────────────────

function isValidSpellLevel(level: number | undefined): level is number {
  return typeof level === "number" && Number.isInteger(level) && level >= 0 && level <= 9;
}

/** `sourceTitle` — see `mapExtractedMonster`'s own doc comment. */
export function mapExtractedSpell(
  payload: ExtractedSpell,
  campaignId: string,
  provenance: AiProvenance,
  sourceTitle: string | null = null,
): MappedEntity<"spells"> {
  const row: SpellInsert = {
    name: payload.name,
    level: isValidSpellLevel(payload.level) ? payload.level : 1, // schema default; CHECK (0 <= level <= 9)
    school: resolveEnum<SpellSchool>(payload.school, SPELL_SCHOOLS, "evocation"),
    casting_time: payload.casting_time ?? "Action", // schema default; column is free text, not an enum
    casting_time_custom: null,
    range: payload.range ?? "60 ft.", // schema default
    range_custom: null,
    duration: payload.duration ?? "Instantaneous", // schema default
    duration_custom: null,
    components: payload.components ?? [], // schema default '{}'
    material: payload.material ?? null,
    concentration: payload.concentration ?? false, // schema default
    ritual: payload.ritual ?? false, // schema default
    attack_type: null,
    save_attribute: null,
    save_effect: null,
    damage_rolls: null,
    healing_dice: null,
    target_description: null,
    aoe_shape: null,
    aoe_size: null,
    description: payload.description ?? "", // schema default ''; MECHANICAL — never capped, a spell's description IS its rules text
    higher_levels: payload.higher_levels ?? null, // MECHANICAL — never capped
    higher_level_damage: null,
    higher_level_healing: null,
    classes: payload.classes ?? [], // schema default '{}'
    tags: [], // not extracted
    source: sourceTitle,
    source_title: null,
    source_url: null,
    open5e_import: false, // schema default
    image_url: null,
    campaign_id: campaignId,
    ai_provenance: provenance,
    // conceptual_key, ruleset, source_document_key/record_key/revision/license,
    // provenance, casting_options, effect_schema_version, effects,
    // mechanics_reviewed, image_focal_point omitted — all optional and none
    // has a corresponding field in ExtractedSpell.
  };
  return { row, links: {} };
}

// ── Quests ───────────────────────────────────────────────────────────────────

/** The quest's notes as the rich-text JSON the app stores, the summary's
 *  overflow first. Null when there is nothing to keep. */
function questNotesJson(dmContent: string | null | undefined, summaryTail: string | undefined): string | null {
  const own = typeof dmContent === "string" ? dmContent.trim() : "";
  const tail = summaryTail?.trim() ?? "";
  const plain = tail && own ? `${tail}\n\n${own}` : tail || own;
  return plain ? toTiptapJson(plain) : null;
}

/** A route keeps its label and note; an unknown kind is a choice and a blank
 *  label or note is absent. */
function normalizeExtractedRoute(route: QuestSpineRouteResult): QuestSpineRouteResult {
  const label = typeof route.label === "string" ? route.label.trim() : "";
  const note = typeof route.note === "string" ? route.note.trim() : "";
  return {
    ...route,
    kind: route.kind === "parallel" ? "parallel" : "choice",
    label: label || null,
    note: note || null,
  };
}

export function mapExtractedQuest(
  payload: ExtractedQuest,
  campaignId: string,
  provenance: AiProvenance,
): MappedEntity<"quests"> {
  // `quests.summary` is capped at the database (`quests_summary_is_one_line`,
  // migration 20260906160921) to one line, 280 characters, because it is
  // shown verbatim to players — not truncated to it. Running the whole
  // extracted summary through `capProse`'s 600-character word-boundary cut
  // (the same cut used for a character backstory) is how a five-sentence
  // adventure blurb ended up in a one-line field (#799): a cut sentence is a
  // lie, so the fix is to split at the first sentence rather than truncate.
  // The remainder joins the quest's own notes (`dm_content`) below, where
  // prose about the whole quest belongs, never a beat's.
  const { head: summaryHead, tail: summaryTail } = splitQuestSummary(payload.summary);

  const row: QuestInsert = {
    campaign_id: campaignId,
    parent_quest_id: null,
    title: payload.title,
    summary: summaryHead,
    dm_content: questNotesJson(payload.dm_content, summaryTail),
    // 'undiscovered', matching the live column default — and semantically the
    // only defensible value. A quest lifted off a page is one the party has not
    // met yet; importing a setting book's twenty plot hooks as 'active' would
    // dump twenty live quests onto the DM's kanban board and make the import
    // something they have to clean up rather than something they can use.
    //
    // Not extracted, deliberately: `ExtractedQuest` has no status field, because
    // a printed adventure cannot report a *live* campaign's state. The enum and
    // the `QuestStatus` union agree on all five members (undiscovered/rumor/
    // active/completed/failed); the squashed schema's 'on_hold' was renamed to
    // 'rumor' by 20260508000007, so that apparent drift is only in the snapshot.
    status: "undiscovered",
    giver_npc_id: null, // resolved from links.giver_npc_name in a second pass, see file header
    location_id: null, // resolved from links.location_name in a second pass, see file header
    tags: [], // not extracted
    started_at: null,
    resolved_at: null,
    ai_provenance: provenance,
  };
  // The spine travels to the wizard untouched; `src/lib/quests/spine.ts` plans
  // it into rows there, once the quest id exists. An absent or empty `beats`
  // stays absent — a quest with no usable spine imports as a quest with no
  // beats, which the DM can author by hand. Manufacturing a placeholder
  // "Opening beat" to hold the prose is precisely how the generation-one shape
  // would survive its own deletion (#822), so it is not done here either.
  const beats = Array.isArray(payload.beats) ? payload.beats : [];
  const routes = Array.isArray(payload.routes) ? payload.routes : [];
  const objectives = Array.isArray(payload.objectives) ? payload.objectives : [];

  // The summary's overflow went to the quest's `dm_content` above (it must
  // not be lost, and a quest has its own notes again since #1194). It is
  // never put in a beat and never mints one: a beat is a scene the page
  // describes, and #822 bans a fabricated spine.
  const spineBeats = beats;
  const spineRoutes = routes.map(normalizeExtractedRoute);

  const questSpine =
    spineBeats.length > 0 || objectives.length > 0
      ? { beats: spineBeats, routes: spineRoutes, objectives }
      : undefined;

  return {
    row,
    links: { giver_npc_name: payload.giver_npc_name, location_name: payload.location_name },
    questSpine,
  };
}

// ── Factions ─────────────────────────────────────────────────────────────────

export function mapExtractedFaction(
  payload: ExtractedFaction,
  campaignId: string,
  provenance: AiProvenance,
): MappedEntity<"factions"> {
  const row: FactionInsert = {
    // The `factions.campaign_id` *column* is nullable, like all six siblings —
    // it is the `Faction` TS interface that types it `string`, because a
    // campaign-less faction is meaningless to the app even though the database
    // tolerates one. An import always has a campaign (`document_imports.campaign_id`
    // is NOT NULL), so there is nothing to reconcile here.
    campaign_id: campaignId,
    name: payload.name,
    faction_type: payload.faction_type ?? null, // free text, no restricted enum
    description: capProse(payload.description),
    emblem_url: null,
    alignment: payload.alignment ?? null,
    audience: "nobody", // schema default
    audience_members: [],
    tags: [], // schema default '{}'; not extracted
    ai_provenance: provenance,
  };
  return {
    row,
    links: {
      ...(payload.location_names && payload.location_names.length > 0 ? { location_names: payload.location_names } : {}),
      ...(payload.controlled_location_names && payload.controlled_location_names.length > 0
        ? { controlled_location_names: payload.controlled_location_names }
        : {}),
      ...(payload.stances && payload.stances.length > 0 ? { stances: payload.stances } : {}),
    },
  };
}

// ── Deities ──────────────────────────────────────────────────────────────────

/** The non-blank strings of a value that should be a list of them; the extraction is untrusted data. */
function textList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (trimmed !== "") out.push(trimmed);
  }
  return out;
}

function trimmedOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

export function mapExtractedDeity(
  payload: ExtractedDeity,
  campaignId: string,
  provenance: AiProvenance,
): MappedEntity<"deities"> {
  const description = capProse(payload.description);
  const row: DeityInsert = {
    campaign_id: campaignId,
    name: payload.name,
    titles: trimmedOrNull(payload.titles),
    alternate_names: textList(payload.alternate_names),
    pantheon_id: null, // a book does not say which of the DM's pantheons a power belongs to
    alignment: trimmedOrNull(payload.alignment),
    symbol: trimmedOrNull(payload.symbol),
    symbol_image_url: null,
    portrait_url: null,
    portrait_focal_point: null,
    domains: textList(payload.domains),
    portfolio: trimmedOrNull(payload.portfolio),
    description: description ? toTiptapJson(description) : null,
    tags: [],
    audience: "nobody",
    audience_members: [],
    ai_provenance: provenance,
  };
  return { row, links: {} };
}

// ── Canon ────────────────────────────────────────────────────────────────────

/** An exact (case-insensitive) match against a closed set, else the fallback: "small" must not read as "all". */
function pickExact<T extends string>(raw: unknown, candidates: readonly T[], fallback: T): T {
  if (typeof raw !== "string") return fallback;
  const word = raw.trim().toLowerCase();
  return candidates.find((candidate) => candidate === word) ?? fallback;
}

function positiveInt(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : null;
}

/**
 * A canon entry's row and its children. Each field is kept only on the `part` it belongs to (the database refuses
 * `wants` on a truth, `lore_kind` off lore, a month without a year), and the three things a book can never say are
 * never written: a premise `line` or `veil` (agreed with the players), the clock, and the reveal.
 *
 * An unknown `part` reads as `lore`, which is a title and a body and fits whatever the model meant; an unknown
 * premise kind as `theme`; an unknown knowledge mark as `secret`, the one a table can only widen.
 */
export function mapExtractedCanon(
  payload: ExtractedCanon,
  campaignId: string,
  provenance: AiProvenance,
): MappedEntity<"canon"> {
  const part = pickExact(payload.part, IMPORT_CANON_PARTS, "lore");
  const text = trimmedOrNull(payload.text);
  const year = part === "lore" ? (typeof payload.world_year === "number" && Number.isInteger(payload.world_year) ? payload.world_year : null) : null;
  const month = year === null ? null : positiveInt(payload.world_month);
  const day = month === null ? null : positiveInt(payload.world_day);

  const row: CanonImportRow = {
    campaign_id: campaignId,
    part,
    premise_kind: part === "premise" ? pickExact(payload.premise_kind, IMPORT_PREMISE_KINDS, "theme") : null,
    knowledge: part === "truth" ? pickExact(payload.knowledge, KNOWLEDGE_MARKS, "secret") : null,
    title: payload.title.trim(),
    body: text ? toTiptapJson(text) : null,
    wants: part === "force" ? trimmedOrNull(payload.wants) : null,
    lore_kind: part === "lore" ? pickExact(payload.lore_kind, LORE_KINDS, "other") : null,
    world_year: year,
    world_month: month,
    world_day: day,
    ai_provenance: provenance,
  };

  const clues: ExtractedCanonClue[] = [];
  if (part === "secret" && Array.isArray(payload.clues)) {
    for (const clue of payload.clues) {
      const title = trimmedOrNull(clue?.title);
      if (title === null) continue;
      const where = trimmedOrNull(clue.where);
      clues.push(where ? { title, where } : { title });
    }
  }
  const passages: NonNullable<EntityCanonLinks["canon"]>["passages"] = [];
  if (part === "lore" && Array.isArray(payload.passages)) {
    for (const passage of payload.passages) {
      const title = trimmedOrNull(passage?.title);
      if (title === null) continue;
      const body = trimmedOrNull(passage.text);
      const where = trimmedOrNull(passage.where);
      passages.push({ title, ...(body ? { text: body } : {}), ...(where ? { where } : {}), bodyJson: body ? toTiptapJson(body) : null });
    }
  }

  return {
    row,
    links: {
      canon: {
        part,
        known_to: part === "truth" && row.knowledge === "some" ? textList(payload.known_to) : [],
        steps: part === "force" ? textList(payload.steps) : [],
        quests: part === "force" ? textList(payload.quests) : [],
        clues,
        passages,
      },
    },
  };
}

// ── Encounters ───────────────────────────────────────────────────────────────

/**
 * Mirrors the 1..20 range `EncounterCombatants.vue`'s own +/- control
 * enforces — same convention as `lib/encounters/resolveGeneratedCombatants.ts`'s
 * `clampCount`, duplicated rather than imported since that module lives in a
 * different feature folder for a three-line clamp. An extracted count outside
 * that range is clamped rather than producing a combatant slot the builder's
 * own UI has no way to represent.
 */
function clampCombatantCount(count: number): number {
  if (!Number.isFinite(count)) return 1;
  return Math.min(20, Math.max(1, Math.round(count)));
}

export function mapExtractedEncounter(
  payload: ExtractedEncounter,
  campaignId: string,
  provenance: AiProvenance,
): MappedEntity<"encounters"> {
  // Every combatant slot is built here with a name and a count but no id —
  // resolving `monster_id`/`npc_id` needs a database lookup, which this pure
  // mapper cannot perform (file header). `resolveEncounterCombatants` below
  // is the second pass the wizard runs once the encounter row itself exists.
  const combatants: CombatantDef[] = (payload.combatants ?? []).map((combatant) => ({
    id: crypto.randomUUID(),
    monster_id: null,
    npc_id: null,
    count: clampCombatantCount(combatant.count),
    // Room occupants a chapter extracts as a fight read as hostile by
    // default — the same default `resolveGeneratedCombatants.ts` uses for an
    // AI-generated combatant. The DM can retint any of them in the builder.
    faction_id: "enemy",
    custom_name: combatant.name.trim().length > 0 ? combatant.name.trim() : null,
  }));

  const row: ImportRowMap["encounters"] = {
    campaign_id: campaignId,
    name: payload.name,
    description: capProse(payload.description),
    party_member_ids: [], // schema default '{}'; the party isn't known at import time
    companion_ids: [], // schema default '{}'
    party_member_factions: {}, // schema default '{}'
    combatants,
    factions: [...DEFAULT_FACTIONS],
    item_ids: [], // not extracted — #840 deliberately doesn't wire loot or traps
    trap_ids: [], // not extracted — see file header
    reward_currency_pools: [], // schema default '{}'; not extracted
    location_id: null, // resolved from links.encounter_location_name in a second pass, see file header
    is_finished: false, // schema default
    events: [], // schema default '[]'; not extracted
    lair_enabled: false, // schema default
    lair_owner_def_id: null, // schema default
    audio_theme: null, // column default; no audio is requested
    ai_provenance: provenance,
  };
  return { row, links: { encounter_location_name: payload.location_name } };
}

/**
 * Resolves each proposed combatant's name to a real `monster_id`/`npc_id`,
 * after the encounter's own row already exists (#840) — the same
 * "second pass over an already-inserted row" idiom `resolveLinks`
 * (importPlan.ts) uses for a plain FK column, extended here because a
 * combatant slot isn't a single named field: it's one entry in an array the
 * pure mapper above could only build with a name.
 *
 * NPCs are tried first: a named individual ("Grallak Kur") is more specific
 * than a creature kind, and `resolve_monster_references` (#837) has no
 * reason to know about NPCs at all — it only searches `monsters` and
 * `library_monsters`. A combatant matching neither keeps its `custom_name`
 * and both ids null, which is a real, reviewable state the wizard surfaces
 * as an unresolved name — never silently dropped, and never guessed at.
 *
 * A combatant that already carries an id (or never had a name to resolve —
 * `custom_name` null) passes through unchanged, so this is safe to call with
 * a full `combatants` array rather than only the unresolved slice.
 *
 * `npcLookup` and `monsterMatches` are typed structurally rather than
 * imported from importPlan.ts (`NameLookupRow`) / entityMatching.ts
 * (`EntityMatch`) — this module sits *below* both in the import graph
 * (importPlan.ts imports `ENTITY_MAPPERS` from here), so importing back from
 * either for a two-field shape would be a cycle for no real gain. The
 * wizard's own `NameLookupRow[]` and `Map<string, EntityMatch>` already
 * satisfy these parameter types structurally.
 */
export function resolveEncounterCombatants(
  combatants: readonly CombatantDef[],
  npcLookup: readonly { id: string; name: string }[],
  monsterMatches: ReadonlyMap<string, { targetId: string }>,
): CombatantDef[] {
  return combatants.map((combatant) => {
    const name = combatant.custom_name;
    if (!name) return combatant; // already resolved, or never had a name to resolve

    const npc = findEncounterCandidateByName(npcLookup, name);
    if (npc) return { ...combatant, npc_id: npc.id, monster_id: null, custom_name: null };

    const monster = monsterMatches.get(name);
    if (monster) return { ...combatant, monster_id: monster.targetId, npc_id: null, custom_name: null };

    return combatant;
  });
}

/**
 * Matches through `normalizeEntityName` — mirrors importPlan.ts's own
 * `findByName`, which uses the same normalizer for the same reason (a page's
 * raw name and an existing row's name only need to agree once articles and
 * pluralisation are stripped). Duplicated rather than imported from
 * importPlan.ts: see `resolveEncounterCombatants`'s doc comment for why this
 * module doesn't import from there; `entityName.ts` sits below both, so
 * importing the normalizer itself is not the same cycle.
 */
function findEncounterCandidateByName<T extends { name: string }>(
  candidates: readonly T[],
  name: string,
): T | undefined {
  const needle = normalizeEntityName(name);
  if (needle === null) return undefined;
  return candidates.find((c) => normalizeEntityName(c.name) === needle);
}

// ── Dispatcher ───────────────────────────────────────────────────────────────

type EntityMapper<K extends ImportEntityKind> = (
  payload: ExtractedPayloadMap[K],
  campaignId: string,
  provenance: AiProvenance,
) => MappedEntity<K>;

/**
 * Kind → mapper, typed against `{ [K in ImportEntityKind]: EntityMapper<K> }`
 * via `satisfies` so a new kind added to `IMPORT_ENTITY_KINDS` without a
 * matching mapper here is a compile error, not a silently-skipped wizard step.
 *
 * `campaignId` is `string`, not `string | null`, throughout. An import is
 * always into a specific campaign — `document_imports.campaign_id` is NOT NULL
 * (migration 20260824204224) — so a null could only arrive from a caller
 * mistake, and accepting one here would let it reach a row instead of failing
 * at the type. An earlier draft widened it and cast this entry back, which is
 * the same hole with a lid on it.
 */
export const ENTITY_MAPPERS = {
  monsters: mapExtractedMonster,
  npcs: mapExtractedNpc,
  locations: mapExtractedLocation,
  items: mapExtractedItem,
  spells: mapExtractedSpell,
  quests: mapExtractedQuest,
  factions: mapExtractedFaction,
  deities: mapExtractedDeity,
  canon: mapExtractedCanon,
  encounters: mapExtractedEncounter,
} satisfies { [K in ImportEntityKind]: EntityMapper<K> };
