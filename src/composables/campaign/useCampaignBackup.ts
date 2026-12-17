import { settleTraitSpells } from "@/lib/campaign/restoreTraitSpells";
import { onlyExistingColumns } from "@/lib/campaign/existingColumns";
import { upgradeFoldedItems } from "@/lib/campaign/foldedItems";
import { upgradeLegacyInfusions } from "@/lib/campaign/legacyInfusions";
import { stripRetiredQuestColumns } from "@/lib/quests/retiredQuestColumns";
import { audienceFromBackupRow, audienceFromVisibleTo } from "@/lib/reveal";
import { upgradedAudience, upgradedDocumentAudience } from "@/lib/campaign/audienceUpgrade";
import { ref } from "vue";
import { useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { fromDynamicTable } from "@/lib/supabaseDynamic";
import type { Campaign } from "@/types/campaign.types";
import {
  sortByHierarchy,
  buildIdMapFromArrays,
  remapKeep as r,
  splitLegacyKin,
  remapKeepArr as rArr,
  remapOrNull,
  type IdMap,
} from "@/lib/campaign/campaignSerialization";
import { legacyTiesToLinks, remapLinkEnds } from "@/lib/campaign/worldLinkTransfer";
import { restoredRollEntries } from "@/lib/campaign/rollEntryTransfer";
import { restoredNameCulture } from "@/lib/campaign/nameCulturePin";
import { restoreSessions } from "@/lib/campaign/backupSessions";
import {
  PLACEMENT_LIBRARY_TARGETS,
  restoredPlacements,
  restoredRoads,
  uncarriedIds,
} from "@/lib/campaign/atlasTransfer";
import { localDateString } from "@/composables/calendar/useLocalToday";
import { remapMentionIds as rMention } from "@/lib/campaign/mentionRemap";
import { remapBooksForImport } from "@/scriptorium/public/lib/bookTransfer";
import type { JSONContent } from "@tiptap/core";
import { importableRecipe } from "@/mapwright/public/placeRecipe";
import { disposeHomebrewAndDeleteCampaign } from "@/composables/campaign/useCampaigns";
import { downloadBlob } from "@/lib/downloadBlob";
import { isGameSystemKey } from "@/systems/registry";
import { membersLosingTheirClass } from "@/lib/campaign/legacyClassMirror";
import { exportedLevelGrant, levelGrantsOfFile } from "@/lib/campaign/legacyLevelGrants";
import { restoreLevelGrants } from "@/lib/campaign/restoreLevelGrants";
import { upgradePartyMemberSpellSlots } from "@/lib/campaign/legacySpellSlots";
import { upgradePartyMemberResources } from "@/lib/campaign/legacyResources";
import { upgradeEncounterCoins, upgradeLootTableCoins, upgradePartyMemberCoins } from "@/lib/campaign/legacyCoins";
import { upgradeTrackerStateRows } from "@/lib/campaign/legacyTrackerState";
import { upgradeLegacyGameSystem } from "@/lib/campaign/legacyGameSystem";
import { upgradeLegacyAiLevel } from "@/lib/campaign/legacyAiLevel";
import { upgradeRuleKey } from "@/lib/campaign/legacyRuleKeys";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

/**
 * Version 3 (#934) stores coins as campaign-defined maps. A version 2 backup carries the five fixed 5e coins and is
 * translated on restore (`legacyCoins`); anything older is refused.
 */
export const BACKUP_FORMAT_VERSION = "3";

export interface GrimoireBackup {
  version: typeof BACKUP_FORMAT_VERSION | "2";
  file_type: "backup";
  exported_at: string;
  campaign: Row;
  party_members: Row[];
  /** The private backstory openings (#1290), one per character that has one. Absent from a backup taken before they
   *  had a table of their own: there the opening is the character's `player_description`, and is restored as private. */
  party_member_backstories?: Row[];
  /** The levels each character has been given and what each spent one gave (#1298), as `exportedLevelGrant` writes them.
   *  Absent from a backup taken before levels were grants: there they are built from the characters' own columns and class rows. */
  level_grants?: Row[];
  character_classes: Row[];
  /** The class and subclass definitions the characters are pinned to: the
   *  campaign's own, plus any campaign-less one a character plays. */
  custom_classes: Row[];
  custom_subclasses: Row[];
  character_spells: Row[];
  companions: Row[];
  notes: Row[];
  /** The session log, planned evenings included (their plan columns); notes and answers point into it. Absent from a
   *  backup taken before the log existed (see `restoreSessions`). */
  campaign_sessions?: Row[];
  calendar_events: Row[];
  npcs: Row[];
  npc_inventory: Row[];
  factions: Row[];
  faction_npcs: Row[];
  faction_party_members: Row[];
  /** Every free tie of the campaign (#1084): NPC bonds, PC connections, faction stances, places, holdings. Absent
   *  from a backup taken before the World Web, which carried them in the five arrays below. */
  world_links?: Row[];
  /** The tie tables a backup taken before the World Web carries instead of `world_links`. Read only to turn
   *  them into links (`legacyTiesToLinks`); never written. */
  npc_relationships?: Row[];
  npc_pc_notes?: Row[];
  faction_locations?: Row[];
  faction_items?: Row[];
  faction_relations?: Row[];
  locations: Row[];
  store_items: Row[];
  /** What is placed on the places, and the roads between them (#1450). Absent from a backup taken before they were carried. */
  location_placements?: Row[];
  location_roads?: Row[];
  /** The campaign's own traps, dungeon features and notice boards, which placements point at (#1450). A trap or
   *  feature in no campaign is the account's library and is not carried. Absent from an older backup. */
  traps?: Row[];
  dungeon_features?: Row[];
  notice_boards?: Row[];
  notice_board_pins?: Row[];
  quests: Row[];
  quest_objectives: Row[];
  quest_refs: Row[];
  /** The quest's progress clocks (#1011). Absent from a backup taken before
   *  clocks existed. `filled` is not restorable: only the clock-ticking
   *  functions may write it, so a restored clock starts empty. */
  quest_clocks?: Row[];
  /**
   * The merged consequence rule table (#794). Excludes any rule conditioned on
   * a beat or edge (`on_beat_id` / `on_edge_id` non-null) — this backup format
   * has never carried the beats/flow system (`quest_beats`, `quest_beat_edges`,
   * ...), so a beat- or edge-scoped rule has no beat to import against and
   * would either dangle or violate the FK. Only objective-became and
   * quest-settled rules travel; see the fetch in `buildExport`.
   */
  quest_consequences: Row[];
  encounters: Row[];
  discovered_monsters: Row[];
  party_inventory: Row[];
  sounds: Row[];
  campaign_rules: Row[];
  /** The campaign's custom rules, which its tracker values belong to. Absent in a backup taken before they were carried. */
  rules?: Row[];
  crafting_recipes: Row[];
  crafting_recipe_ingredients: Row[];
  crafting_recipe_modifiers: Row[];
  crafting_recipe_outputs: Row[];
  party_member_tracker_state: Row[];
  roll_tables: Row[];
  loot_tables: Row[];
  puzzle_rooms: Row[];
  pinned_forms: Row[];
  /** Answers to a plan, keyed by `session_id`. A file from before one session record (#1437 t8) keys them by
   *  `session_proposal_id` and carries `session_proposals`; `restoreSessions` folds those into the log. */
  session_availability: Row[];
  /** Read only to fold into the log (see `restoreSessions`); never written. Absent from a file made since. */
  session_proposals?: Row[];
  /** The table's rhythm (#1213), at most one row. Absent from a backup taken before cadences existed.
   *  Players' "I can't make it" rows are not backed up: a restore re-attributes every row to the
   *  restorer, which would turn each player's absence into the DM's. */
  session_cadences?: Row[];
  chronicler_images: Row[];
  entity_notes: Row[];
  /** The campaign's own Scriptorium documents (#915). Absent from a backup
   *  taken before documents could belong to a campaign. */
  scriptorium_documents?: Row[];
  /** Those documents' chapters (#1115). Absent from a backup taken before books had chapters, whose documents carry `content`. */
  scriptorium_chapters?: Row[];
  /** What an NPC and the party have told each other (#1019). Absent from a
   *  backup taken before the ledger existed. */
  npc_memories?: Row[];
  /** Who is whose parent, spouse or sibling (#1083). Absent from a backup taken before family trees. */
  kin_links?: Row[];
  _meta: {
    entity_counts: Record<string, number>;
    app_version: string;
  };
}

export interface BackupPreview {
  campaignName: string;
  exportedAt: string;
  entityCounts: Record<string, number>;
}

// ── Query helpers ────────────────────────────────────────────────────────────

async function qByCampaign(table: string, campaignId: string): Promise<Row[]> {
  const { data, error } = await fromDynamicTable(table)
    .select("*")
    .eq("campaign_id", campaignId);
  if (error) throw error;
  return (data ?? []) as Row[];
}

async function qByIds(table: string, field: string, ids: string[]): Promise<Row[]> {
  if (ids.length === 0) return [];
  const { data, error } = await fromDynamicTable(table)
    .select("*")
    .in(field, ids);
  if (error) throw error;
  return (data ?? []) as Row[];
}

/**
 * Every custom class (or subclass) the campaign owns, plus any a character is
 * pinned to that sits outside it (a campaign-less one). A pinned definition the
 * exporter cannot read would restore as a pin to nothing, so it refuses.
 */
async function qDefinitions(
  table: "custom_classes" | "custom_subclasses",
  campaignId: string,
  pinnedIds: string[],
): Promise<Row[]> {
  const own = await qByCampaign(table, campaignId);
  const have = new Set(own.map((d) => d.id as string));
  const missing = [...new Set(pinnedIds)].filter((id) => !have.has(id));
  const extra = await qByIds(table, "id", missing);
  if (extra.length < missing.length) {
    throw new Error(
      "A character in this campaign plays a homebrew class or subclass you cannot see, so the campaign cannot be backed up. Approve it for your table first (that copies it into your table's content).",
    );
  }
  return [...own, ...extra];
}

/**
 * `quest_consequences` for these quests, excluding any rule conditioned on a
 * beat or edge — this backup format has never carried the beats/flow system,
 * so a beat-/edge-scoped rule has nothing to import against on the other end.
 * See the field comment on `GrimoireBackup.quest_consequences`.
 */
async function qQuestConsequences(questIds: string[]): Promise<Row[]> {
  if (questIds.length === 0) return [];
  const { data, error } = await supabase
    .from("quest_consequences")
    .select("*")
    .in("quest_id", questIds)
    .is("on_beat_id", null)
    .is("on_edge_id", null);
  if (error) throw error;
  return (data ?? []) as Row[];
}

// ── Export ───────────────────────────────────────────────────────────────────

/** Sensitive campaign fields that must be stripped before export. */
const CAMPAIGN_STRIP_FIELDS = [
  "user_id",
  "spotify_client_id",
  "ical_token",
];

async function buildExport(campaignId: string): Promise<GrimoireBackup> {
  // Phase 1: campaign-scoped entities (parallel)
  const [
    campaignRow,
    partyMembers,
    companions,
    notes,
    campaignSessions,
    calendarEvents,
    npcs,
    factions,
    locations,
    quests,
    encounters,
    sounds,
    campaignRules,
    customRules,
    craftingRecipes,
    rollTables,
    lootTables,
    puzzleRooms,
    discoveredMonsters,
    partyInventory,
    trackerState,
    pinnedForms,
    npcInventory,
    worldLinks,
    chroniclerImages,
    entityNotes,
    scriptoriumDocuments,
    npcMemories,
    kinLinks,
    sessionCadences,
    locationRoads,
    traps,
    dungeonFeatures,
    noticeBoards,
    noticeBoardPins,
  ] = await Promise.all([
    supabase.from("campaigns").select("*").eq("id", campaignId).single().then(({ data, error }) => {
      if (error) throw error;
      return data as Row;
    }),
    qByCampaign("party_members", campaignId),
    qByCampaign("companions", campaignId),
    qByCampaign("notes", campaignId),
    qByCampaign("campaign_sessions", campaignId),
    qByCampaign("calendar_events", campaignId),
    qByCampaign("npcs", campaignId),
    qByCampaign("factions", campaignId),
    qByCampaign("locations", campaignId),
    qByCampaign("quests", campaignId),
    qByCampaign("encounters", campaignId),
    qByCampaign("sounds", campaignId),
    qByCampaign("campaign_rules", campaignId),
    qByCampaign("rules", campaignId),
    qByCampaign("crafting_recipes", campaignId),
    qByCampaign("roll_tables", campaignId),
    qByCampaign("loot_tables", campaignId),
    qByCampaign("puzzle_rooms", campaignId),
    qByCampaign("discovered_monsters", campaignId),
    qByCampaign("party_inventory", campaignId),
    qByCampaign("party_member_tracker_state", campaignId),
    qByCampaign("pinned_forms", campaignId),
    qByCampaign("npc_inventory", campaignId),
    qByCampaign("world_links", campaignId),
    qByCampaign("chronicler_images", campaignId),
    qByCampaign("entity_notes", campaignId),
    qByCampaign("scriptorium_documents", campaignId),
    qByCampaign("npc_memories", campaignId),
    qByCampaign("kin_links", campaignId),
    qByCampaign("session_cadences", campaignId),
    qByCampaign("location_roads", campaignId),
    qByCampaign("traps", campaignId),
    qByCampaign("dungeon_features", campaignId),
    qByCampaign("notice_boards", campaignId),
    qByCampaign("notice_board_pins", campaignId),
  ]);

  // Phase 2: child entities keyed by parent IDs (parallel)
  const pmIds = partyMembers.map((r) => r.id as string);
  const factionIds = factions.map((r) => r.id as string);
  const questIds = quests.map((r) => r.id as string);
  const recipeIds = craftingRecipes.map((r) => r.id as string);
  const sessionIds = campaignSessions.map((r) => r.id as string);
  const locationIds = locations.map((r) => r.id as string);

  const [
    characterClasses,
    partyMemberBackstories,
    levelGrants,
    characterSpells,
    factionNpcs,
    factionPartyMembers,
    questObjectives,
    questRefs,
    questClocks,
    questConsequences,
    recipeIngredients,
    recipeModifiers,
    recipeOutputs,
    sessionAvailability,
    storeItems,
    locationPlacements,
  ] = await Promise.all([
    qByIds("character_classes", "party_member_id", pmIds),
    qByIds("party_member_backstories", "party_member_id", pmIds),
    qByIds("level_grants", "party_member_id", pmIds),
    qByIds("character_spells", "party_member_id", pmIds),
    qByIds("faction_npcs", "faction_id", factionIds),
    qByIds("faction_party_members", "faction_id", factionIds),
    qByIds("quest_objectives", "quest_id", questIds),
    qByIds("quest_refs", "quest_id", questIds),
    qByIds("quest_clocks", "quest_id", questIds),
    qQuestConsequences(questIds),
    qByIds("crafting_recipe_ingredients", "recipe_id", recipeIds),
    qByIds("crafting_recipe_modifiers", "recipe_id", recipeIds),
    qByIds("crafting_recipe_outputs", "recipe_id", recipeIds),
    qByIds("session_availability", "session_id", sessionIds),
    qByIds("store_items", "location_id", locationIds),
    qByIds("location_placements", "location_id", locationIds),
  ]);

  const [customClasses, customSubclasses] = await Promise.all([
    qDefinitions(
      "custom_classes",
      campaignId,
      characterClasses
        .filter((cc) => cc.class_definition_kind === "custom")
        .map((cc) => cc.class_definition_id as string),
    ),
    qDefinitions(
      "custom_subclasses",
      campaignId,
      characterClasses
        .map((cc) => cc.subclass_definition_id)
        .filter((id): id is string => typeof id === "string"),
    ),
  ]);

  // A book's chapters hang off the book, not the campaign.
  const scriptoriumChapters = await qByIds(
    "scriptorium_chapters",
    "document_id",
    scriptoriumDocuments.map((doc) => doc.id as string),
  );

  // Strip sensitive fields from campaign row
  const campaignExport = { ...campaignRow };
  for (const field of CAMPAIGN_STRIP_FIELDS) delete campaignExport[field];

  const entityCounts: Record<string, number> = {
    party_members: partyMembers.length,
    companions: companions.length,
    notes: notes.length,
    campaign_sessions: campaignSessions.length,
    scriptorium_documents: scriptoriumDocuments.length,
    npc_memories: npcMemories.length,
    kin_links: kinLinks.length,
    world_links: worldLinks.length,
    calendar_events: calendarEvents.length,
    npcs: npcs.length,
    factions: factions.length,
    locations: locations.length,
    quests: quests.length,
    encounters: encounters.length,
    sounds: sounds.length,
    rules: customRules.length,
    crafting_recipes: craftingRecipes.length,
    roll_tables: rollTables.length,
    loot_tables: lootTables.length,
    puzzle_rooms: puzzleRooms.length,
    discovered_monsters: discoveredMonsters.length,
    party_inventory: partyInventory.length,
    custom_classes: customClasses.length,
    custom_subclasses: customSubclasses.length,
    location_roads: locationRoads.length,
    location_placements: locationPlacements.length,
    traps: traps.length,
    dungeon_features: dungeonFeatures.length,
    notice_boards: noticeBoards.length,
  };

  return {
    version: BACKUP_FORMAT_VERSION,
    file_type: "backup",
    exported_at: new Date().toISOString(),
    campaign: campaignExport,
    party_members: partyMembers,
    party_member_backstories: partyMemberBackstories,
    level_grants: levelGrants.map(exportedLevelGrant),
    character_classes: characterClasses,
    custom_classes: customClasses,
    custom_subclasses: customSubclasses,
    character_spells: characterSpells,
    companions,
    notes,
    campaign_sessions: campaignSessions,
    calendar_events: calendarEvents,
    npcs,
    npc_inventory: npcInventory,
    factions,
    faction_npcs: factionNpcs,
    faction_party_members: factionPartyMembers,
    world_links: worldLinks,
    locations,
    store_items: storeItems,
    location_placements: locationPlacements,
    location_roads: locationRoads,
    traps,
    dungeon_features: dungeonFeatures,
    notice_boards: noticeBoards,
    notice_board_pins: noticeBoardPins,
    quests,
    quest_objectives: questObjectives,
    quest_refs: questRefs,
    quest_clocks: questClocks,
    quest_consequences: questConsequences,
    encounters,
    discovered_monsters: discoveredMonsters,
    party_inventory: partyInventory,
    sounds,
    campaign_rules: campaignRules,
    rules: customRules,
    crafting_recipes: craftingRecipes,
    crafting_recipe_ingredients: recipeIngredients,
    crafting_recipe_modifiers: recipeModifiers,
    crafting_recipe_outputs: recipeOutputs,
    party_member_tracker_state: trackerState,
    roll_tables: rollTables,
    loot_tables: lootTables,
    puzzle_rooms: puzzleRooms,
    pinned_forms: pinnedForms,
    session_availability: sessionAvailability,
    session_cadences: sessionCadences,
    chronicler_images: chroniclerImages,
    entity_notes: entityNotes,
    scriptorium_documents: scriptoriumDocuments,
    scriptorium_chapters: scriptoriumChapters,
    npc_memories: npcMemories,
    kin_links: kinLinks,
    _meta: { entity_counts: entityCounts, app_version: "1.0.0" },
  };
}

function downloadBackup(backup: GrimoireBackup): void {
  const name = (backup.campaign.name as string) ?? "campaign";
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  downloadBlob(blob, `${slug}.grimoire-backup`);
}

// ── Import ───────────────────────────────────────────────────────────────────

/** Remap child_location_id in each map pin so location links survive import. */
function remapMapPins(pins: unknown, map: IdMap): unknown {
  if (!Array.isArray(pins)) return pins;
  return pins.map((pin) => ({
    ...(pin as Row),
    child_location_id: r(pin.child_location_id, map),
  }));
}

/** Build a Map<oldId → newId> for all entities that have their own UUID id column. */
function buildIdMap(backup: GrimoireBackup): IdMap {
  const entityArrays: Row[][] = [
    backup.party_members,
    backup.character_classes,
    backup.custom_classes,
    backup.custom_subclasses,
    backup.character_spells,
    backup.companions,
    backup.notes,
    backup.campaign_sessions ?? [],
    backup.calendar_events,
    backup.npcs,
    backup.npc_inventory,
    backup.factions,
    backup.faction_npcs,
    backup.faction_party_members,
    backup.locations,
    backup.store_items,
    backup.quests,
    backup.quest_objectives,
    backup.quest_refs,
    backup.quest_clocks ?? [],
    backup.quest_consequences,
    backup.encounters,
    backup.discovered_monsters,
    backup.party_inventory,
    backup.sounds,
    backup.rules ?? [],
    backup.crafting_recipes,
    backup.crafting_recipe_ingredients,
    backup.crafting_recipe_modifiers,
    backup.crafting_recipe_outputs,
    backup.party_member_tracker_state,
    backup.roll_tables,
    backup.loot_tables,
    backup.puzzle_rooms,
    backup.pinned_forms,
    backup.session_proposals ?? [],
    backup.session_availability,
    backup.session_cadences ?? [],
    backup.chronicler_images,
    backup.scriptorium_documents ?? [],
    backup.scriptorium_chapters ?? [],
    backup.npc_memories ?? [],
    backup.kin_links ?? [],
    backup.world_links ?? [],
    backup.location_placements ?? [],
    backup.location_roads ?? [],
    backup.traps ?? [],
    backup.dungeon_features ?? [],
    backup.notice_boards ?? [],
    backup.notice_board_pins ?? [],
  ];

  return buildIdMapFromArrays(entityArrays);
}

/** Insert rows in batches, omitting specified fields. */
async function batchInsert(table: string, rows: Row[], omit: string[] = []): Promise<void> {
  if (rows.length === 0) return;
  const BATCH = 100;
  const current = await onlyExistingColumns(table, rows);
  for (let i = 0; i < current.length; i += BATCH) {
    const batch = current.slice(i, i + BATCH).map((r) => {
      const copy = { ...r };
      for (const f of omit) delete copy[f];
      return copy;
    });
    const { error } = await fromDynamicTable(table).insert(batch);
    if (error) throw new Error(`Insert into ${table} failed: ${error.message}`);
  }
}

/**
 * The world links of a backup, ready to insert into the new campaign. An end restores when it is a row the backup
 * carries (an NPC, character, faction or place, remapped onto its copy) or a general item or deity of the
 * account (`campaign_id` null, kept as it is). A link to an item or deity scoped to the old campaign points at
 * something the backup does not carry, and a link cannot point outside its campaign, so it is left out with the
 * links whose other end did not come over.
 */
async function restoredWorldLinks(links: Row[], idMap: IdMap, campaignId: string, userId: string): Promise<Row[]> {
  const general = {
    item: await generalIds("items", links, "item"),
    deity: await generalIds("deities", links, "deity"),
  };
  const rows: Row[] = [];
  for (const link of links) {
    const ends = remapLinkEnds(link, (kind, id) => {
      if (kind === "item" || kind === "deity") return general[kind].has(id) ? id : null;
      return idMap.get(id) ?? null;
    });
    if (!ends) continue;
    const { audience, audience_members } = upgradedAudience(link, (ids) => rArr(ids, idMap));
    rows.push({
      ...ends,
      id: r(link.id, idMap),
      campaign_id: campaignId,
      user_id: userId,
      type: link.type,
      note: rMention(link.note, idMap),
      told: rMention(link.told, idMap),
      audience,
      audience_members,
      ai_provenance: link.ai_provenance,
      ...(typeof link.created_at === "string" ? { created_at: link.created_at } : {}),
    });
  }
  return rows;
}

/**
 * The tracker values of a backup, each on its own rule: a rule the backup carries, or one of the account's that is in no campaign
 * (kept as it is). A value whose rule is neither, as in a backup taken before rules were carried, belongs to nothing here and is left out.
 */
async function restoredTrackerValues(backup: GrimoireBackup, idMap: IdMap, campaignId: string): Promise<Row[]> {
  const values = upgradeTrackerStateRows(backup.party_member_tracker_state);
  const carried = new Set((backup.rules ?? []).map((rule) => rule.id));
  const elsewhere = [...new Set(values.map((value) => value.rule_id as string).filter((id) => !carried.has(id)))];
  const general = new Set<string>();
  if (elsewhere.length > 0) {
    const { data, error } = await supabase.from("rules").select("id").is("campaign_id", null).in("id", elsewhere);
    if (error) throw error;
    for (const row of data) general.add(row.id);
  }
  return values
    .filter((value) => carried.has(value.rule_id) || general.has(value.rule_id as string))
    .map((value) => ({
      ...value,
      id: r(value.id, idMap),
      campaign_id: campaignId,
      party_member_id: r(value.party_member_id, idMap),
      rule_id: r(value.rule_id, idMap),
    }));
}

/** Of the items or deities the links name as one end, the ids that belong to no campaign (so are the account's). */
async function generalIds(table: "items" | "deities", links: Row[], kind: "item" | "deity"): Promise<Set<string>> {
  const wanted = new Set<string>();
  for (const link of links) {
    for (const side of ["from", "to"] as const) {
      if (link[`${side}_kind`] === kind && typeof link[`${side}_${kind}_id`] === "string") wanted.add(link[`${side}_${kind}_id`] as string);
    }
  }
  if (wanted.size === 0) return new Set();
  const { data, error } = await supabase.from(table).select("id").is("campaign_id", null).in("id", [...wanted]);
  if (error) throw error;
  return new Set(data.map((row) => row.id));
}

/** Of these ids, the ones that are the restorer's own entries in no campaign, so usable in the restored one. */
async function ownLibraryIds(
  table: (typeof PLACEMENT_LIBRARY_TARGETS)[keyof typeof PLACEMENT_LIBRARY_TARGETS],
  ids: string[],
  userId: string,
): Promise<string[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase.from(table).select("id").is("campaign_id", null).eq("user_id", userId).in("id", ids);
  if (error) throw error;
  return data.map((row) => row.id);
}

/** Rich text held in a jsonb column: the mentions are remapped and the value keeps the shape it had. */
function remapJsonMentions(value: unknown, idMap: IdMap): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return rMention(value, idMap);
  return JSON.parse(rMention(JSON.stringify(value), idMap) as string);
}

/** Placements and roads, after every row they can point at is in. */
async function restoreAtlasLinks(backup: GrimoireBackup, idMap: IdMap, campaignId: string, userId: string): Promise<void> {
  const placements = backup.location_placements ?? [];
  const roads = backup.location_roads ?? [];
  const own = new Set<string>();
  for (const [column, table] of Object.entries(PLACEMENT_LIBRARY_TARGETS)) {
    const named = column === "roll_table_id" ? [...placements, ...roads] : placements;
    for (const id of await ownLibraryIds(table, uncarriedIds(named, column, idMap), userId)) own.add(id);
  }
  await batchInsert("location_placements", restoredPlacements(placements, idMap, own, userId));
  await batchInsert("location_roads", restoredRoads(roads, idMap, own, campaignId, userId));
}

export async function executeImport(
  backup: GrimoireBackup,
  newName: string,
): Promise<Campaign> {
  const user = getCurrentUser();
  if (!user) throw new Error("Not authenticated");
  const userId = user.id;

  const newCampaignId = crypto.randomUUID();
  const idMap = buildIdMap(backup);
  // A version 2 backup holds the five fixed coins; the database no longer has those columns (see legacyCoins).
  const fromV2 = backup.version === "2";
  idMap.set(backup.campaign.id as string, newCampaignId);

  // 1. Insert campaign
  const campaignInsert: Row = {
    // `game_system` and `allows_mixed_rulesets` ride along in this spread: the
    // restored campaign must keep both for its characters' editions to stay valid.
    ...backup.campaign,
    id: newCampaignId,
    user_id: userId,
    name: newName,
    is_archived: false,
    // The opening quest is named by id and the restored quests have new ones.
    opening_quest_id: r(backup.campaign.opening_quest_id as string | null | undefined, idMap),
    ical_token: crypto.randomUUID(),
    spotify_client_id: null,
    // These name rows of the old campaign, which the insert cannot take. Where the party is is set once the
    // places are restored; what was on the table's screen, and where each hero stood on a site, is not restored.
    current_location_id: null,
    presented_npc_id: null,
    presented_location_id: null,
    presented_document_id: null,
    presented_notice_board_id: null,
    presented_at: null,
    explore_party: null,
  };
  const [campaignRow] = await onlyExistingColumns("campaigns", [campaignInsert]);
  const { data: createdCampaign, error: campErr } = await fromDynamicTable("campaigns")
    .insert(campaignRow!)
    .select()
    .single();
  if (campErr) throw new Error(`Campaign insert failed: ${campErr.message}`);

  // A backup taken before the backstory opening had a table of its own (#1290).
  const predatesOpenings = backup.party_member_backstories === undefined;

  try {
    // 2. Party members. A backup taken before `class` and `subclass` left `party_members` still carries both keys, so they are
    // dropped here: the insert would be refused with columns the table no longer has. The same for the stored slot list of a backup
    // taken before slots were derived: its spent slots move to `spell_slots_used`; and the stored pools of one taken before they were derived:
    // what is spent of each moves to `resources_used`. What lasted on a character (`active_effects`, #911 wave 10) is not restored: it names the
    // characters of the old table that cast it, a restored character starts with nothing on it, and the database blanks the column anyway.
    // A rest the DM called (`rest_called`) was called at that table, not this one.
    await batchInsert(
      "party_members",
      backup.party_members.map(({ class: _class, subclass: _subclass, active_effects: _lasting, rest_called: _called, ...ownRow }) => upgradePartyMemberResources(upgradePartyMemberSpellSlots(fromV2 ? upgradePartyMemberCoins(ownRow) : ownRow))).map((own) => ({
        // A character's own edition rides along in this spread, including one
        // the restored campaign would not admit at its door: a table that
        // switched edition keeps its characters, flagged, and a restore puts
        // that state back. Dropping the edition (as this did) had the database
        // stamp the campaign's on a character whose classes and spells were
        // still the other's. The restorer owns the new campaign, and the
        // database lets a table's own DM place a roster character as it is.
        // `class` and `subclass` are left out: a character's classes are the
        // `character_classes` rows restored below, and a backup that names a class
        // without rows was refused at the door.
        ...own,
        id: r(own.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        current_location_id: r(own.current_location_id, idMap),
        owner_user_id: null,  // players re-link after import
        notes: rMention(own.notes, idMap),
        physical_description: rMention(own.physical_description, idMap),
        personality_traits: rMention(own.personality_traits, idMap),
        ideals: rMention(own.ideals, idMap),
        bonds: rMention(own.bonds, idMap),
        flaws: rMention(own.flaws, idMap),
        // In a backup from before #1290 this text was the backstory's opening as well, and the whole table could
        // read it: it is restored as the private opening below, never back into the public About.
        player_description: predatesOpenings ? null : rMention(own.player_description, idMap),
      })),
    );

    // The private openings, under the restored characters. A backup from before they had a table carries each
    // one in the character's own `player_description`, as the migration that split them found it (20261128232542).
    const openings = predatesOpenings
      ? backup.party_members
          .filter((pm) => typeof pm.player_description === "string" && pm.player_description.trim() !== "")
          .map((pm) => ({ party_member_id: pm.id, opening: pm.player_description }))
      : (backup.party_member_backstories ?? []);
    await batchInsert(
      "party_member_backstories",
      openings.map((row) => ({
        party_member_id: r(row.party_member_id, idMap),
        opening: rMention(row.opening, idMap),
      })),
    );

    // 3. Locations (topological: parents before children)
    const sortedLocations = sortByHierarchy(backup.locations, "parent_id");
    await batchInsert(
      "locations",
      sortedLocations.map((loc) => ({
        ...upgradedAudience(loc, (ids) => rArr(ids, idMap)),
        id: r(loc.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        parent_id: r(loc.parent_id, idMap),
        npc_owner_id: r(loc.npc_owner_id, idMap),
        name_culture_id: restoredNameCulture(loc.name_culture_id, idMap, true),
        map_pins: remapMapPins(loc.map_pins, idMap),
        map_recipe: importableRecipe(loc.map_recipe, (id) => remapOrNull(id, idMap)),
        description: rMention(loc.description, idMap),
      })),
    );
    const partyAt = idMap.get(backup.campaign.current_location_id as string);
    if (partyAt) {
      const { error } = await supabase.from("campaigns").update({ current_location_id: partyAt }).eq("id", newCampaignId);
      if (error) throw new Error(`Setting where the party is failed: ${error.message}`);
    }

    // 3b. The campaign's own traps and dungeon features, before the puzzles and placements that name them.
    await batchInsert(
      "traps",
      (backup.traps ?? []).map((trap) => ({
        ...trap,
        id: r(trap.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        description: remapJsonMentions(trap.description, idMap),
        notes: remapJsonMentions(trap.notes, idMap),
      })),
    );
    await batchInsert(
      "dungeon_features",
      (backup.dungeon_features ?? []).map((feature) => ({
        ...feature,
        id: r(feature.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        description: rMention(feature.description, idMap),
        notes: rMention(feature.notes, idMap),
      })),
    );

    // 4. Scriptorium books and their chapters, before the NPCs whose handout they may be
    const books = remapBooksForImport({
      documents: backup.scriptorium_documents ?? [],
      chapters: backup.scriptorium_chapters,
      idMap,
      mapContent: (content) => JSON.parse(rMention(JSON.stringify(content), idMap) as string) as JSONContent,
    });
    await batchInsert(
      "scriptorium_documents",
      books.documents.map((doc) => ({
        // Party-member ids, remapped like notes and NPCs; the restored campaign has its party, so the audience
        // carries over. A book from an older file moves its text `audience` to `drawn_for` (upgradedDocumentAudience).
        ...upgradedDocumentAudience(doc, (ids) => rArr(ids, idMap)),
        campaign_id: newCampaignId,
        user_id: userId,
      })),
    );
    await batchInsert("scriptorium_chapters", books.chapters);

    // 4b. NPCs (may reference locations and documents)
    await batchInsert(
      "npcs",
      backup.npcs.map((npc) => ({
        ...upgradedAudience(npc, (ids) => rArr(ids, idMap)),
        id: r(npc.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        location_id: r(npc.location_id, idMap),
        // A handout the backup carries is remapped to its copy; an
        // account-wide one keeps its id. linked_monster_id is a user-library
        // ref and is kept as-is.
        scriptorium_doc_id: r(npc.scriptorium_doc_id, idMap),
        appearance: rMention(npc.appearance, idMap),
        personality: rMention(npc.personality, idMap),
        backstory: rMention(npc.backstory, idMap),
        notes: rMention(npc.notes, idMap),
      })),
    );

    // 5. Factions
    await batchInsert(
      "factions",
      backup.factions.map((f) => ({
        ...upgradedAudience(f, (ids) => rArr(ids, idMap)),
        id: r(f.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        name_culture_id: restoredNameCulture(f.name_culture_id, idMap, true),
        description: rMention(f.description, idMap),
      })),
    );

    // 6. Quests (topological: parents before sub-quests)
    const sortedQuests = sortByHierarchy(backup.quests, "parent_quest_id");
    await batchInsert(
      "quests",
      sortedQuests.map((q) => {
        // A backup taken before #793 or #799 still carries columns the live
        // table no longer has, and a raw spread would fail the whole restore.
        // Shared with the world-bundle importer, which had the same job and a
        // shorter list — see `retiredQuestColumns`.
        const quest = stripRetiredQuestColumns(q);
        return {
          ...quest,
          id: r(q.id, idMap),
          campaign_id: newCampaignId,
          user_id: userId,
          parent_quest_id: r(q.parent_quest_id, idMap),
          giver_npc_id: r(q.giver_npc_id, idMap),
          location_id: r(q.location_id, idMap),
          // This backup format has never carried the beat graph (see the
          // on_beat_id/on_edge_id note on quest_consequences below), so a
          // spread-through entry_beat_id would point at a beat that was never
          // restored. Null and let the DB's own default-entry trigger pick it
          // once the quest's beats land.
          entry_beat_id: null,
        };
      }),
    );

    // 7. Quest objectives (needed before triggers)
    await batchInsert(
      "quest_objectives",
      backup.quest_objectives.map((obj) => ({
        ...obj,
        id: r(obj.id, idMap),
        quest_id: r(obj.quest_id, idMap),
      })),
    );

    // 8. Encounters
    await batchInsert(
      "encounters",
      backup.encounters.map((encRow) => fromV2 ? upgradeEncounterCoins(encRow) : encRow).map((enc) => ({
        ...enc,
        id: r(enc.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        location_id: r(enc.location_id, idMap),
        party_member_ids: rArr(enc.party_member_ids, idMap),
        trap_ids: rArr(enc.trap_ids, idMap),
        companion_ids: rArr(enc.companion_ids, idMap),
        // item_ids (text[]: own uuid or library text id),
        // library_trap_ids (slugs) and combatants are kept as-is: a library
        // id is global and must not be remapped.
        description: rMention(enc.description, idMap),
      })),
    );

    // 9. Session log, then notes: a session note points at its session, and so does a player's
    // answer to a plan (step 17), so the log goes in first.
    const restored = restoreSessions(backup, idMap, newCampaignId, userId, localDateString(new Date()));
    await batchInsert("campaign_sessions", restored.sessions);

    // 10a. Notes
    await batchInsert(
      "notes",
      restored.notes.map((n) => ({
        ...upgradedAudience(n, (ids) => rArr(ids, idMap)),
        id: r(n.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        linked_calendar_event_id: r(n.linked_calendar_event_id, idMap),
        content: rMention(n.content, idMap),
      })),
    );
    for (const recap of restored.recaps) {
      const { error } = await supabase
        .from("campaign_sessions")
        .update({ recap_note_id: r(recap.noteId, idMap) })
        .eq("id", recap.sessionId);
      if (error) throw new Error(`Setting a session's recap failed: ${error.message}`);
    }

    // 10. Calendar events
    await batchInsert(
      "calendar_events",
      backup.calendar_events.map((ev) => ({
        ...ev,
        id: r(ev.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        linked_quest_id: r(ev.linked_quest_id, idMap),
        linked_encounter_id: r(ev.linked_encounter_id, idMap),
        linked_location_id: r(ev.linked_location_id, idMap),
        linked_note_id: r(ev.linked_note_id, idMap),
        travel_party_member_ids: rArr(ev.travel_party_member_ids, idMap),
        description: rMention(ev.description, idMap),
      })),
    );

    // 11. Companions. A backup taken before 20260926155338 still carries the
    // `notes` / `party_notes` columns that migration dropped; the insert would
    // reject the whole batch over them, so they are left out.
    await batchInsert(
      "companions",
      backup.companions.map(({ notes: _notes, party_notes: _partyNotes, ...c }) => ({
        ...c,
        id: r(c.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        owner_party_member_id: r(c.owner_party_member_id, idMap),
        source_npc_id: r(c.source_npc_id, idMap),
      })),
    );

    // 12. Sounds. A backup taken before the deck (#1136) still carries the
    // `page_id` / `sort_order` columns that dropped; the insert would reject
    // the whole batch over them, so they are left out.
    await batchInsert(
      "sounds",
      backup.sounds.map(({ page_id: _pageId, sort_order: _sortOrder, ...s }) => ({
        ...s,
        id: r(s.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
      })),
    );

    // 13. Campaign rules (no id column — PK is campaign_id+rule_key)
    await batchInsert(
      "campaign_rules",
      backup.campaign_rules.map((cr) => ({
        ...upgradeRuleKey(cr),
        campaign_id: newCampaignId,
      })),
    );

    // Custom rules, before the tracker values that belong to them.
    await batchInsert(
      "rules",
      (backup.rules ?? []).map((rule) => ({
        ...rule,
        id: r(rule.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        content: rMention(rule.content, idMap),
      })),
    );

    // 14. Crafting recipes
    await batchInsert(
      "crafting_recipes",
      backup.crafting_recipes.map((rec) => ({
        ...upgradedAudience(rec, (ids) => rArr(ids, idMap)),
        id: r(rec.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        description: rMention(rec.description, idMap),
      })),
    );

    // 15. Roll / loot tables
    await batchInsert(
      "roll_tables",
      backup.roll_tables.map((rt) => ({
        ...rt,
        id: r(rt.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        entries: restoredRollEntries(rt.entries, idMap),
      })),
    );
    await batchInsert(
      "loot_tables",
      backup.loot_tables.map((ltRow) => fromV2 ? upgradeLootTableCoins(ltRow) : ltRow).map((lt) => ({
        ...lt,
        id: r(lt.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        // monster_ids kept as-is (user-library refs)
      })),
    );

    // 16. Puzzle rooms
    await batchInsert(
      "puzzle_rooms",
      backup.puzzle_rooms.map((pz) => ({
        ...upgradedAudience(pz, (ids) => rArr(ids, idMap)),
        id: r(pz.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        // library_dungeon_feature_id rides along from the spread: a slug is
        // global, so it is never remapped. An account-wide feature keeps its id.
        dungeon_feature_id: r(pz.dungeon_feature_id, idMap),
        description: rMention(pz.description, idMap),
        solution: rMention(pz.solution, idMap),
        success_outcome: rMention(pz.success_outcome, idMap),
        failure_consequence: rMention(pz.failure_consequence, idMap),
        notes: rMention(pz.notes, idMap),
      })),
    );

    // 17. Answers to the plans, and the rhythm (with the regular evenings an older file's plans cancelled)
    await batchInsert("session_availability", restored.availability);
    await batchInsert("session_cadences", restored.cadences);

    // 18. Discovered monsters
    await batchInsert(
      "discovered_monsters",
      backup.discovered_monsters.map(({ visible_to, ...dm }) => {
        // A backup exported before #1292 6a carries `visible_to`: translate it, real data rather than a legacy path.
        const audience = "audience" in dm ? audienceFromBackupRow(dm.audience, dm.audience_members) : audienceFromVisibleTo(visible_to as string[] | null | undefined);
        return {
        ...dm,
        id: r(dm.id, idMap),
        campaign_id: newCampaignId,
        audience: audience.audience,
        audience_members: rArr(audience.audience_members as string[], idMap),
        session_id: r(dm.session_id, idMap),
        // monster_id kept as-is (user-library ref)
        };
      }),
    );

    // 19. Party inventory (containers before items in containers)
    const sortedInventory = sortByHierarchy(backup.party_inventory, "container_id");
    await batchInsert(
      "party_inventory",
      sortedInventory.map((inv) => ({
        ...inv,
        id: r(inv.id, idMap),
        // A backup exported before #1102 carries is_ruined and no quality: translate it, real data rather than a legacy path.
        quality: inv.quality ?? (inv.is_ruined ? "ruined" : "standard"),
        is_ruined: undefined,
        campaign_id: newCampaignId,
        user_id: userId,
        carried_by: r(inv.carried_by, idMap),
        container_id: r(inv.container_id, idMap),
        // item_id kept as-is (user-library ref)
        notes: rMention(inv.notes, idMap),
      })),
    );

    // 20. Cross-links
    // A backup from before family trees keeps kin in the bond tables as `family` / `sibling`: those rows are
    // restored as kin links (see splitLegacyKin), and the rest of the bonds become world links below.
    const legacy = splitLegacyKin(backup.kin_links ?? [], backup.npc_relationships ?? [], backup.npc_pc_notes ?? []);
    // Family trees (#1083): after the NPCs and the party members both ends point at.
    await batchInsert(
      "kin_links",
      legacy.kin.map((link) => ({
        ...link,
        id: r(link.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        from_npc_id: r(link.from_npc_id, idMap),
        from_party_member_id: r(link.from_party_member_id, idMap),
        to_npc_id: r(link.to_npc_id, idMap),
        to_party_member_id: r(link.to_party_member_id, idMap),
      })),
    );
    // World links (#1084): after the NPCs, party members, factions and places they join. A backup from before the
    // World Web carries its ties in the old tables, which become links first (legacyTiesToLinks).
    await batchInsert(
      "world_links",
      await restoredWorldLinks(
        [
          ...(backup.world_links ?? []),
          ...legacyTiesToLinks({
            npc_relationships: legacy.bonds,
            npc_pc_notes: legacy.pcNotes,
            faction_relations: backup.faction_relations,
            faction_locations: backup.faction_locations,
            faction_items: backup.faction_items,
          }),
        ],
        idMap,
        newCampaignId,
        userId,
      ),
    );
    // NPC memories (#1019): after the NPCs, the party and the session log they
    // point at. The audience is remapped onto the restored party; the
    // database trigger drops any id that is not a member of the new campaign.
    await batchInsert(
      "npc_memories",
      (backup.npc_memories ?? []).map((memory) => ({
        ...upgradedAudience(memory, (ids) => rArr(ids, idMap)),
        id: r(memory.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        npc_id: r(memory.npc_id, idMap),
        session_id: r(memory.session_id, idMap),
        party_member_ids: rArr(memory.party_member_ids, idMap),
        // secret_id is a block id inside the copied entity text, which keeps it; only the entity is remapped.
        // An entity the backup does not carry (items are not exported) keeps its old id otherwise, and the
        // database refuses a secret from another campaign, aborting the restore: drop the whole reference.
        ...restoredSecretRef(memory, idMap),
      })),
    );
    await batchInsert(
      "npc_inventory",
      backup.npc_inventory.map((inv) => ({
        ...inv,
        id: r(inv.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        npc_id: r(inv.npc_id, idMap),
        // item_id kept as-is (user-library ref)
      })),
    );

    // 21. Faction junction tables
    await batchInsert(
      "faction_npcs",
      backup.faction_npcs.map((fn) => ({
        ...upgradedAudience(fn, (ids) => rArr(ids, idMap)),
        id: r(fn.id, idMap),
        user_id: userId,
        faction_id: r(fn.faction_id, idMap),
        npc_id: r(fn.npc_id, idMap),
      })),
    );
    await batchInsert(
      "faction_party_members",
      backup.faction_party_members.map((fpm) => ({
        ...upgradedAudience(fpm, (ids) => rArr(ids, idMap)),
        id: r(fpm.id, idMap),
        user_id: userId,
        faction_id: r(fpm.faction_id, idMap),
        party_member_id: r(fpm.party_member_id, idMap),
      })),
    );

    // 22. Quest child tables
    await batchInsert(
      "quest_refs",
      backup.quest_refs.map((qr) => ({
        ...qr,
        id: r(qr.id, idMap),
        quest_id: r(qr.quest_id, idMap),
        // ref_id: remap based on ref_type for campaign entities
        ref_id: ["npc", "location", "encounter"].includes(qr.ref_type as string)
          ? r(qr.ref_id, idMap)
          : (qr.ref_id as string),
      })),
    );
    // Clocks go in before the rules that watch or tick them. The table's insert
    // grant is column-limited (`filled` and `created_by` are not writable by a
    // client), so only the authored columns are sent: a restored clock starts
    // empty, and the database stamps its creator.
    await batchInsert(
      "quest_clocks",
      (backup.quest_clocks ?? []).map((clock) => ({
        id: r(clock.id, idMap),
        campaign_id: newCampaignId,
        quest_id: r(clock.quest_id, idMap),
        label: clock.label,
        segments: clock.segments,
        sort_order: clock.sort_order,
      })),
    );
    // `quest_consequences` carries no `user_id` of its own — RLS gates through
    // the quest it belongs to. Beat/edge-scoped rules never reach this array
    // (see the field comment on `GrimoireBackup.quest_consequences`).
    await batchInsert(
      "quest_consequences",
      backup.quest_consequences.map((qc) => ({
        ...qc,
        id: r(qc.id, idMap),
        quest_id: r(qc.quest_id, idMap),
        on_objective_id: r(qc.on_objective_id, idMap),
        on_location_id: r(qc.on_location_id, idMap),
        // #1011: a clock filling is a condition, and three new verbs name a
        // clock, a place or a faction. All four are FKs into rows restored above.
        on_clock_id: r(qc.on_clock_id, idMap),
        target_clock_id: r(qc.target_clock_id, idMap),
        target_location_id: r(qc.target_location_id, idMap),
        target_faction_id: r(qc.target_faction_id, idMap),
        target_objective_id: r(qc.target_objective_id, idMap),
        // Added by #831 and #836 after this block was written, and both carry
        // a foreign key — so leaving them unremapped does not dangle quietly,
        // it either violates the FK and fails the whole restore, or (when the
        // originals still exist) silently points the restored campaign's rule
        // at the *original* campaign's NPC or quest.
        //
        // `on_beat_id` and `on_edge_id` are the only uuid columns left off this
        // list, and deliberately: the export filters beat- and
        // edge-scoped rules out entirely, because this backup format has never
        // carried the beat graph and there would be nothing to point them at.
        target_npc_id: r(qc.target_npc_id, idMap),
        target_quest_id: r(qc.target_quest_id, idMap),
        // Scriptorium documents are restored at step 4, so the copy exists.
        target_document_id: r(qc.target_document_id, idMap),
        // Same reasoning as on_beat_id/on_edge_id above: entry_beat_id names a
        // beat of target_quest_id, and this backup format never carried the
        // beat graph, so there is nothing to remap it onto. Null means "the
        // target's own entry" — the honest fallback, not a lost bridge.
        entry_beat_id: null,
      })),
    );

    // 23. Class definitions, then character classes + spells. The definitions
    // come first so each character's pin can be remapped onto the restored copy;
    // a pin left on the old campaign's definition is refused by the database.
    // Timestamps are left to the database, as the world bundle does.
    const definitionScope = { campaign_id: newCampaignId, user_id: userId };
    await batchInsert(
      "custom_classes",
      backup.custom_classes.map((cc) => ({ ...cc, id: r(cc.id, idMap), ...definitionScope })),
      ["created_at", "updated_at"],
    );
    await batchInsert(
      "custom_subclasses",
      backup.custom_subclasses.map((cs) => ({ ...cs, id: r(cs.id, idMap), ...definitionScope })),
      ["created_at", "updated_at"],
    );
    // Their own levels in place of the ones arrival gave them, before their class rows: arrival levels and class rows together would
    // pass level 20 and the class rows would be refused.
    await restoreLevelGrants(
      levelGrantsOfFile({ members: backup.party_members, classRows: backup.character_classes, levelGrants: backup.level_grants }),
      idMap,
    );
    await batchInsert(
      "character_classes",
      backup.character_classes.map((cc) => ({
        ...cc,
        id: r(cc.id, idMap),
        party_member_id: r(cc.party_member_id, idMap),
        class_definition_id: cc.class_definition_kind === "custom"
          ? r(cc.class_definition_id, idMap)
          : cc.class_definition_id,
        subclass_definition_id: r(cc.subclass_definition_id, idMap),
      })),
    );
    // The trigger on party_members has given the characters their trait spells by now; `settleTraitSpells` leaves out the file's copies.
    await batchInsert(
      "character_spells",
      await settleTraitSpells(backup.character_spells.map((cs) => ({
        ...cs,
        id: r(cs.id, idMap),
        party_member_id: r(cs.party_member_id, idMap),
        source_class_id: r(cs.source_class_id, idMap),
        // spell_id kept as-is (user-library ref)
      }))),
    );

    // 24. Crafting recipe children
    await batchInsert(
      "crafting_recipe_ingredients",
      backup.crafting_recipe_ingredients.map((ing) => ({
        ...ing,
        id: r(ing.id, idMap),
        recipe_id: r(ing.recipe_id, idMap),
        // item_id kept as-is
      })),
    );
    await batchInsert(
      "crafting_recipe_modifiers",
      backup.crafting_recipe_modifiers.map((mod) => ({
        ...mod,
        id: r(mod.id, idMap),
        recipe_id: r(mod.recipe_id, idMap),
      })),
    );
    await batchInsert(
      "crafting_recipe_outputs",
      backup.crafting_recipe_outputs.map((out) => ({
        ...out,
        id: r(out.id, idMap),
        recipe_id: r(out.recipe_id, idMap),
        // item_id kept as-is
      })),
    );

    // 25. Tracker state, pinned forms, store items, chronicler images
    await batchInsert(
      "party_member_tracker_state",
      await restoredTrackerValues(backup, idMap, newCampaignId),
    );
    await batchInsert(
      "pinned_forms",
      backup.pinned_forms.map((pf) => ({
        ...pf,
        id: r(pf.id, idMap),
        campaign_id: newCampaignId,
        party_member_id: r(pf.party_member_id, idMap),
        // monster_id kept as-is (user-library ref)
      })),
    );
    await batchInsert(
      "store_items",
      backup.store_items.map((si) => ({
        ...si,
        id: r(si.id, idMap),
        user_id: userId,
        location_id: r(si.location_id, idMap),
        // item_id kept as-is
      })),
    );
    await batchInsert(
      "chronicler_images",
      backup.chronicler_images.map((ci) => ({
        ...ci,
        id: r(ci.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
      })),
    );

    // 25b. Notice boards and their pins (the quests, handouts and heroes a pin names are in), then what is placed
    // on the places and the roads between them.
    await batchInsert(
      "notice_boards",
      (backup.notice_boards ?? []).map((board) => ({
        ...board,
        id: r(board.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
      })),
    );
    await batchInsert(
      "notice_board_pins",
      (backup.notice_board_pins ?? []).map((pin) => ({
        ...pin,
        id: r(pin.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        board_id: r(pin.board_id, idMap),
        // A pin may only offer this campaign's rows, so one the backup did not carry is dropped from it.
        quest_id: remapOrNull(pin.quest_id, idMap),
        handout_id: remapOrNull(pin.handout_id, idMap),
        taken_by: remapOrNull(pin.taken_by, idMap),
        body: rMention(pin.body, idMap),
      })),
    );
    await restoreAtlasLinks(backup, idMap, newCampaignId, userId);

    // 26. Entity notes — entity_id holds UUIDs of campaign entities, remap them
    await batchInsert(
      "entity_notes",
      (backup.entity_notes ?? []).map((en) => ({
        ...en,
        id: r(en.id, idMap),
        campaign_id: newCampaignId,
        user_id: userId,
        entity_id: r(en.entity_id, idMap) ?? en.entity_id,
        content: rMention(en.content, idMap),
      })),
    );
  } catch (err) {
    // Attempt rollback — delete the partially-created campaign. Route through
    // the shared homebrew-aware path (#585): custom_classes/custom_subclasses/
    // class_features FKs are NO ACTION, so a bare `campaigns` delete throws if
    // this import had already created campaign-scoped homebrew. "delete" is
    // correct here — a rollback undoes the import's own work, it never
    // touches pre-existing user content.
    await disposeHomebrewAndDeleteCampaign(newCampaignId, "delete");
    throw err;
  }

  return createdCampaign as Campaign;
}

// ── Parse + preview ──────────────────────────────────────────────────────────

class RefusedBackupError extends Error {}

/**
 * A backup is only restored if it carries what the app writes today: each
 * character's own edition and a pinned definition on every class row. There is
 * no upgrade path for a file without them. Guessing an edition or a class would
 * put a character in the wrong rules, and the database would otherwise refuse
 * a row mid-restore, after the campaign row was already made.
 */
export function assertBackupCarriesCharacterEditions(backup: GrimoireBackup): void {
  const outdated = "This backup was made by an older version of Grimoire and cannot be restored. Restore it with the version that made it, or make a new backup.";
  const unedited = backup.party_members.filter((pm) => pm.ruleset !== "2014" && pm.ruleset !== "2024");
  if (unedited.length > 0) {
    throw new RefusedBackupError(`${outdated} (${unedited.length} character(s) do not record their edition.)`);
  }
  const unpinned = backup.character_classes.filter(
    (cc) => typeof cc.class_definition_id !== "string" || (cc.class_definition_kind !== "system" && cc.class_definition_kind !== "custom"),
  );
  if (unpinned.length > 0) {
    throw new RefusedBackupError(`${outdated} (${unpinned.length} character class(es) are not linked to a class definition.)`);
  }
  const classless = membersLosingTheirClass(backup.party_members, backup.character_classes);
  if (classless.length > 0) {
    throw new RefusedBackupError(`${outdated} (${classless.join(", ")} name a class but have no class rows to restore it from.)`);
  }
  if (!Array.isArray(backup.custom_classes) || !Array.isArray(backup.custom_subclasses)) {
    throw new RefusedBackupError(`${outdated} (It does not carry the class definitions its characters play.)`);
  }
  const classIds = new Set(backup.custom_classes.map((c) => c.id));
  const subclassIds = new Set(backup.custom_subclasses.map((c) => c.id));
  const dangling = backup.character_classes.filter(
    (cc) =>
      (cc.class_definition_kind === "custom" && !classIds.has(cc.class_definition_id)) ||
      (cc.subclass_definition_id != null && !subclassIds.has(cc.subclass_definition_id)),
  );
  if (dangling.length > 0) {
    throw new RefusedBackupError(
      `This backup is incomplete: ${dangling.length} character class(es) point at a class or subclass the file does not carry. Make a new backup from the campaign it came from.`,
    );
  }
  // A campaign plays a game system (#934). A file from before that names an
  // edition instead, which `upgradeLegacyGameSystem` has already translated;
  // one that names neither cannot be placed in any system.
  if (!isGameSystemKey(backup.campaign.game_system)) {
    throw new RefusedBackupError(`${outdated} (The campaign does not record its game system.)`);
  }
}

export function parseBackupFile(file: File): Promise<GrimoireBackup> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const json = JSON.parse(e.target!.result as string) as GrimoireBackup;
        if (json && typeof json.campaign === "object" && json.campaign !== null) json.campaign = upgradeLegacyAiLevel(upgradeLegacyGameSystem(json.campaign));
        if (json.file_type !== "backup") {
          reject(new Error("Invalid file type. This appears to be a world bundle (.grimoire), not a campaign backup."));
          return;
        }
        if (json.version !== "2" && json.version !== BACKUP_FORMAT_VERSION) {
          reject(new Error(`This backup is format version ${json.version}, and Grimoire only restores versions 2 and ${BACKUP_FORMAT_VERSION}. Restore it with the version of Grimoire that made it, or make a new backup.`));
          return;
        }
        if (!Array.isArray(json.quest_consequences)) {
          reject(new Error("Malformed backup: a version 2 or 3 file must carry quest_consequences."));
          return;
        }
        assertBackupCarriesCharacterEditions(json);
        resolve(upgradeFoldedItems(json).then(upgradeLegacyInfusions));
      } catch (err) {
        if (err instanceof RefusedBackupError) {
          reject(err);
          return;
        }
        reject(new Error("Could not parse backup file. Make sure you selected a valid .grimoire-backup file."));
      }
    };
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsText(file);
  });
}

export function getBackupPreview(backup: GrimoireBackup): BackupPreview {
  return {
    campaignName: backup.campaign.name as string,
    exportedAt: backup.exported_at,
    entityCounts: backup._meta.entity_counts,
  };
}

// ── Composables ──────────────────────────────────────────────────────────────

export function useExportCampaign() {
  return useMutation({
    mutationFn: async (campaignId: string) => {
      const backup = await buildExport(campaignId);
      downloadBackup(backup);
    },
  });
}

export function useImportCampaign() {
  const queryClient = useQueryClient();
  const backup = ref<GrimoireBackup | null>(null);
  const parseError = ref<string | null>(null);

  function reset() {
    backup.value = null;
    parseError.value = null;
  }

  async function parseFile(file: File) {
    parseError.value = null;
    try {
      backup.value = await parseBackupFile(file);
    } catch (err) {
      parseError.value = err instanceof Error ? err.message : "Unknown error";
      backup.value = null;
    }
  }

  const { mutateAsync, isPending } = useMutation({
    mutationFn: ({ newName }: { newName: string }) => {
      if (!backup.value) throw new Error("No backup loaded");
      return executeImport(backup.value, newName);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    },
  });

  return {
    backup,
    parseError,
    preview: () => backup.value ? getBackupPreview(backup.value) : null,
    parseFile,
    executeImport: (newName: string) => mutateAsync({ newName }),
    isPending,
    reset,
  };
}

/** The three secret columns of a memory, all kept (entity remapped) or all null when its entity was not restored. */
function restoredSecretRef(
  memory: { secret_entity_type?: unknown; secret_entity_id?: unknown; secret_id?: unknown },
  idMap: IdMap,
): { secret_entity_type: unknown; secret_entity_id: string | null; secret_id: unknown } {
  const entityId = remapOrNull(memory.secret_entity_id, idMap);
  if (entityId === null) return { secret_entity_type: null, secret_entity_id: null, secret_id: null };
  return { secret_entity_type: memory.secret_entity_type, secret_entity_id: entityId, secret_id: memory.secret_id };
}
