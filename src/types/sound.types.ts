import type { Tables } from "./database.generated.ts";

/**
 * One per bus (music, ambient, effects). `misc` went in #1136: production held
 * none, and it quietly played through the ambience bus.
 */
export type SoundCategory = "ambient" | "music" | "effects";

export type SoundSourceType = "upload" | "url" | "spotify" | "freesound" | "library";

/** `lanes` is always eight, one per deck column (#1136); the database's CHECK holds it. */
/** `demo_source` marks a row copied from the demo campaign; the server owns it, so the app never holds or writes it. */
export type SoundboardPage = Omit<Tables<"soundboard_pages">, "lanes" | "demo_source"> & { lanes: DeckLane[] };

export type SoundboardPageUpdate = Partial<
  Pick<SoundboardPage, "name" | "sort_order" | "lanes">
>;

// ── The deck (#1136) ──────────────────────────────────────────────────────

/**
 * A lane is a deck column. `one`: one pad plays at a time, and a new one
 * crossfades the old (new music stops the old). `together`: they overlap
 * (effects never stop the music).
 */
export type DeckLaneRule = "one" | "together";

/**
 * Audio the campaign starts by itself, by where it shows up on the deck: music
 * from a fight or a quest beat, the sound of where the party is, or a quest
 * beat's ambience. Such audio has no pad, so the deck draws it as a passing
 * pad in the lane that takes its feed, and that lane's rule applies to it.
 */
export type DeckFeed = "music" | "place" | "ambience";

export type DeckLane = {
  name: string;
  rule: DeckLaneRule;
  /** Absent or null: nothing the campaign starts shows up here. At most one lane per feed. */
  feed?: DeckFeed | null;
};

/**
 * What a press does, by Ableton's names. Trigger: plays once, every press
 * fires again. Toggle: press to start, press to stop. Gate: plays while held.
 * Repeat: fires again on a beat while held.
 */
export type LaunchMode = "trigger" | "toggle" | "gate" | "repeat";

/**
 * A `soundboard_pads` row. Null settings mean "the default for its kind". `lane` is 0 to 7; `grid_row` 0 and up (a
 * controller shows rows 0 to 7); `playlist_id` is a scene (ambient) or music playlist, null for a pad that plays its
 * takes; `name` overrides the sound's or playlist's own name on the pad; `volume` is 0 to 1; `vary` nudges pitch and
 * loudness a little on each press; `velocity` is louder the harder a controller pad is hit; `repeat_ms` is Repeat
 * mode's beat, 100 to 5000 ms.
 *
 * What the columns mean beyond their type:
 * - `vary`: Nudge pitch and loudness a little on each press.
 */
export type SoundboardPad = Omit<Tables<"soundboard_pads">, "launch_mode" | "effect"> & {
  launch_mode: LaunchMode | null;
  /** The effect the pad plays through; null is as recorded (the engine's `none`). */
  effect: PadEffect | null;
};

/** An effect a pad can be saved with: every preset but `none`, which the column stores as null. */
export type PadEffect = Exclude<AudioEffectPreset, "none">;

/** A `soundboard_pad_takes` row: one of the sounds a sound pad plays, in order. */
export type SoundboardPadTake = Tables<"soundboard_pad_takes">;

/** A pad as read: its takes embedded, in position order. */
export type SoundboardPadWithTakes = SoundboardPad & { takes: SoundboardPadTake[] };

export type SoundboardPadInsert = Pick<SoundboardPad, "campaign_id" | "page_id" | "lane" | "grid_row"> &
  Partial<Pick<SoundboardPad,
    "playlist_id" | "name" | "launch_mode" | "loop" | "volume" | "effect" | "fade_in_ms" | "fade_out_ms" | "vary" | "velocity" | "repeat_ms">>;

export type SoundboardPadUpdate = Partial<Pick<SoundboardPad,
  "page_id" | "lane" | "grid_row" | "playlist_id" | "name" | "launch_mode" | "loop" | "volume" | "effect"
  | "fade_in_ms" | "fade_out_ms" | "vary" | "velocity" | "repeat_ms">>;

/**
 * `file_url` is a public URL (Supabase storage), an external URL, or a Spotify URL. `storage_path` is only set for the
 * user's own uploads (deleting a sound deletes this object); null for external URLs, Spotify and anything from the
 * shared catalogue, whose file is one object every campaign points at, so recording it here would let one DM's delete
 * take the sound away from everyone. `library_id` is set when the row came from the curated catalogue
 * (`sound_library`): catalogue sounds are exempt from the free tier's cap and their bucket object is never deleted
 * with the row. `attribution` is only set when the licence requires it; `thumbnail_url` is optional cover art for
 * Media Session; `artist` defaults to "Dungeon Grimoire"; `gain_trim` is a loudness-normalisation multiplier applied
 * ahead of user volume, 1.0 = unmodified.
 *
 * What the columns mean beyond their type:
 * - `file_url`: public URL (Supabase storage), external URL, or Spotify URL.
 * - `attribution`: e.g. "Sound by FreesoundUser (CC-BY)" — only set when license requires it.
 * - `attribution_url`: link back to the source page.
 * - `thumbnail_url`: optional cover art — used by Media Session (CarPlay, lock screen, etc.)
 * - `artist`: e.g. "Vindsvept" — shown in Media Session; defaults to "Dungeon Grimoire"
 */
export type Sound = Omit<Tables<"sounds">, "category" | "source_type" | "demo_source"> & {
  category: SoundCategory;
  source_type: SoundSourceType;
};

export type SoundInsert = Omit<
  Sound,
  "id" | "user_id" | "created_at" | "updated_at" | "gain_trim" | "library_id"
> & {
  /** Omit to take the column default of 1.0 (unmodified loudness). */
  gain_trim?: number;
  /** Omit for anything the DM added themselves; only the catalogue sets it. */
  library_id?: string | null;
};
export type SoundUpdate = Partial<SoundInsert>;

export interface SoundPlaybackState {
  isPlaying: boolean;
  volume: number; // 0–1
  isLooping: boolean;
  currentTime: number; // seconds
  duration: number; // seconds (0 = unknown / not yet loaded)
  loadError: boolean; // true after a load failure persists past one retry
}

// ── Audio effects ─────────────────────────────────────────────────────────

export type AudioEffectPreset =
  | "none"
  | "through_door"
  | "through_wall"
  | "distant"
  | "underwater"
  | "cave"
  | "sewer"
  | "kettle";

// ── Playlists ─────────────────────────────────────────────────────────────

export type PlaylistType = "music" | "ambient";

/**
 * `tags` are theme labels this playlist can answer, e.g. `["battle", "boss"]`, matched against an encounter's or
 * location's `audio_theme` (several playlists sharing a label gives repeated combats variety without prep).
 * `library_scene_slug` is the curated starter scene it came from (`tavern`), null for every playlist a DM built
 * themselves; set means shipped content, which exempts it from the free tier's playlist cap. `players_can_listen`
 * lets every member of the campaign play a music playlist on `/songs` (`get_player_songs`).
 *
 * What the columns mean beyond their type:
 * - `players_can_listen`: A music playlist every member of the campaign may play on `/songs`, the big-button songs
 *   page for a player's phone (`get_player_songs`).
 */
export type SoundboardPlaylist = Omit<Tables<"soundboard_playlists">, "playlist_type" | "demo_source"> & {
  playlist_type: PlaylistType;
};

export type SoundboardPlaylistInsert = Omit<
  SoundboardPlaylist,
  "id" | "user_id" | "created_at" | "updated_at" | "tags" | "library_scene_slug" | "players_can_listen"
> & {
  /** Omit to keep the playlist to the DM (the column default). */
  players_can_listen?: boolean;
  /** Omit to take the column default of no themes. */
  tags?: string[];
  /** Only the starter-scene builder sets this. */
  library_scene_slug?: string | null;
};
export type SoundboardPlaylistUpdate = Partial<
  Pick<
    SoundboardPlaylist,
    "name" | "playlist_type" | "shuffle" | "repeat" | "sort_order" | "tags" | "players_can_listen"
  >
>;

/**
 * `layer_volume` is this layer's level inside its scene, independent of the sound elsewhere; `is_generator` true
 * fires one-shots at random intervals, false loops continuously; the interval (seconds) and gain (per-firing level
 * multiplier) are each drawn uniformly from [min, max]; `pan_spread` 0 is always centred, 1 anywhere across the field.
 *
 * What the columns mean beyond their type:
 * - `min_interval_s`: Seconds between firings; drawn uniformly from [min, max] each time.
 */
export type PlaylistTrack = Tables<"soundboard_playlist_tracks">;

/** Editable layer settings — everything a scene remembers about one of its tracks. */
export type PlaylistTrackLayer = Pick<
  PlaylistTrack,
  | "layer_volume"
  | "is_generator"
  | "min_interval_s"
  | "max_interval_s"
  | "min_gain"
  | "max_gain"
  | "pan_spread"
>;

export const DEFAULT_LAYER: PlaylistTrackLayer = {
  layer_volume: 1,
  is_generator: false,
  min_interval_s: 20,
  max_interval_s: 60,
  min_gain: 0.6,
  max_gain: 1,
  pan_spread: 0.5,
} as const;

export type PlaylistTrackWithSound = PlaylistTrack & {
  sound: Sound;
};

// ── Shared playback ───────────────────────────────────────────────────────

/**
 * What the DM is sharing with remote players, one row per campaign.
 *
 * The track is denormalised rather than referenced so players never need read
 * access to the `sounds` table: this row is a snapshot of exactly what is
 * audible right now, which is all a player is entitled to see.
 */
/**
 * `is_live` is off by default and per session (most tables are in one room). `started_at` is the wall clock
 * corresponding to position zero of the current track; `paused_at` is where the track froze.
 *
 * What the columns mean beyond their type:
 * - `paused_at`: Where the track froze, so a paused broadcast stops advancing.
 */
export type SoundboardBroadcast = Tables<"soundboard_broadcast">;

/** The half a DM pushes; identity and timestamps are server-owned. */
export type SoundboardBroadcastState = Pick<
  SoundboardBroadcast,
  | "is_live"
  | "sound_id"
  | "track_name"
  | "track_url"
  | "artist"
  | "thumbnail_url"
  | "playlist_name"
  | "started_at"
  | "is_paused"
  | "paused_at"
>;

// ── Curated catalogue ─────────────────────────────────────────────────────

/**
 * One entry in the shared, free-for-everyone sound catalogue.
 *
 * Half of these columns exist only to record provenance — where the file came
 * from and what the licence obliges us to say about it. That is deliberate:
 * carrying the credit line on the row is what makes CC-BY compliance automatic
 * when a DM adds the sound, rather than something a future change could quietly
 * drop.
 *
 * What the columns mean beyond their type:
 * - `slug`: Stable id from the curation manifest, e.g. `rain/rain-gutter-loop`.
 * - `collection`: Curator's grouping — how the catalogue is browsed (`rain`, `tavern`).
 * - `attribution`: Ready-to-display credit line; null when the licence requires none.
 * - `tags`: Theme labels, so encounter and location triggers work without setup.
 * - `is_loopable`: True only when the source says so — never inferred from length.
 */
export type SoundLibraryEntry = Omit<Tables<"sound_library">, "category"> & {
  /** Which mixer bus it lands on when added. */
  category: SoundCategory;
};
