import { isSpotifyCollection } from "@/lib/audio/spotifyAuth";
import type { PadHue } from "@/lib/audio/soundCategories";
import { KIND_OF_CATEGORY, type SoundKind } from "@/lib/audio/soundKinds";
import type { Sound, SoundboardPlaylist } from "@/types/sound.types";
import type { LibraryKind } from "@/stores/ui/soundboard";

export type LibraryPlacement = { kind: "sound"; id: string } | { kind: "playlist"; id: string };

export interface LibraryRow {
  key: string;
  placement: LibraryPlacement;
  name: string;
  /** Music track, playlist, ambience track, scene or effect: what colour alone cannot say. */
  kind: SoundKind;
  /** Its colour: the category's, or a playlist's or scene's own. */
  hue: PadHue;
  /** A scene's layers or a playlist's tracks, shown on the kind icon; null for a sound or while unknown. */
  count: number | null;
  /** "Track", "Scene · 5 layers", "Playlist · 8 tracks"; a Spotify collection says so. */
  meta: string;
  /** When it was made, for the "New" section. */
  createdAt: string;
  /** Set for sounds, so the preview button can play them. */
  sound: Sound | null;
  playlist: SoundboardPlaylist | null;
}

export interface LibraryFilter {
  query: string;
  kind: LibraryKind;
}

/** The kind's short word on a row. */
const KIND_WORD: Record<SoundKind, string> = {
  music: "Track",
  playlist: "Playlist",
  ambience: "Ambience",
  scene: "Scene",
  effect: "Effect",
};

/** Which filter chip shows which row kind. All shows every kind. */
const KIND_OF_FILTER: Record<Exclude<LibraryKind, "all">, SoundKind> = {
  music: "music",
  ambient: "ambience",
  effects: "effect",
  scene: "scene",
  playlist: "playlist",
};

function metaFor(kind: SoundKind, count: number | null): string {
  if (count === null) return KIND_WORD[kind];
  if (kind === "scene") return `${KIND_WORD[kind]} · ${count} ${count === 1 ? "layer" : "layers"}`;
  return `${KIND_WORD[kind]} · ${count} ${count === 1 ? "track" : "tracks"}`;
}

function matchesQuery(query: string, name: string, tags: readonly string[]): boolean {
  const q = query.trim().toLowerCase();
  if (q === "") return true;
  return name.toLowerCase().includes(q) || tags.some((tag) => tag.toLowerCase().includes(q));
}

function soundRow(sound: Sound): LibraryRow {
  const kind = KIND_OF_CATEGORY[sound.category];
  return {
    key: `sound:${sound.id}`,
    placement: { kind: "sound", id: sound.id },
    name: sound.name,
    kind,
    hue: sound.category,
    count: null,
    meta: metaFor(kind, null),
    createdAt: sound.created_at,
    sound,
    playlist: null,
  };
}

function playlistRow(playlist: SoundboardPlaylist, count: number | undefined): LibraryRow {
  const kind: SoundKind = playlist.playlist_type === "ambient" ? "scene" : "playlist";
  return {
    key: `playlist:${playlist.id}`,
    placement: { kind: "playlist", id: playlist.id },
    name: playlist.name,
    kind,
    hue: kind,
    count: count ?? null,
    meta: metaFor(kind, count ?? null),
    createdAt: playlist.created_at,
    sound: null,
    playlist,
  };
}

/** A Spotify playlist or album runs its own running order, so it is a playlist row backed by a sound. */
function spotifyCollectionRow(sound: Sound): LibraryRow {
  return { ...soundRow(sound), kind: "playlist", hue: "playlist", meta: "Playlist · Spotify" };
}

/**
 * The rows the chosen filter shows, A to Z. Tracks, Ambience and Effects are sounds by category, Scenes are ambient
 * playlists, Playlists are music playlists (and Spotify albums and playlists); All is every one of those, mixed.
 * A single Spotify track is an ordinary sound, exactly as the board filters them.
 */
export function libraryRows(
  sounds: readonly Sound[],
  playlists: readonly SoundboardPlaylist[],
  trackCounts: ReadonlyMap<string, number>,
  filter: LibraryFilter,
): LibraryRow[] {
  const rows: LibraryRow[] = [];
  for (const s of sounds) {
    if (!matchesQuery(filter.query, s.name, s.tags)) continue;
    rows.push(s.source_type === "spotify" && isSpotifyCollection(s.file_url) ? spotifyCollectionRow(s) : soundRow(s));
  }
  for (const pl of playlists) {
    if (!matchesQuery(filter.query, pl.name, pl.tags)) continue;
    rows.push(playlistRow(pl, trackCounts.get(pl.id)));
  }
  const wanted = filter.kind === "all" ? null : KIND_OF_FILTER[filter.kind];
  return rows.filter((r) => wanted === null || r.kind === wanted).sort((a, b) => a.name.localeCompare(b.name));
}

/** A row is new for three days from the moment it was made; at exactly three days old it is no longer new. */
export const NEW_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
export const NEW_MAX = 5;

/** What was added recently, newest first, at most {@link NEW_MAX}; the rest is what remains. */
export function splitNew(rows: readonly LibraryRow[], now: number): { fresh: LibraryRow[]; rest: LibraryRow[] } {
  const stamped = rows.map((row) => ({ row, at: Date.parse(row.createdAt) }));
  const fresh = stamped
    .filter(({ at }) => !Number.isNaN(at) && now - at < NEW_WINDOW_MS)
    .sort((a, b) => b.at - a.at)
    .slice(0, NEW_MAX)
    .map(({ row }) => row);
  const taken = new Set(fresh.map((row) => row.key));
  return { fresh, rest: rows.filter((row) => !taken.has(row.key)) };
}

export const DRAG_SOUND = "application/x-grimoire-sound";
export const DRAG_PLAYLIST = "application/x-grimoire-playlist";

export function dragTypeFor(placement: LibraryPlacement): string {
  return placement.kind === "sound" ? DRAG_SOUND : DRAG_PLAYLIST;
}
