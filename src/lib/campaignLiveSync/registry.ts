/**
 * The live-sync registry: which tables the campaign channel carries and which
 * query roots each one refreshes. It lives in `lib/` rather than next to
 * `useCampaignLiveSync` because two other things need to read it without a
 * composable: query persistence (#999 — a root the channel keeps current is
 * painted from disk and then revalidated) and the registry test.
 *
 * The root-key constants below used to be exported by the composables that own
 * those queries; they moved here so this file depends on nothing in
 * `composables/` (`lib-no-composables`). Those composables import them back.
 */
import { QUEST_BOARD_KEY } from "@/lib/quests/boardKey";
import { SESSION_LEARNED_KEY } from "@/lib/sessions/learned";

/** Root of every NPC memory query (#1019); the table rings the `npc_memories` signal. */
export const NPC_MEMORIES_KEY = "npc-memories";
/** Root of every query of who knows a party member's name (#1419): the DM's marks in the AI table's prep; the table rings `character_acquaintances`. */
export const CHARACTER_ACQUAINTANCES_KEY = "character-acquaintances";
/** Root of every level milestone query (#1021 row 27): the milestones and their items ring the same key. */
export const LEVEL_MILESTONES_KEY = "level-milestones";
/** Root of every level grant query (#1298): the DM's recent grants; the table rings the `level_grants` signal through its character. */
export const LEVEL_GRANTS_KEY = "level-grants";
/** Root of every party-member memory query (#1021 row 26); the table rings the `party_member_memories` signal. */
export const PARTY_MEMBER_MEMORIES_KEY = "party-member-memories";
/** Root of every hand-over query (#1059); the table rings the `character_caretakers` signal. */
export const CHARACTER_CARETAKERS_KEY = "character-caretakers";
/** Root of the owner's "while you were away" lines (#1059): the hand-over and chat rings refresh it. */
export const WHILE_AWAY_KEY = "while-away";
/** Root of the Hearth's open-loot read (#1437 t7): the table's drops, splits and offers still waiting on this player. A chat message rings it. */
export const OPEN_LOOT_KEY = "open-loot";
/** Every [secret] block in the campaign, for the NPC memory picker (#1053); any entity that can hold one rings it. */
export const CAMPAIGN_SECRETS_KEY = "campaign-secrets";
/** Root of the kin link queries (#1083), and of the players' kin projection that the same ring refreshes. */
export const KIN_LINKS_KEY = "kin_links";
/** Every connections read (#1084): a sheet's Connections block, the world web and the players' projection. */
export const CONNECTIONS_KEY = "connections";
/** The campaign's canon (#1226): the premise, the truths and the rest of `canon_entries`. */
export const CANON_KEY = "canon";
/** The record of what is true in the story (#1021): facts and what each is about. */
export const STORY_RECORD_KEY = "storyRecord";
/** The roads between a campaign's places (`useLocationRoads`). */
export const LOCATION_ROADS_KEY = "location-roads";
/** A campaign's own terrains and ways of travelling (`useTravel`, #1222 decision 9). */
export const TRAVEL_KEY = "travel";
export const PLAYER_KIN_KEY = "player-kin";
/** The Open Book (#1085): the owner's settings, its releases and the per-entry choices. */
export const OPEN_BOOK_KEY = "open-book";
export const OPEN_BOOK_RELEASES_KEY = "open-book-releases";
export const OPEN_BOOK_ENTRIES_KEY = "open-book-entries";
/** The songs page (/songs): tracks of playlists shared with players, refreshed by the playlist, track and sound rings. */
export const PLAYER_SONGS_KEY = "player-songs";
export const BEATS_KEY = "quest_beats";
/** What a character does not know that the rest of the party does (#1292 6e); computed on demand by `get_newcomer_gaps`. */
export const NEWCOMER_GAPS_KEY = "newcomer-gaps";

/**
 * The signals of the 17 tables `get_newcomer_gaps` reads (#1292 6e): a share, an unshare or a delete on any of
 * them changes what a character is missing, so each also refreshes `NEWCOMER_GAPS_KEY`. Beats ring only through
 * their players' projection (see `QUEST_RUNTIME_SYNC_KEYS`). Appended in `buildSignalKeys` (below) rather than at each
 * entry, so the list of what the function reads stays in one place.
 */
export const NEWCOMER_GAP_SIGNALS = [
  "canon_entries", "canon_lore_passages", "crafting_recipes", "deities", "discovered_monsters", "faction_npcs",
  "faction_party_members", "factions", "locations", "notes", "npc_memories", "npcs", "pantheons", "puzzle_rooms",
  "quest_beats_player", "scriptorium_documents", "world_links",
] as const;
export const THREADS_KEY = "quest_threads";
/** A quest's progress clocks (#1011). */
export const CLOCKS_KEY = "quest_clocks";
export const OBJECTIVES_KEY = "quest_objectives";
export const PLAYER_NPCS_KEY = "player-npcs";
/** The root of every read of the reveals log (people, places and handouts shown to a character). */
export const REVEALS_KEY = "reveals";
export const PLAYER_NOTES_KEY = "player-notes";
/** Which of those notes are a session's recap (`get_player_recap_note_ids`). */
export const PLAYER_RECAP_IDS_KEY = "player-recap-note-ids";
/** The notes still to sort into canon (#1226): the Notes page's one-time list. */
export const NOTE_SORTING_KEY = "note-sorting";
export const PLAYER_FACTIONS_KEY = "player-factions";
export const PLAYER_HANDOUTS_KEY = "player-handouts";
/** The DM's notice boards and their pins (#1064). */
export const NOTICE_BOARDS_KEY = "notice-boards";
/** The players' projection of the revealed boards (get_player_notice_boards). */
export const PLAYER_NOTICE_BOARDS_KEY = "player-notice-boards";
export const BACKLINKS_KEY = "backlinks";
/** Table questions (#1212): every read of a question and its answers, the DM's and the players'. */
export const TABLE_QUESTIONS_KEY = "table-questions";
export const RUNTIME_KEY = "quest_runtime_state";
export const RUNTIME_CONTEXT_KEY = "quest_runtime_context";
export const TRANSITIONS_KEY = "quest_beat_transitions";

/** Every cache a runtime move invalidates. The quest board is one of them: it
 *  summarises every cursor, so a move made on another device (the doorbell)
 *  must refresh it too. */
export const QUEST_RUNTIME_QUERY_KEYS = [RUNTIME_KEY, RUNTIME_CONTEXT_KEY, TRANSITIONS_KEY, QUEST_BOARD_KEY] as const;

// The tables whose own name is the signal, with the query root each refreshes.
// The doorbell is the only route: a change to one of these rings its campaign
// over Broadcast on insert, update and delete, and the client refetches the
// root (never applies a row). The key is also the recovery root.
// Exported for `campaignSyncTables.test.ts`, which holds this list equal to
// supabase/tests/live_sync_registry.test.sql, where the database proves each
// table rings.
export const SYNC_TABLES = [
  ["notes",                   "notes"],
  ["dm_note_touches",         "dm-note-touches"],
  ["quests",                  "quests"],
  ["locations",               "locations"],
  ["factions",                "factions"],
  ["npcs",                    "npcs"],
  ["companions",              "companions"],
  ["discovered_monsters",     "discovered-monsters"],
  ["pantheons",               "pantheons"],
  ["deities",                 "deities"],
  ["puzzle_rooms",            "puzzle_rooms"],
  ["calendar_events",         "calendar-events"],
  ["player_journal_entries",  "player_journal"],
  ["session_availability",    "session_availability"],
  // The table's rhythm and a player's "I can't make it" on a regular evening (#1213).
  ["session_cadences",        "session_cadences"],
  ["session_absences",        "session_absences"],
  ["items",                   "items"],
  ["loot_placements",         "loot_placements"],
  // A milestone the DM awards (or an award_milestone rule fires) reaches the
  // party screen as it happens; the table is member-readable (#850).
  ["party_milestones",        "party_milestones"],
  // Hall of the Fallen (#982): a fall, a restore or a lit candle reaches every
  // member's wall and party list as it happens.
  ["character_memorials",     "memorials"],
  ["memorial_mourners",       "memorials"],
  // Chat carries the authoritative claim/removal state for dispatched loot, but
  // it is also the busiest table here — the system reducer filters down to the
  // loot message types before touching any quest cache.
  ["campaign_messages",       "loot_placements"],
  ["npc_inventory",           "npc-inventory"],
  // Membership add/remove + display-name changes — so a player renaming
  // themselves (or being added/removed) propagates to every member's party and
  // chat views. (Ejecting a just-removed player needs the deleted row's user_id,
  // which realtime DELETE only carries under full replica identity — tracked
  // separately.)
  ["campaign_members",        "campaign-members"],
  // What a seated character has that its table has not approved (#943). The DM's
  // queue and the player's "waiting" notice both read it, and each changes it
  // for the other: an approval clears the player's flag, a changed choice
  // clears the DM's.
  ["character_content_reviews", "character-content-reviews"],
  // Optional rule toggles (turn-timer, random-initiative, ...) — so a DM flipping
  // a rule shows up for already-mounted players without waiting out staleTime.
  ["campaign_rules",          "campaign_rules"],
  // The Interlude — all four downtime tables share the "downtime" key root, so
  // one invalidate string refreshes every downtime query (deduped for reconcile).
  ["downtime_grants",         "downtime"],
  ["downtime_draws",          "downtime"],
  ["downtime_outcomes",       "downtime"],
  ["downtime_deck_backs",     "downtime"],
  // Simulacrum minis gallery — so other members see a mini land (or sculpt
  // progress) without waiting out the query's staleTime.
  ["minis",                   "minis"],
  // Player writing appended to a document item (a ledger, a contract) — the
  // object is a passed-around prop at the table, so an entry must reach
  // everyone, not just refetch for whoever wrote it.
  ["item_entries",            "item-entries"],
  // The notice board (#1064): a pin the DM puts up, or a player tears down, must
  // reach every open board. Both tables refresh both roots (see the overrides).
  ["notice_boards",           NOTICE_BOARDS_KEY],
  ["notice_board_pins",       NOTICE_BOARDS_KEY],
] as const;

/** One transition writes a cursor, a log row and sometimes a thread, and the
 *  run context joins all three — so any of them refreshes every runtime view.
 *  `BEATS_KEY` is there for the players: a beat is revealed by a visit in the
 *  transition log, not by an edit to the beat row, so no `quest_beats_player`
 *  signal rings when the DM advances; the player's "Story so far" would stay
 *  stale. (Objectives need no entry: achieving one updates its own row, which
 *  rings `quest_objectives_player`.) */
export const QUEST_RUNTIME_SYNC_KEYS = [...QUEST_RUNTIME_QUERY_KEYS, THREADS_KEY, BEATS_KEY] as const;

/** Signals no query reads. `soundboard_broadcast` is heard by the player's audio
 *  stream through `onCampaignRing`, and `campaigns` re-reads the campaign row
 *  into the store (`useCampaignLiveSync`). They are known signals that
 *  deliberately map to no query key. */
export const LISTENER_ONLY_SIGNALS: ReadonlySet<string> = new Set(["soundboard_broadcast", "campaigns"]);

/**
 * The tables whose own name is the signal, keyed to their query roots, with
 * the three whose table ring also reaches the players' projection (a delete is
 * not covered by the `_player` signal, which rings on insert and update). An
 * override REPLACES the plain `[root]` entry by construction, so a signal is
 * never defined twice.
 */
const SYNC_TABLE_OVERRIDES: Readonly<Record<string, readonly string[]>> = {
  // The table's own name still rings on a delete, which the `_player` signal
  // does not cover, so it refreshes the players' projection as well.
  notes: ["notes", PLAYER_NOTES_KEY, PLAYER_RECAP_IDS_KEY, CAMPAIGN_SECRETS_KEY],
  // A discovery reaching or leaving a character changes what is new for them (#1292).
  discovered_monsters: ["discovered-monsters", REVEALS_KEY],
  factions: ["factions", PLAYER_FACTIONS_KEY, CAMPAIGN_SECRETS_KEY, CONNECTIONS_KEY],
  locations: ["locations", CAMPAIGN_SECRETS_KEY, CONNECTIONS_KEY, "player-slow-ground"],
  // A recipe card names and pictures its items through get_craftable_output_items.
  items: ["items", CAMPAIGN_SECRETS_KEY, "craftable-output-items", CONNECTIONS_KEY],
  // A deity is a node of the web: a rename or a new portrait reaches every sheet that names it.
  deities: ["deities", CONNECTIONS_KEY],
  // REVEALS_KEY: puzzles have no player signal, so an unshare reaches the player's unread set only through this one.
  puzzle_rooms: ["puzzle_rooms", CAMPAIGN_SECRETS_KEY, REVEALS_KEY],
  npcs: ["npcs", PLAYER_NPCS_KEY, PLAYER_KIN_KEY, CONNECTIONS_KEY],
  // get_connections (#1084) reads these as ties: a quest's giver and place, an NPC's pack. A rename also
  // reaches every sheet that names the other end.
  // A level milestone shows each quest it waits on as done or not (#1021 row 27).
  quests: ["quests", CONNECTIONS_KEY, LEVEL_MILESTONES_KEY],
  npc_inventory: ["npc-inventory", CONNECTIONS_KEY],
  // The DM's editor and the players' view read the same two tables; a player
  // taking a pin also rings it, which is how the DM watches a notice come down.
  // REVEALS_KEY: revealing or hiding a board, or a notice going up or coming down, moves it in or out of the unread set.
  notice_boards: [NOTICE_BOARDS_KEY, PLAYER_NOTICE_BOARDS_KEY, REVEALS_KEY],
  notice_board_pins: [NOTICE_BOARDS_KEY, PLAYER_NOTICE_BOARDS_KEY, REVEALS_KEY],
  // A role change (#590) moves a campaign between a DM's list and a player's,
  // so the other account's switcher and DM gate re-read the role-scoped lists.
  campaign_members: ["campaign-members", "campaigns", "my-memberships", PLAYER_SONGS_KEY],
  // A line a caretaker sends for a character reaches its owner's Hearth as it
  // is sent (#1059); the query is mounted only while there is a hand-over.
  // OPEN_LOOT_KEY: the Hearth's "Waiting for you" reads the open drops, splits and offers by this narrow query (#1437 t7).
  campaign_messages: ["loot_placements", WHILE_AWAY_KEY, OPEN_LOOT_KEY],
};

/** Every signal and its keys, exactly one entry per signal. Exported for the
 *  registry test, which fails on a duplicate (a Map would silently keep the
 *  later one). */
export const SIGNAL_SOURCE_ENTRIES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ...SYNC_TABLES.map(([table, key]) => [table, SYNC_TABLE_OVERRIDES[table] ?? [key]] as const),
  // The quest runtime (20260928225909): its rows are DM-only quest history,
  // which never travels as a payload. These replaced four 5-second polls.
  ["quest_runtime_state", QUEST_RUNTIME_SYNC_KEYS],
  ["quest_threads", QUEST_RUNTIME_SYNC_KEYS],
  // Clocks (#1011) are DM-only quest state like threads, so they ring too. A
  // rule can tick one mid-transition, which is why the runtime views refresh
  // with them: a filled clock may have fired rules that moved the ledger.
  ["quest_clocks", [CLOCKS_KEY, ...QUEST_RUNTIME_SYNC_KEYS]],
  // A step is also a learned moment, listed under its session (#985).
  ["quest_beat_transitions", [...QUEST_RUNTIME_SYNC_KEYS, SESSION_LEARNED_KEY]],
  // The table has no campaign_id (20261003105146); a conversion (or an
  // acknowledgement) rings through its character.
  ["ruleset_reviews", ["ruleset_reviews"]],
  // A character's classes and spells (#1026) have no campaign_id either, and
  // spells are readable only by their owner and the DM, so both ring through
  // the character. A DM's level, subclass or terrain
  // edit reaches the player's open sheet, and the reverse. A class change can
  // open a spell-change window (open_level_up_spell_window) and a subclass
  // change regrants spells server-side, which rings `character_spells` too.
  ["character_classes", ["character_classes", "spellChangeWindows"]],
  // A character's private backstory opening (#1290): readable only by its owner, the seated player and the DM, so a
  // ring tells everyone and only they read anything back.
  ["party_member_backstories", ["partyMemberBackstory"]],
  // The levels a character holds to spend (#1298) are `party_members.unspent_levels`, derived from this table, so a
  // grant or a take-back rings the character's lists and the DM's history of grants.
  ["level_grants", ["party", "my-characters", LEVEL_GRANTS_KEY]],
  ["character_spells", ["characterSpells", "characterSpellsDetails", "spellChangeWindows", "spellKnowers"]],
  // Play state (#1033). The rows are owner-only, readable by the DM and one
  // player, DM-only, or carry no campaign_id (places and characters ring
  // through their parent).
  //
  // What a player has been shown: one log for people, places and handouts. Every read of it sits under the
  // REVEALS_KEY root, and the session log files each reveal as a learned moment.
  ["reveals", [REVEALS_KEY, "session-learned"]],
  ["npc_memories", [NPC_MEMORIES_KEY]],
  // Who knows a party member's name (#1419): the DM marks it in the AI table's prep; the table also learns it by itself.
  ["character_acquaintances", [CHARACTER_ACQUAINTANCES_KEY]],
  // What a party member lived through while someone else played them (#1021 row 26): their player reads it.
  ["party_member_memories", [PARTY_MEMBER_MEMORIES_KEY]],
  ["level_milestones", [LEVEL_MILESTONES_KEY]],
  ["level_milestone_steps", [LEVEL_MILESTONES_KEY]],
  // Who is minding whose character (#1059). Ending one also moves the
  // caretaker's seat, which rings `campaign_members` on its own.
  ["character_caretakers", [CHARACTER_CARETAKERS_KEY, WHILE_AWAY_KEY]],
  ["player_npc_ratings", ["player_npc_ratings"]],
  ["npc_favors", ["npc_favors"]],
  // REVEALS_KEY: leaving a faction takes the truths it knew off the unread set.
  ["faction_party_members", ["faction-party-members", "party-member-factions", "player-faction-party-members", PLAYER_FACTIONS_KEY, PLAYER_KIN_KEY, CONNECTIONS_KEY, REVEALS_KEY]],
  // A tracker's value decides which level applies, and the level's effects are the character's `rule_effects` (#911 wave 7), on the party reads.
  ["party_member_tracker_state", ["tracker_state", "party", "my-characters"]],
  // A pinned form widens get_player_visible_monsters (Wild Shape candidates).
  ["pinned_forms", ["pinned-forms", "monsters"]],
  // Doors and rooms opened at the table: read through the location_state view,
  // and by players through get_player_visible_site_state.
  ["location_state_events", ["location-state", "player-visible-site-state"]],
  // A board hung at a place shows on the player's place panel (#1064).
  ["location_placements", ["location-placements", PLAYER_NOTICE_BOARDS_KEY]],
  // A fired or dismissed consequence moves the runtime the DM is running, and
  // get_player_visible_quest_beats reads it for the players' story so far.
  ["quest_consequence_events", ["quest_consequence_events", RUNTIME_CONTEXT_KEY, BEATS_KEY, TRANSITIONS_KEY]],
  ["encounters", ["encounters", QUEST_BOARD_KEY, "session-learned", "prepared-encounters"]],
  ["loot_tables", ["loot_tables"]],
  ["roll_tables", ["roll_tables"]],
  ["dungeon_maps", ["dungeon_maps"]],
  ["dungeon_features", ["dungeon_features"]],
  // Campaign content (#1033 wave 2): what the DM writes and the table reads.
  // Tables with no campaign_id ring through their parent (signal_parent_change). Transient
  // search results ("global-search", "spellSearch") are left out on purpose:
  // they are re-asked on the next keystroke, and a root listed here is also
  // persisted to disk (lib/queryPersistence/policy.ts).
  ["monsters", ["monsters", "resolved-monster", QUEST_BOARD_KEY, "session-learned"]],
  ["spells", ["spells", "characterSpellsDetails", "itemSpells", "character-content-reviews"]],
  // A character's row carries what its species grants, and a class row what its definition grants (computed fields, #911).
  ["species", ["species", "species-by-ids", "party"]],
  ["custom_classes", ["custom_classes", "character_classes"]],
  ["custom_subclasses", ["custom_subclasses", "character_classes"]],
  ["class_features", ["class_features", "character-content-reviews"]],
  // A rule's levels are what `rule_effects` carries, so editing one re-reads the characters (#911 wave 7).
  ["rules", ["rules", "party", "my-characters"]],
  ["traps", ["traps"]],
  ["crafting_recipes", ["crafting-recipes", "craftable-output-items"]],
  ["crafting_inventions", ["crafting-inventions"]],
  ["crafting_recipe_ingredients", ["crafting-ingredients"]],
  ["crafting_recipe_outputs", ["crafting-outputs", "craftable-output-items"]],
  ["crafting_recipe_modifiers", ["crafting-modifiers"]],
  ["campaign_enabled_sources", ["enabled-sources"]],
  ["campaign_tile_packs", ["user-tile-packs"]],
  ["sounds", ["sounds", QUEST_BOARD_KEY, PLAYER_SONGS_KEY]],
  ["soundboard_pages", ["soundboard_pages"]],
  ["soundboard_pads", ["soundboard_pads"]],
  ["soundboard_pad_takes", ["soundboard_pads"]],
  ["soundboard_playlists", ["soundboard_playlists", QUEST_BOARD_KEY, PLAYER_SONGS_KEY]],
  ["soundboard_playlist_tracks", ["soundboard_playlist_tracks", PLAYER_SONGS_KEY]],
  ["npc_sets", ["npc_sets"]],
  ["faction_npcs", ["faction-npcs", "player-faction-npcs", "npc-factions", PLAYER_KIN_KEY, CONNECTIONS_KEY]],
  // A place's map: the DM's site views, and the players' site state.
  ["location_doors", ["location-doors", "site-doors", "player-visible-site-state"]],
  // What the party has seen of a place's map, shared by exploring and every fight on it; a player hears of difficult
  // ground only where the party has seen it.
  ["map_memory", ["map-memory", "map-doors", "player-slow-ground"]],
  // The DM's waiting Perception rolls (awareness rolls rule): a second DM window sees one used.
  ["awareness_rolls", ["awareness-rolls"]],
  // Book Nook (#1142): the studio and list read "book-nooks"; a player reads a place's nook as "player-book-nook".
  ["book_nooks", ["book-nooks", "player-book-nook"]],
  // Table questions (#1212): a question sent, closed or taken back, and every answer to it.
  ["table_questions", [TABLE_QUESTIONS_KEY]],
  ["table_question_answers", [TABLE_QUESTIONS_KEY]],
  ["location_map_regions", ["location-map-regions", "player-visible-site-state", "player-slow-ground"]],
  // Quest wiring. get_player_visible_quest_beats reads all three of edges,
  // attachments and refs for the players' story so far.
  ["quest_beat_edges", ["quest_beat_edges", QUEST_BOARD_KEY, RUNTIME_CONTEXT_KEY, BEATS_KEY, TRANSITIONS_KEY]],
  ["quest_beat_edge_gates", ["quest_beat_edge_gates"]],
  ["quest_beat_attachments", ["quest_beat_attachments", QUEST_BOARD_KEY, BEATS_KEY, TRANSITIONS_KEY]],
  ["quest_consequences", ["quest_consequences", QUEST_BOARD_KEY, RUNTIME_CONTEXT_KEY]],
  // Also the encounter's quest links, the encounters list's quest filter and
  // the quest filter's entity options.
  ["quest_refs", ["quest_refs", "encounter_quests", "encounter_quest_links", "quest_filter_entities", BEATS_KEY, TRANSITIONS_KEY, CONNECTIONS_KEY]],
  // The rest (#1033 wave 3). What stays off the doorbell on purpose is listed
  // with its reason in live_sync_registry.test.sql (live_sync_exempt), which
  // fails on any campaign table that is neither ringing nor exempt.
  ["spell_change_windows", ["spellChangeWindows"]],
  // Family trees (#1083). Players cannot read the table; the ring tells them to re-read their kin projection.
  ["kin_links", [KIN_LINKS_KEY, PLAYER_KIN_KEY, CONNECTIONS_KEY]],
  // World Web (#1084). Players cannot read the table; their projection hangs off the same root.
  // REVEALS_KEY on the next three: an unshare takes a truth, a secret, a lore entry or a told passage off the unread set.
  ["world_links", [CONNECTIONS_KEY, REVEALS_KEY]],
  ["canon_entries", [CANON_KEY, CONNECTIONS_KEY, REVEALS_KEY]],
  // A clue and its found tick, read under the same root as the entries.
  ["canon_clues", [CANON_KEY]],
  // What is moving (#1226 story 4) and lore told in passages (story 5): DM-only rows read under the canon root.
  ["canon_force_steps", [CANON_KEY]],
  ["canon_force_ticks", [CANON_KEY]],
  ["canon_entry_quests", [CANON_KEY]],
  ["canon_arcs", [CANON_KEY]],
  ["canon_trash", [CANON_KEY]],
  // What the players wonder (#1258 item 24): a player reads their own, the DM all, under the canon root.
  ["canon_wonders", [CANON_KEY]],
  ["campaign_habitats", [CANON_KEY]],
  ["campaign_habitat_places", [CANON_KEY]],
  // (#1283) the field guide: clades, species, their forms, links and yields, and a habitat's species.
  ["campaign_clades", [CANON_KEY]],
  ["campaign_species", [CANON_KEY]],
  ["campaign_species_forms", [CANON_KEY]],
  ["campaign_species_links", [CANON_KEY]],
  ["campaign_species_yields", [CANON_KEY]],
  ["campaign_habitat_species", [CANON_KEY]],
  ["campaign_people_places", [CANON_KEY]],
  ["canon_tonight_pins", [CANON_KEY]],
  ["canon_tonight_plans", [CANON_KEY]],
  ["canon_line_requests", [CANON_KEY]],
  // The sections a DM skipped in "Design it with me" (#1282).
  ["canon_walk_skips", [CANON_KEY]],
  ["campaign_habitat_life", [CANON_KEY]],
  // Who lives in the world (#1255 item 30): DM-only rows, read by name through campaign_peoples_named under the canon root.
  ["campaign_peoples", [CANON_KEY]],
  ["canon_lore_passages", [CANON_KEY, REVEALS_KEY]],
  // The record (#1021). A member re-reads through RLS, which shows only what the party knows.
  ["story_facts", [STORY_RECORD_KEY]],
  ["story_fact_links", [STORY_RECORD_KEY]],
  // Roads between places (#1222). The World Web draws a road as a line, read from the same rows.
  ["location_roads", [LOCATION_ROADS_KEY, CONNECTIONS_KEY]],
  ["travel_terrains", [TRAVEL_KEY]],
  ["travel_ways", [TRAVEL_KEY]],
  // Open Book (#1085). Owner-only tables; a release also changes the book row (its live release).
  ["open_books", [OPEN_BOOK_KEY]],
  ["open_book_releases", [OPEN_BOOK_RELEASES_KEY, OPEN_BOOK_KEY]],
  ["open_book_entries", [OPEN_BOOK_ENTRIES_KEY]],
  ["campaign_invites", ["campaign-invites"]],
  // One user's own favourites, for their other devices.
  ["player_favourites", ["player_favourites"]],
  // Inserts, updates, deletes, and a character leaving the campaign (#1026).
  ["party_members", ["party", "my-characters", "offered-characters", CONNECTIONS_KEY]],
  // Players cannot read this table, so the ring tells them to re-read their
  // projection. The DM's own copy is a store that `useCampaignLiveSync`
  // re-reads, not a query.
  // A fight is the players' only while a session is open (#1437), and so is the map of its place
  // (`private.place_is_live`), so the start and end of one also re-read the places.
  ["campaign_sessions", ["player-session-state", "player-sessions", PLAYER_RECAP_IDS_KEY, "locations"]],
  // Not a table: the projection signal for NPCs (20260928233302). Players
  // cannot read `npcs` rows, so this tells them to re-read their projection.
  // It refreshes the DM's `npcs` root as well: a co-DM's or a second device's
  // edit rings it and must reach this tab.
  // PLAYER_KIN_KEY: a player sees a kin link only between people they can see (#1083), so a reveal changes it.
  ["npcs_player", ["npcs", PLAYER_NPCS_KEY, PLAYER_KIN_KEY, REVEALS_KEY]],
  // Same shape for notes and factions (secret blocks, #932): players can no
  // longer select either table, because a raw row would carry the DM-only
  // passages. They read `get_player_visible_notes` / `_factions`, which strip
  // them, and hear about changes here. Every `<table>_player` signal refreshes
  // both the DM root and the players' projection root for its table, so any
  // device or a player's write reaches every tab.
  ["notes_player", ["notes", PLAYER_NOTES_KEY, PLAYER_RECAP_IDS_KEY, REVEALS_KEY]],
  // The one-time list of notes still to sort into canon (#1226 story 6): DM-only rows, read under one root.
  ["note_sorting", [NOTE_SORTING_KEY]],
  ["factions_player", ["factions", PLAYER_FACTIONS_KEY, PLAYER_KIN_KEY]],
  // Places, quests, beats and objectives are read by players through
  // projections and owner-only policies, so the ring tells them to re-read. The
  // player projections of these four live under the same query roots as the
  // DM's own reads (`locations` holds `useSharedLocations`, `quests` the
  // player's quest list), so one root refreshes both sides and no separate
  // player root exists to add.
  // Sharing a place can share its linked NPCs, so the People projection
  // (PLAYER_NPCS_KEY) re-reads too; that is deliberate, not a stray key.
  // A place revealed (or hidden) also changes what a player's other place reads hold, each filtered by the server on
  // the places they know (#1460): the roads, the ties, a place's notice boards, its site plan and its wares.
  [
    "locations_player",
    ["locations", PLAYER_NPCS_KEY, PLAYER_KIN_KEY, REVEALS_KEY, LOCATION_ROADS_KEY, CONNECTIONS_KEY, PLAYER_NOTICE_BOARDS_KEY, "player-visible-site-state", "player-slow-ground", "store-items"],
  ],
  ["quests_player", ["quests", LEVEL_MILESTONES_KEY, REVEALS_KEY]],
  // REVEALS_KEY: a beat hidden again takes its quest off the unread set.
  ["quest_beats_player", [BEATS_KEY, REVEALS_KEY]],
  // A level milestone shows each objective it waits on as done or not (#1021 row 27).
  ["quest_objectives_player", [OBJECTIVES_KEY, LEVEL_MILESTONES_KEY]],
  // Not in SYNC_TABLES: the root is not the table's name. `items` as well: an
  // item leaving the party's inventory leaves the player-visible projection
  // with it, and a newly claimed or crafted item only becomes RLS-visible to a
  // player once its party_inventory row exists.
  ["party_inventory", ["party-inventory", "items", CONNECTIONS_KEY]],
  // `store_items` (#811) has no
  // campaign_id, so it is on no channel for any event; and its rows carry only
  // an item_id, with the name behind it living in the player-visible
  // projection — refresh both, or a shop stocked mid-session lists "Unknown item".
  ["store_items", ["store-items", "items", CONNECTIONS_KEY]],
  // A fight's session label feeds the session log's facts and learned moments.
  // A fight starting or ending changes which prepared encounters the Explore screen may offer (#1133).
  ["encounter_state", ["session-facts", "session-learned", "prepared-encounters"]],
  // A shared handout (#970). Documents ring instead of subscribing: they are
  // large, most are DM-only drafts, and the editor autosaves, so the trigger
  // (20261004105821) rings only when a document a player holds changes. Only
  // the players' root is refreshed; the DM's own `scriptorium` queries back an
  // open editor and must not be refetched underneath it.
  // REVEALS_KEY: unsharing a handout takes it off the unread set.
  ["scriptorium_documents", [PLAYER_HANDOUTS_KEY, SESSION_LEARNED_KEY, REVEALS_KEY]],
  // "Mentioned in" (#972). The index of @mentions is DM-only and rewritten by
  // a trigger only when a source's set of mentions actually changes
  // (20261004221637), so an autosave that leaves them alone rings nothing.
  ["entity_mentions", [BACKLINKS_KEY]],
  // DM notes on deities, species, factions and the rest live in the DM's own
  // private entity_notes rows. Those are per-user and must not travel as
  // payloads, so the table rings the doorbell rather than subscribing.
  ["entity_notes", ["entity-notes", "my-recent-entity-notes"]],
];

/**
 * Which query keys a doorbell ring refreshes, keyed by its signal: the table
 * that changed, or a `<table>_player` projection signal (migration
 * `20261009233206`).
 *
 * The ring carries the *name* of what changed, not the row, so the response
 * is always a refetch. Every client invalidates every signal's keys, DM and
 * player alike, the tab that caused the ring included: a query that is not
 * mounted is a no-op. That is the point: the client already knows how to read
 * its own data correctly — RLS, embeds, redacted projections — and a signal
 * cannot get any of that subtly wrong the way a hand-applied row can.
 */
export const SIGNAL_KEYS = buildSignalKeys();

function buildSignalKeys(): Map<string, readonly string[]> {
  const map = new Map<string, readonly string[]>();
  for (const [signal, keys] of SIGNAL_SOURCE_ENTRIES) {
    if (map.has(signal)) throw new Error(`live sync signal "${signal}" is defined twice`);
    map.set(signal, keys);
  }
  for (const signal of NEWCOMER_GAP_SIGNALS) {
    const keys = map.get(signal);
    if (!keys) throw new Error(`newcomer gap signal "${signal}" is not a live sync signal`);
    map.set(signal, [...keys, NEWCOMER_GAPS_KEY]);
  }
  return map;
}

// Deduped set of every key the sync owns, plus "campaigns" (handled specially
// in the composable). Reconciling these after a gap re-derives state from the
// DB, and (#999) these roots are the ones persisted as live campaign data:
// painted from disk on a cold start, then revalidated at once.
export const RECONCILE_KEYS = [...new Set([...SIGNAL_KEYS.values()].flat()), "campaigns", "campaign-sessions"];
