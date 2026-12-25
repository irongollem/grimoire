import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import {
  SYNC_TABLES,
  SIGNAL_KEYS,
  SIGNAL_SOURCE_ENTRIES,
  QUEST_RUNTIME_SYNC_KEYS,
  BEATS_KEY,
  QUEST_RUNTIME_QUERY_KEYS,
  LISTENER_ONLY_SIGNALS,
  NOTICE_BOARDS_KEY,
  PLAYER_NOTICE_BOARDS_KEY,
  CAMPAIGN_SECRETS_KEY,
  PLAYER_FACTIONS_KEY,
  PLAYER_NOTES_KEY,
  PLAYER_RECAP_IDS_KEY,
  PLAYER_NPCS_KEY,
  PLAYER_KIN_KEY,
  LEVEL_MILESTONES_KEY,
  LEVEL_GRANTS_KEY,
  CONNECTIONS_KEY,
  THREADS_KEY,
  REVEALS_KEY,
  NEWCOMER_GAPS_KEY,
  NEWCOMER_GAP_SIGNALS,
} from "@/lib/campaignLiveSync/registry";

/**
 * Live sync is two lists in two places: the signals the database rings (over
 * Broadcast, one message per campaign per signal) and the query keys each one
 * refreshes (here). A table added to one of them is silent, not broken-looking,
 * in the other: a ring the client cannot map is ignored.
 *
 * supabase/tests/live_sync_registry.test.sql checks the database half against
 * the replayed schema. This file holds that test's lists equal to the client
 * registry, so neither side can grow alone. Same arrangement as
 * `bucketRegistryMirror.test.ts`.
 */
const REGISTRY_TEST = resolve(process.cwd(), "supabase/tests/live_sync_registry.test.sql");

function pgTapList(table: "live_sync_subscribed" | "live_sync_doorbell" | "live_sync_named_signal" | "live_sync_own_channel"): string[] {
  const sql = readFileSync(REGISTRY_TEST, "utf8");
  const block = new RegExp(`insert into ${table} \\([a-z_, ]+\\) values([\\s\\S]*?);`).exec(sql);
  if (!block) throw new Error(`could not find the ${table} list in live_sync_registry.test.sql`);
  // The first quoted value of each tuple is the name; a named signal's second
  // is its source table.
  return [...block[1].matchAll(/\('([a-z_]+)'/g)].map((m) => m[1]).sort();
}

describe("live sync registries", () => {
  it("checks every SYNC_TABLES table against the database", () => {
    // party_inventory is not in SYNC_TABLES (its root is not its name) but it
    // is in the database's first list and must ring too.
    const subscribed = [...new Set([...SYNC_TABLES.map(([table]) => table), "party_inventory"])].sort();
    expect(pgTapList("live_sync_subscribed")).toEqual(subscribed);
  });

  it("maps every table that can ring the doorbell, and nothing else", () => {
    const canRing = [...new Set([
      ...pgTapList("live_sync_subscribed"),
      ...pgTapList("live_sync_doorbell"),
      ...pgTapList("live_sync_named_signal"),
      ...pgTapList("live_sync_own_channel"),
    ])].sort();
    // Signals the client hears that the database test's lists do not name:
    // soundboard_broadcast and campaigns are heard by listeners, and the
    // encounter runner's table maps to the session log.
    const heard = new Set([...canRing, "encounter_state"]);
    expect([...SIGNAL_KEYS.keys()].filter((signal) => !heard.has(signal))).toEqual([]);
    expect(canRing.filter((signal) => !SIGNAL_KEYS.has(signal) && !LISTENER_ONLY_SIGNALS.has(signal))).toEqual([]);
  });

  it("maps every signal the database can ring to at least one query key or a listener", () => {
    const rung = [
      "calendar_events", "campaign_enabled_sources", "campaign_invites", "campaign_members", "campaign_messages",
      "campaign_rules", "campaign_sessions", "campaign_tile_packs", "character_content_reviews", "character_memorials",
      "class_features", "companions", "crafting_recipes", "custom_classes", "custom_subclasses",
      "deities", "discovered_monsters", "dm_note_touches", "downtime_deck_backs", "downtime_draws", "downtime_grants",
      "downtime_outcomes", "dungeon_features", "dungeon_maps", "encounter_state", "encounters", "entity_mentions",
      "entity_notes", "factions", "factions_player", "item_entries", "items", "kin_links",
      "locations", "locations_player", "loot_placements", "loot_tables", "memorial_mourners",
      "minis", "monsters", "notes", "notes_player", "npc_favors", "npc_inventory", "npc_memories",
      "npc_sets", "npcs", "npcs_player", "pantheons", "party_inventory", "party_member_memories", "party_member_tracker_state",
      "party_members", "party_milestones", "pinned_forms", "player_favourites", "player_journal_entries",
      "player_npc_ratings", "puzzle_rooms", "quest_beat_attachments", "quest_beat_edge_gates", "quest_beat_edges",
      "quest_beat_transitions", "quest_beats_player", "quest_clocks", "quest_consequence_events", "quest_runtime_state",
      "quest_threads", "quests", "quests_player", "reveals", "roll_tables", "rules", "session_availability",
      "soundboard_broadcast", "soundboard_pad_takes", "soundboard_pads", "soundboard_pages", "soundboard_playlists", "sounds", "species", "spells", "traps",
      "campaigns",
    ];
    const silent = rung.filter(
      (signal) => !(SIGNAL_KEYS.get(signal)?.length) && !LISTENER_ONLY_SIGNALS.has(signal),
    );
    expect(silent).toEqual([]);
  });

  // Bug: a drop, a split or a claim on another device never reaching the Hearth's open-loot read.
  it("refreshes the open loot when a chat message rings", () => {
    expect(SIGNAL_KEYS.get("campaign_messages")).toContain("open-loot");
  });

  it("a player's slow ground follows what the party sees, the zones, and the map they lie on (#1480)", () => {
    for (const signal of ["map_memory", "location_map_regions", "locations", "locations_player"]) {
      expect(SIGNAL_KEYS.get(signal), signal).toContain("player-slow-ground");
    }
  });

  it("refreshes the DM's and the players' notes from either notes signal", () => {
    for (const signal of ["notes", "notes_player"]) {
      expect(SIGNAL_KEYS.get(signal), signal).toEqual(expect.arrayContaining(["notes", PLAYER_NOTES_KEY]));
    }
  });

  it("refreshes an open character sheet when another client changes it", () => {
    // #1026: a DM's level, subclass or terrain edit, or the spells a subclass
    // regrants server-side, must reach the player's sheet, and the reverse.
    expect(SIGNAL_KEYS.get("character_classes")).toContain("character_classes");
    expect(SIGNAL_KEYS.get("character_spells")).toEqual(
      expect.arrayContaining(["characterSpells", "characterSpellsDetails"]),
    );
    // A deleted or departed character leaves every member's party lists.
    expect(SIGNAL_KEYS.get("party_members")).toEqual(["party", "my-characters", "offered-characters", CONNECTIONS_KEY]);
  });

  // Bug: a DM's grant never reached the player's open sheet, which showed no level to spend until a reload.
  it("refreshes the party, the player's characters and the grant history when a level is granted or taken back", () => {
    expect(SIGNAL_KEYS.get("level_grants")).toEqual(["party", "my-characters", LEVEL_GRANTS_KEY]);
  });

  // Bug: a tracker moved by another client changed the character's effects (`rule_effects`, read with the party) but the open sheet kept rolling the old level until a reload.
  it("re-reads the characters when a tracker value or a custom rule changes", () => {
    expect(SIGNAL_KEYS.get("party_member_tracker_state")).toEqual(expect.arrayContaining(["tracker_state", "party", "my-characters"]));
    expect(SIGNAL_KEYS.get("rules")).toEqual(expect.arrayContaining(["rules", "party", "my-characters"]));
  });

  // Fails too if a fight's map stays on a player's phone after the DM ends the session: ending writes
  // campaign_sessions only, and the map's readability follows it (private.place_is_live), hence "locations".
  it("tells players to re-read the running session and the session labels", () => {
    expect([...(SIGNAL_KEYS.get("campaign_sessions") ?? [])].sort()).toEqual(["locations", "player-recap-note-ids", "player-session-state", "player-sessions"]);
    expect(SIGNAL_KEYS.has("campaign_session_state")).toBe(false);
  });

  it("refreshes every quest runtime view from any of the runtime tables", () => {
    // One transition writes all three tables and the run context joins them, so
    // any one ringing must reach every view: the job four 5s polls did before.
    // Plus the player's beat projection: a reveal is a visit, not a beat edit.
    const expected = [...QUEST_RUNTIME_SYNC_KEYS].sort();
    expect(expected).toEqual([...QUEST_RUNTIME_QUERY_KEYS, THREADS_KEY, BEATS_KEY].sort());
    for (const table of ["quest_runtime_state", "quest_threads"]) {
      expect([...(SIGNAL_KEYS.get(table) ?? [])].sort(), table).toEqual(expected);
    }
    // A step is also a learned moment filed under a session (#985), so the
    // transition log refreshes that list as well.
    expect([...(SIGNAL_KEYS.get("quest_beat_transitions") ?? [])].sort()).toEqual([...expected, "session-learned"].sort());
  });

  it("refreshes the player-visible item projection for the two tables that widen it", () => {
    // A store row and an inventory row both carry only an item_id; the name comes
    // from get_player_visible_items. Refresh one without the other and the panel
    // lists "Unknown item" — the bug that started this (#811).
    expect(SIGNAL_KEYS.get("store_items")).toEqual(["store-items", "items", CONNECTIONS_KEY]);
    expect(SIGNAL_KEYS.get("party_inventory")).toEqual(["party-inventory", "items", CONNECTIONS_KEY]);
  });

  it("tells players to re-read the projections that replaced their notes and factions reads", () => {
    // Players cannot select either table (secret blocks, #932); the ring is
    // the only thing that reaches them.
    expect(SIGNAL_KEYS.get("notes_player")).toContain(PLAYER_NOTES_KEY);
    expect(SIGNAL_KEYS.get("factions_player")).toContain(PLAYER_FACTIONS_KEY);
  });

  it("refreshes the DM's and the players' notice boards from either table, and from a placement", () => {
    // #1064: a pin the DM moves, or one a player tears down, reaches every open
    // board, and rings the unread set a board dot reads; a placement hangs a board at a place the player's panel reads.
    for (const signal of ["notice_boards", "notice_board_pins"]) {
      expect([...(SIGNAL_KEYS.get(signal) ?? [])].sort(), signal).toEqual([NOTICE_BOARDS_KEY, PLAYER_NOTICE_BOARDS_KEY, REVEALS_KEY].sort());
    }
    expect(SIGNAL_KEYS.get("location_placements")).toContain(PLAYER_NOTICE_BOARDS_KEY);
  });

  it("defines every signal once", () => {
    // A Map keeps the later of two entries for a signal without a word, which
    // is how an explicit entry once shadowed the one spread from SYNC_TABLES.
    const names = SIGNAL_SOURCE_ENTRIES.map(([signal]) => signal);
    const duplicates = names.filter((name, index) => names.indexOf(name) !== index);
    expect(duplicates).toEqual([]);
    expect(SIGNAL_KEYS.size).toBe(names.length);
  });

  it("refreshes the DM root and the player projection root from every projection signal", () => {
    // A co-DM's or a second device's edit rings `<table>_player`; this tab must
    // refresh its own `npcs` root as well as the players' projection.
    expect(SIGNAL_KEYS.get("npcs_player")).toEqual(["npcs", PLAYER_NPCS_KEY, PLAYER_KIN_KEY, REVEALS_KEY]);
    expect(SIGNAL_KEYS.get("npcs")).toEqual(["npcs", PLAYER_NPCS_KEY, PLAYER_KIN_KEY, CONNECTIONS_KEY, NEWCOMER_GAPS_KEY]);
    expect(SIGNAL_KEYS.get("factions")).toEqual(["factions", PLAYER_FACTIONS_KEY, CAMPAIGN_SECRETS_KEY, CONNECTIONS_KEY, NEWCOMER_GAPS_KEY]);
    expect(SIGNAL_KEYS.get("notes")).toEqual(["notes", PLAYER_NOTES_KEY, PLAYER_RECAP_IDS_KEY, CAMPAIGN_SECRETS_KEY, NEWCOMER_GAPS_KEY]);
    // Bug caught (#1292 4d): a discovery shared or withdrawn leaving the Bestiary's dot stale.
    expect(SIGNAL_KEYS.get("discovered_monsters")).toEqual(["discovered-monsters", REVEALS_KEY, NEWCOMER_GAPS_KEY]);
    for (const signal of ["locations", "items", "puzzle_rooms"]) {
      expect(SIGNAL_KEYS.get(signal)).toContain(CAMPAIGN_SECRETS_KEY);
    }
    // An item or a deity is a node of the web (#1084): a rename reaches every sheet that names it.
    expect(SIGNAL_KEYS.get("items")).toEqual(["items", CAMPAIGN_SECRETS_KEY, "craftable-output-items", CONNECTIONS_KEY]);
    expect(SIGNAL_KEYS.get("deities")).toEqual(["deities", CONNECTIONS_KEY, NEWCOMER_GAPS_KEY]);
    // Bug caught (#1292 4e): an unshared truth, lore entry or told passage, or a faction left, keeping a dot in the Journal until a reload.
    for (const signal of ["canon_entries", "canon_lore_passages", "world_links", "faction_party_members"]) {
      expect(SIGNAL_KEYS.get(signal), signal).toContain(REVEALS_KEY);
    }
  });

  // Bug caught (#1292 6e): a share, unshare or delete on a table `get_newcomer_gaps` reads leaving the DM's
  // "does not know" notice stale until a reload.
  it("refreshes the newcomer gaps from every table the function reads", () => {
    expect(NEWCOMER_GAP_SIGNALS).toHaveLength(17);
    for (const signal of NEWCOMER_GAP_SIGNALS) {
      expect(SIGNAL_KEYS.get(signal), signal).toContain(NEWCOMER_GAPS_KEY);
    }
  });

  it("refreshes the projection roots for the projection signals", () => {
    // Players' places, quests, beats and objectives live under the same roots
    // as the DM's reads, so the one root serves both. Places also refresh the
    // People projection: sharing a place can share its linked NPCs.
    expect(SIGNAL_KEYS.get("locations_player")).toEqual([
      "locations", PLAYER_NPCS_KEY, PLAYER_KIN_KEY, REVEALS_KEY,
      // Reads a player's Atlas filters by the places they know (#1460): a reveal changes each of them.
      "location-roads", "connections", PLAYER_NOTICE_BOARDS_KEY, "player-visible-site-state", "player-slow-ground", "store-items",
    ]);
    // A level milestone shows each quest and objective it waits on as done or not (#1021 row 27).
    expect(SIGNAL_KEYS.get("quests_player")).toEqual(["quests", LEVEL_MILESTONES_KEY, REVEALS_KEY]);
    expect(SIGNAL_KEYS.get("quest_beats_player")).toEqual([BEATS_KEY, REVEALS_KEY, NEWCOMER_GAPS_KEY]);
    expect(SIGNAL_KEYS.get("quest_objectives_player")).toEqual(["quest_objectives", LEVEL_MILESTONES_KEY]);
  });

  // Fails if unsharing a person, place or handout leaves its dot lit: the unread set (get_my_unread) is read under the
  // reveals root, and an unshare writes no reveal row. Each projection signal rings on that update (puzzles have no
  // projection signal, so their own carries it); a deletion cascades to the reveals row, whose own ring covers it.
  it("refreshes the player's unread set when a person, place, handout, note, puzzle or quest beat stops being shared", () => {
    for (const signal of ["reveals", "npcs_player", "locations_player", "scriptorium_documents", "notes_player", "puzzle_rooms", "quests_player", "quest_beats_player"]) {
      expect(SIGNAL_KEYS.get(signal), signal).toContain(REVEALS_KEY);
    }
  });

  // Fails if the unread query rides a base table signal that its projection signal already covers: every DM autosave
  // would then make every player tab refetch get_my_unread a second time, though no share changed.
  it("does not refetch the unread set on every edit of a person, place, note or quest", () => {
    for (const signal of ["npcs", "locations", "notes", "quests"]) {
      expect(SIGNAL_KEYS.get(signal), signal).not.toContain(REVEALS_KEY);
    }
  });
});
